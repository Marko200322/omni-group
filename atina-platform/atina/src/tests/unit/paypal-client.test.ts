import axios from 'axios';
import { config } from '../../config';
import {
  PAYPAL_TIMEOUT_MS,
  PayPalApiError,
  PayPalClient,
  captureIdFromRefund,
  isPayPalConfigured,
  payPalAmountValue,
  payPalApiBase,
  payPalApproveUrl,
  payPalSubscriptionApproveUrl,
} from '../../modules/payments/lib/paypal-client';

jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  return { __esModule: true, default: { post: jest.fn(), request: jest.fn(), isAxiosError: actual.isAxiosError }, AxiosError: actual.AxiosError };
});

const mockAxios = axios as jest.Mocked<typeof axios>;
const paypalCfg = config.paypal as { clientId: string; clientSecret: string; webhookId: string; mode: string; apiBaseUrl: string };
const saved = { ...paypalCfg };

const orderInput = {
  paymentId: '11111111-2222-4333-8444-555555555555',
  reference: 'OMNI-ABCDEF12-1767225600000',
  amount: 562.5,
  currency: 'EUR' as const,
  itemName: 'Landing page · Retail',
  description: 'Deliverable — Landing page · Retail',
  brandName: 'Omni Group Tech',
  returnUrl: 'https://omnigrouptech.com/dashboard/billing/paypal/success?deliverable=landing',
  cancelUrl: 'https://omnigrouptech.com/dashboard/billing/cancel?provider=paypal',
};

function tokenOnce() {
  mockAxios.post.mockResolvedValueOnce({ data: { access_token: 'A21-token', expires_in: 32400 } } as never);
}

