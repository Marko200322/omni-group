import { Request, Response } from 'express';
import { PaymentsController } from '../../modules/payments/controller/payments.controller';
import { PaymentsService } from '../../modules/payments/service/payments.service';

jest.mock('../../modules/payments/service/payments.service');

const MockPaymentsService = PaymentsService as jest.MockedClass<typeof PaymentsService>;

describe('PaymentsController', () => {
  let controller: PaymentsController;
  let mockService: jest.Mocked<PaymentsService>;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new PaymentsController();
    mockService = MockPaymentsService.mock.instances[0] as jest.Mocked<PaymentsService>;
  });

  const res = (): Response => {
    const json = jest.fn().mockReturnThis();
    return {
      status: jest.fn().mockReturnThis(),
      json,
    } as unknown as Response;
  };

  const authed = (userId = 'u1'): Request =>
    ({ user: { userId, role: 'user', email: 'a@b.com' } }) as Request;

  const buyerMeta = {
    client: { ip: undefined, userAgent: undefined },
    buyerBillingAddress: undefined,
    buyerCompany: undefined,
    buyerVatId: undefined,
  };

  it('createCheckoutSession parses body and returns 201', async () => {
    mockService.createStripeCheckoutSession.mockResolvedValue({ sessionId: 's', url: 'https://x' });
    const r = res();
    await controller.createCheckoutSession(
      {
        ...authed(),
        body: { planSlug: 'pro', billingCycle: 'yearly' },
      } as Request,
      r
    );
    expect(mockService.createStripeCheckoutSession).toHaveBeenCalledWith(
      'u1',
      'pro',
      'yearly',
      undefined,
      buyerMeta,
      'EUR',
    );
    expect(r.status).toHaveBeenCalledWith(201);
    expect(r.json).toHaveBeenCalled();
  });

  it('createCheckoutSession defaults billingCycle to monthly', async () => {
    mockService.createStripeCheckoutSession.mockResolvedValue({ sessionId: 's', url: 'https://x' });
    const r = res();
    await controller.createCheckoutSession(
      { ...authed(), body: { planSlug: 'starter' } } as Request,
      r
    );
    expect(mockService.createStripeCheckoutSession).toHaveBeenCalledWith(
      'u1',
      'starter',
      'monthly',
      undefined,
      buyerMeta,
      'EUR',
    );
  });

  it('stripeWebhook forwards buffer and signature', async () => {
    mockService.handleStripeWebhook.mockResolvedValue(undefined);
    const buf = Buffer.from('{}');
    const r = res();
    await controller.stripeWebhook(
      { body: buf, headers: { 'stripe-signature': 'sig' } } as unknown as Request,
      r
    );
    expect(mockService.handleStripeWebhook).toHaveBeenCalledWith(buf, 'sig');
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: { received: true },
      })
    );
  });

  it('createCheckoutSession throws on invalid payload', async () => {
    const r = res();
    await expect(
      controller.createCheckoutSession({ ...authed(), body: { planSlug: 'invalid' } } as unknown as Request, r)
    ).rejects.toThrow();
    expect(mockService.createStripeCheckoutSession).not.toHaveBeenCalled();
  });

  it('cancelSubscription', async () => {
    mockService.cancelSubscription.mockResolvedValue(undefined);
    const r = res();
    await controller.cancelSubscription(authed(), r);
    expect(mockService.cancelSubscription).toHaveBeenCalledWith('u1');
    expect(r.json).toHaveBeenCalled();
  });

  it('billingPortal', async () => {
    mockService.createBillingPortalSession.mockResolvedValue('https://portal');
    const r = res();
    await controller.billingPortal(authed(), r);
    expect(mockService.createBillingPortalSession).toHaveBeenCalledWith('u1');
    expect(r.json).toHaveBeenCalled();
  });

  it('createPayPalOrder', async () => {
    mockService.createPayPalOrder.mockResolvedValue({ orderId: 'o', approveUrl: 'https://a' } as never);
    const r = res();
    await controller.createPayPalOrder(
      { ...authed(), body: { planSlug: 'enterprise', billingCycle: 'monthly' } } as Request,
      r
    );
    expect(mockService.createPayPalOrder).toHaveBeenCalledWith('u1', 'enterprise', 'monthly', undefined, buyerMeta, 'EUR');
    expect(r.status).toHaveBeenCalledWith(201);
  });

  it('capturePayPalOrder returns the settlement', async () => {
    mockService.capturePayPalOrder.mockResolvedValue({ status: 'completed', paymentId: 'p1' } as never);
    const r = res();
    await controller.capturePayPalOrder({ ...authed(), params: { orderId: 'ord-1' } } as unknown as Request, r);
    expect(mockService.capturePayPalOrder).toHaveBeenCalledWith('ord-1', 'u1');
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'completed' }), message: 'Payment captured successfully' }),
    );
  });

  it('capturePayPalOrder reports a PayPal review hold', async () => {
    mockService.capturePayPalOrder.mockResolvedValue({ status: 'pending', paymentId: 'p1' } as never);
    const r = res();
    await controller.capturePayPalOrder({ ...authed(), params: { orderId: 'ord-1' } } as unknown as Request, r);
    expect(r.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'PayPal is reviewing this payment' }));
  });

  it('createDeliverablePayPalOrder passes the package body and client meta', async () => {
    mockService.createDeliverablePayPalOrder.mockResolvedValue({ orderId: 'o', approveUrl: 'https://a' } as never);
    const r = res();
    await controller.createDeliverablePayPalOrder(
      { ...authed(), body: { deliverableId: 'seo-audit', industryCategory: 'healthcare' } } as Request,
      r,
    );
    expect(mockService.createDeliverablePayPalOrder).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ deliverableId: 'seo-audit', industryCategory: 'healthcare', client: expect.any(Object) }),
    );
    expect(r.status).toHaveBeenCalledWith(201);
  });

  it('paypalWebhook forwards the raw body and PayPal transmission headers', async () => {
    mockService.handlePayPalWebhook.mockResolvedValue(undefined);
    const r = res();
    const raw = Buffer.from('{"id":"WH-1"}');
    await controller.paypalWebhook(
      {
        body: raw,
        headers: {
          'paypal-auth-algo': 'SHA256withRSA',
          'paypal-cert-url': 'https://api.paypal.com/cert.pem',
          'paypal-transmission-id': 't-1',
          'paypal-transmission-sig': 'sig',
          'paypal-transmission-time': '2027-02-05T10:00:00Z',
        },
      } as unknown as Request,
      r,
    );
    expect(mockService.handlePayPalWebhook).toHaveBeenCalledWith(raw, {
      authAlgo: 'SHA256withRSA',
      certUrl: 'https://api.paypal.com/cert.pem',
      transmissionId: 't-1',
      transmissionSig: 'sig',
      transmissionTime: '2027-02-05T10:00:00Z',
    });
    expect(r.status).toHaveBeenCalledWith(200);
  });

  it('createWiseTransfer', async () => {
    mockService.createWiseTransfer.mockResolvedValue({ paymentId: 'p' } as never);
    const r = res();
    await controller.createWiseTransfer(
      { ...authed(), body: { planSlug: 'pro', billingCycle: 'yearly' } } as Request,
      r
    );
    expect(mockService.createWiseTransfer).toHaveBeenCalledWith('u1', 'pro', 'yearly', undefined, buyerMeta, 'EUR');
    expect(r.status).toHaveBeenCalledWith(201);
  });

  it('confirmWisePayment', async () => {
    mockService.confirmWisePayment.mockResolvedValue(undefined);
    const r = res();
    await controller.confirmWisePayment(
      { ...authed(), params: { paymentId: 'pay-1' } } as unknown as Request,
      r
    );
    expect(mockService.confirmWisePayment).toHaveBeenCalledWith('pay-1', 'u1');
    expect(r.json).toHaveBeenCalled();
  });

  it('getPaymentHistory passes pagination (validated query shape)', async () => {
    mockService.getPaymentHistory.mockResolvedValue({ payments: [], total: 0 });
    const r = res();
    await controller.getPaymentHistory(
      { ...authed(), query: { page: 2, limit: 10 } } as unknown as Request,
      r
    );
    expect(mockService.getPaymentHistory).toHaveBeenCalledWith('u1', 2, 10);
    expect(r.json).toHaveBeenCalled();
  });

  it('getPaymentHistory uses defaults from validateQuery', async () => {
    mockService.getPaymentHistory.mockResolvedValue({ payments: [], total: 0 });
    const r = res();
    await controller.getPaymentHistory({ ...authed(), query: { page: 1, limit: 20 } } as unknown as Request, r);
    expect(mockService.getPaymentHistory).toHaveBeenCalledWith('u1', 1, 20);
  });

  it('getPaymentHistory respects page with default limit', async () => {
    mockService.getPaymentHistory.mockResolvedValue({ payments: [], total: 0 });
    const r = res();
    await controller.getPaymentHistory(
      { ...authed(), query: { page: 3, limit: 20 } } as unknown as Request,
      r
    );
    expect(mockService.getPaymentHistory).toHaveBeenCalledWith('u1', 3, 20);
  });

  it('getPaymentHistory respects limit with default page', async () => {
    mockService.getPaymentHistory.mockResolvedValue({ payments: [], total: 0 });
    const r = res();
    await controller.getPaymentHistory(
      { ...authed(), query: { page: 1, limit: 5 } } as unknown as Request,
      r
    );
    expect(mockService.getPaymentHistory).toHaveBeenCalledWith('u1', 1, 5);
  });
});