describe('PayPal client', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    paypalCfg.clientId = 'client-id';
    paypalCfg.clientSecret = 'client-secret';
    paypalCfg.webhookId = 'WH-123';
    paypalCfg.mode = 'sandbox';
    paypalCfg.apiBaseUrl = '';
  });

  afterAll(() => {
    Object.assign(paypalCfg, saved);
  });

  it('is configured only with client id, secret and webhook id', () => {
    expect(isPayPalConfigured()).toBe(true);
    paypalCfg.webhookId = ' ';
    expect(isPayPalConfigured()).toBe(false);
    paypalCfg.webhookId = 'WH-123';
    paypalCfg.clientSecret = '';
    expect(isPayPalConfigured()).toBe(false);
  });

  it('targets sandbox by default and the live host only in live mode', () => {
    expect(payPalApiBase()).toBe('https://api-m.sandbox.paypal.com');
    paypalCfg.mode = 'live';
    expect(payPalApiBase()).toBe('https://api-m.paypal.com');
    paypalCfg.apiBaseUrl = 'http://127.0.0.1:4010/';
    expect(payPalApiBase()).toBe('http://127.0.0.1:4010');
  });

  it('ignores PAYPAL_API_BASE_URL in production', () => {
    const env = { ...process.env };
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      Object.assign(process.env, {
        PAYPAL_API_BASE_URL: 'http://attacker.test',
        NODE_ENV: 'production',
        JWT_SECRET: 'j'.repeat(40),
        JWT_REFRESH_SECRET: 'r'.repeat(40),
        DB_PASSWORD: 'unit-db-pass',
        ADMIN_PASSWORD: 'unit-admin-pass',
        REDIS_PASSWORD: 'unit-redis-pass',
        FACTORY_PHASE: 'M6',
      });
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        expect(require('../../config').config.paypal.apiBaseUrl).toBe('');
      });
      process.env.NODE_ENV = 'test';
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        expect(require('../../config').config.paypal.apiBaseUrl).toBe('http://attacker.test');
      });
    } finally {
      process.env = env;
      warn.mockRestore();
    }
  });

  it('formats amounts with two decimals', () => {
    expect(payPalAmountValue(562.5)).toBe('562.50');
    expect(payPalAmountValue(29)).toBe('29.00');
    expect(payPalAmountValue(0.1 + 0.2)).toBe('0.30');
  });

  it('creates an order with the payment id as custom_id, the OMNI reference as invoice_id, a timeout and an idempotency key', async () => {
    tokenOnce();
    mockAxios.request.mockResolvedValueOnce({ data: { id: 'ORDER-1', status: 'PAYER_ACTION_REQUIRED', links: [] } } as never);
    const client = new PayPalClient();

    await client.createOrder(orderInput);

    expect(mockAxios.post).toHaveBeenCalledWith(
      'https://api-m.sandbox.paypal.com/v1/oauth2/token',
      'grant_type=client_credentials',
      expect.objectContaining({ auth: { username: 'client-id', password: 'client-secret' }, timeout: PAYPAL_TIMEOUT_MS }),
    );
    const req = mockAxios.request.mock.calls[0][0] as {
      url: string;
      timeout: number;
      headers: Record<string, string>;
      data: { intent: string; purchase_units: Array<Record<string, unknown>>; payment_source: { paypal: { experience_context: Record<string, string> } } };
    };
    expect(req.url).toBe('https://api-m.sandbox.paypal.com/v2/checkout/orders');
    expect(req.timeout).toBe(PAYPAL_TIMEOUT_MS);
    expect(req.headers).toMatchObject({
      Authorization: 'Bearer A21-token',
      'PayPal-Request-Id': `order-${orderInput.paymentId}`,
      Prefer: 'return=representation',
    });
    expect(req.data.intent).toBe('CAPTURE');
    expect(req.data.purchase_units[0]).toMatchObject({
      custom_id: orderInput.paymentId,
      invoice_id: orderInput.reference,
      amount: { currency_code: 'EUR', value: '562.50', breakdown: { item_total: { currency_code: 'EUR', value: '562.50' } } },
      items: [expect.objectContaining({ quantity: '1', category: 'DIGITAL_GOODS', unit_amount: { currency_code: 'EUR', value: '562.50' } })],
    });
    expect(req.data.payment_source.paypal.experience_context).toMatchObject({
      shipping_preference: 'NO_SHIPPING',
      user_action: 'PAY_NOW',
      return_url: orderInput.returnUrl,
      cancel_url: orderInput.cancelUrl,
    });
  });

  it('reuses the access token until it expires', async () => {
    tokenOnce();
    mockAxios.request.mockResolvedValue({ data: { id: 'O' } } as never);
    const client = new PayPalClient();
    await client.getOrder('O');
    await client.getOrder('O');
    expect(mockAxios.post).toHaveBeenCalledTimes(1);
  });

  it('captures with a stable PayPal-Request-Id per payment so a retried capture is not charged twice', async () => {
    tokenOnce();
    mockAxios.request.mockResolvedValue({ data: { id: 'ORDER-1', status: 'COMPLETED' } } as never);
    const client = new PayPalClient();
    await client.captureOrder('ORDER-1', orderInput.paymentId);
    await client.captureOrder('ORDER-1', orderInput.paymentId);
    const ids = mockAxios.request.mock.calls.map((c) => (c[0] as { headers: Record<string, string> }).headers['PayPal-Request-Id']);
    expect(ids).toEqual([`capture-${orderInput.paymentId}`, `capture-${orderInput.paymentId}`]);
    expect((mockAxios.request.mock.calls[0][0] as { url: string }).url).toBe(
      'https://api-m.sandbox.paypal.com/v2/checkout/orders/ORDER-1/capture',
    );
  });

  it('maps PayPal errors to an issue code and debug id', async () => {
    tokenOnce();
    const err = Object.assign(new Error('Request failed with status code 422'), {
      isAxiosError: true,
      response: { status: 422, data: { name: 'UNPROCESSABLE_ENTITY', debug_id: 'dbg-9', details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] } },
    });
    mockAxios.request.mockRejectedValueOnce(err);
    const client = new PayPalClient();
    await expect(client.captureOrder('ORDER-1', 'p')).rejects.toMatchObject({
      name: 'PayPalApiError',
      status: 422,
      issue: 'ORDER_ALREADY_CAPTURED',
      debugId: 'dbg-9',
    });
  });

  it('reports a timeout as TIMEOUT', async () => {
    tokenOnce();
    mockAxios.request.mockRejectedValueOnce(Object.assign(new Error('timeout of 30000ms exceeded'), { isAxiosError: true, code: 'ECONNABORTED' }));
    await expect(new PayPalClient().getOrder('O')).rejects.toMatchObject({ issue: 'TIMEOUT', status: null });
  });

  it('refuses to call PayPal without credentials', async () => {
    paypalCfg.clientId = '';
    await expect(new PayPalClient().getOrder('O')).rejects.toMatchObject({ issue: 'NOT_CONFIGURED' });
    expect(mockAxios.post).not.toHaveBeenCalled();
  });

  describe('webhook signature', () => {
    const headers = {
      authAlgo: 'SHA256withRSA',
      certUrl: 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-1',
      transmissionId: 'f3a1',
      transmissionSig: 'c2ln',
      transmissionTime: '2027-02-05T10:15:00Z',
    };

    it('posts the raw event bytes inside the verification envelope and accepts SUCCESS', async () => {
      tokenOnce();
      mockAxios.request.mockResolvedValueOnce({ data: { verification_status: 'SUCCESS' } } as never);
      const raw = '{"id":"WH-1","event_type":"PAYMENT.CAPTURE.COMPLETED","resource":{"amount":{"value":"562.50"}},"x":1.0}';

      await expect(new PayPalClient().verifyWebhookSignature(headers, raw)).resolves.toBe(true);

      const req = mockAxios.request.mock.calls[0][0] as { url: string; data: string; timeout: number };
      expect(req.url).toBe('https://api-m.sandbox.paypal.com/v1/notifications/verify-webhook-signature');
      expect(req.timeout).toBe(PAYPAL_TIMEOUT_MS);
      expect(typeof req.data).toBe('string');
      expect(req.data).toContain(`"webhook_event":${raw}}`);
      expect(JSON.parse(req.data)).toMatchObject({
        auth_algo: 'SHA256withRSA',
        cert_url: headers.certUrl,
        transmission_id: 'f3a1',
        transmission_sig: 'c2ln',
        transmission_time: headers.transmissionTime,
        webhook_id: 'WH-123',
      });
    });

    it('rejects FAILURE and requests without transmission headers', async () => {
      tokenOnce();
      mockAxios.request.mockResolvedValueOnce({ data: { verification_status: 'FAILURE' } } as never);
      const client = new PayPalClient();
      await expect(client.verifyWebhookSignature(headers, '{}')).resolves.toBe(false);
      await expect(client.verifyWebhookSignature({ ...headers, transmissionSig: undefined }, '{}')).resolves.toBe(false);
      expect(mockAxios.request).toHaveBeenCalledTimes(1);
    });

    it('cannot verify without PAYPAL_WEBHOOK_ID', async () => {
      paypalCfg.webhookId = '';
      await expect(new PayPalClient().verifyWebhookSignature(headers, '{}')).rejects.toBeInstanceOf(PayPalApiError);
    });
  });

  it('reads the approval link and the refunded capture id', () => {
    expect(payPalApproveUrl({ id: 'O', status: 'CREATED', links: [{ rel: 'payer-action', href: 'https://pp/approve' }] })).toBe('https://pp/approve');
    expect(payPalApproveUrl({ id: 'O', status: 'CREATED', links: [{ rel: 'approve', href: 'https://pp/old' }] })).toBe('https://pp/old');
    expect(payPalApproveUrl({ id: 'O', status: 'CREATED', links: [{ rel: 'self', href: '#' }] })).toBeUndefined();
    expect(captureIdFromRefund({ links: [{ rel: 'up', href: 'https://api-m.paypal.com/v2/payments/captures/2GG279541U471931P' }] })).toBe(
      '2GG279541U471931P',
    );
    expect(captureIdFromRefund({ links: [] })).toBeNull();
  });

  describe('subscriptions', () => {
    type Req = { method: string; url: string; headers: Record<string, string>; data: Record<string, unknown> };
    const lastReq = () => mockAxios.request.mock.calls.at(-1)![0] as unknown as Req;

    it('creates a SERVICE product with a caller-chosen id and an idempotency key', async () => {
      tokenOnce();
      mockAxios.request.mockResolvedValueOnce({ data: { id: 'OMNI-CARE-PLAN' } } as never);
      await new PayPalClient().createProduct({ id: 'OMNI-CARE-PLAN', name: 'Omni Care plan', description: 'Care plan' });
      expect(lastReq()).toMatchObject({
        method: 'POST',
        url: 'https://api-m.sandbox.paypal.com/v1/catalogs/products',
        headers: { 'PayPal-Request-Id': 'product-OMNI-CARE-PLAN' },
        data: { id: 'OMNI-CARE-PLAN', type: 'SERVICE' },
      });
    });

    it('creates a fixed-price monthly plan that renews until cancelled and suspends after the failure threshold', async () => {
      tokenOnce();
      mockAxios.request.mockResolvedValueOnce({ data: { id: 'P-1', status: 'ACTIVE' } } as never);
      await new PayPalClient().createPlan({
        productId: 'OMNI-CARE-PLAN',
        name: 'Care plan — Care Plus (monthly)',
        description: 'Care plan',
        amount: 450,
        currency: 'EUR',
        intervalUnit: 'MONTH',
        paymentFailureThreshold: 3,
        requestId: 'plan-sandbox-care-plan-professional-MONTH-EUR-45000',
      });
      const req = lastReq();
      expect(req.url).toBe('https://api-m.sandbox.paypal.com/v1/billing/plans');
      expect(req.headers['PayPal-Request-Id']).toBe('plan-sandbox-care-plan-professional-MONTH-EUR-45000');
      expect(req.data).toMatchObject({
        product_id: 'OMNI-CARE-PLAN',
        status: 'ACTIVE',
        billing_cycles: [
          {
            frequency: { interval_unit: 'MONTH', interval_count: 1 },
            tenure_type: 'REGULAR',
            total_cycles: 0,
            pricing_scheme: { fixed_price: { currency_code: 'EUR', value: '450.00' } },
          },
        ],
        payment_preferences: { auto_bill_outstanding: true, payment_failure_threshold: 3 },
      });
    });

    it('creates a subscription with our id as custom_id and SUBSCRIBE_NOW, idempotent per local subscription', async () => {
      tokenOnce();
      mockAxios.request.mockResolvedValueOnce({
        data: { id: 'I-1', status: 'APPROVAL_PENDING', links: [{ rel: 'approve', href: 'https://pp/sub-approve' }] },
      } as never);
      const sub = await new PayPalClient().createSubscription({
        planId: 'P-1',
        subscriptionId: 'local-1',
        brandName: 'Omni Group Tech',
        returnUrl: 'https://omnigrouptech.com/dashboard/billing/paypal/subscription?local=local-1',
        cancelUrl: 'https://omnigrouptech.com/dashboard/billing/cancel?provider=paypal',
      });
      expect(lastReq()).toMatchObject({
        url: 'https://api-m.sandbox.paypal.com/v1/billing/subscriptions',
        headers: { 'PayPal-Request-Id': 'subscription-local-1' },
        data: {
          plan_id: 'P-1',
          custom_id: 'local-1',
          application_context: { user_action: 'SUBSCRIBE_NOW', shipping_preference: 'NO_SHIPPING' },
        },
      });
      expect(payPalSubscriptionApproveUrl(sub)).toBe('https://pp/sub-approve');
      expect(payPalSubscriptionApproveUrl({ id: 'I-2', status: 'ACTIVE', links: [] })).toBeUndefined();
    });

    it('cancels with a reason and lists transactions for a time window', async () => {
      tokenOnce();
      mockAxios.request.mockResolvedValueOnce({ data: '' } as never);
      const client = new PayPalClient();
      await client.cancelSubscription('I-1', 'Cancelled by the client in the portal');
      expect(lastReq()).toMatchObject({
        method: 'POST',
        url: 'https://api-m.sandbox.paypal.com/v1/billing/subscriptions/I-1/cancel',
        data: { reason: 'Cancelled by the client in the portal' },
      });
      mockAxios.request.mockResolvedValueOnce({ data: { transactions: [{ id: 'SALE-1', status: 'COMPLETED' }] } } as never);
      const txs = await client.listSubscriptionTransactions('I-1', new Date('2027-02-01T00:00:00Z'), new Date('2027-03-01T00:00:00Z'));
      expect(txs).toEqual([{ id: 'SALE-1', status: 'COMPLETED' }]);
      expect(lastReq().url).toBe(
        'https://api-m.sandbox.paypal.com/v1/billing/subscriptions/I-1/transactions?start_time=2027-02-01T00%3A00%3A00.000Z&end_time=2027-03-01T00%3A00%3A00.000Z',
      );
    });
  });
});
