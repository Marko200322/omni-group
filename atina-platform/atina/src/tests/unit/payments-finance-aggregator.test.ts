import * as db from '../../database/connection';
import axios from 'axios';
import { config } from '../../config';

jest.mock('../../database/connection');
jest.mock('axios');
jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// eslint-disable-next-line no-var
var billingApi: { getPlanBySlug: jest.Mock; createInvoice: jest.Mock };

jest.mock('../../modules/billing/service/billing.service', () => {
  billingApi = {
    getPlanBySlug: jest.fn().mockResolvedValue({
      id: 'plan-pro',
      name: 'Pro',
      price_monthly: 29,
      price_yearly: 290,
    }),
    createInvoice: jest.fn().mockResolvedValue({ invoice_number: 'INV-1', amount: 29, total_amount: 29, currency: 'EUR' }),
  };
  return { BillingService: jest.fn().mockImplementation(() => billingApi) };
});

const mockFinance = {
  isConfigured: jest.fn().mockReturnValue(true),
  createPayPalOrder: jest.fn(),
  capturePayPalOrder: jest.fn(),
  createWiseTransfer: jest.fn(),
};

jest.mock('../../integrations', () => ({
  getFinanceClient: () => mockFinance,
  getAiClient: jest.fn().mockReturnValue({ chat: jest.fn().mockResolvedValue({ content: '' }) }),
}));

jest.mock('../../modules/payments/service/payment-notifications.service', () => ({
  PaymentNotificationsService: jest.fn().mockImplementation(() => ({
    sendInvoiceConfirmationToClient: jest.fn().mockResolvedValue(undefined),
    createInAppPaymentNotification: jest.fn().mockResolvedValue(undefined),
    buildPurchaseConfirmedMessage: jest.fn().mockReturnValue(''),
  })),
}));

jest.mock('../../modules/billing/service/revenue-allocation.service', () => ({
  RevenueAllocationService: jest.fn().mockImplementation(() => ({
    allocateConfirmedPayment: jest.fn().mockResolvedValue({ alreadyApplied: false, lines: [] }),
  })),
}));

jest.mock('../../modules/billing/service/deliverable-fulfillment.service', () => ({
  DeliverableFulfillmentService: jest.fn().mockImplementation(() => ({
    dispatchAfterPaymentConfirm: jest.fn(),
  })),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PaymentsService } = require('../../modules/payments/service/payments.service');

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;
const mockTransaction = db.transaction as jest.MockedFunction<typeof db.transaction>;
const mockAxios = axios as jest.Mocked<typeof axios>;

const businessBuyer = { buyerCompany: 'Acme Inc', buyerCountry: 'US', acceptB2bTerms: true };

describe('PaymentsService FINANCE aggregator', () => {
  const service = new PaymentsService();

  beforeEach(() => {
    jest.clearAllMocks();
    mockFinance.isConfigured.mockReturnValue(true);
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);
    mockTransaction.mockImplementation(async (fn) => {
      const client = { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 1 }) };
      return fn(client as never);
    });
  });

  const aggregatorPayment = {
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    status: 'pending',
    amount: 29,
    currency: 'EUR',
    provider_payment_id: 'FIN_ORD',
    provider_charge_id: null,
    metadata: { purchaseType: 'platform_plan', planSlug: 'pro', billingCycle: 'monthly', via: 'finance_aggregator' },
  };

  /** Routes repository SQL for the capture path: the PayPal row, then the confirm read. */
  function routeAggregatorCapture() {
    mockQuery.mockImplementation((async (sql: string) => {
      if (sql.includes("provider = 'paypal' AND provider_payment_id")) return { rows: [aggregatorPayment], rowCount: 1 };
      if (sql.includes('SELECT user_id, metadata, amount, currency, status FROM payments')) {
        return { rows: [aggregatorPayment], rowCount: 1 };
      }
      if (sql.includes('FROM users')) return { rows: [{ email: 'a@acme.com', name: 'A' }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    }) as never);
  }

  it('createPayPalOrder delegates to finance client when PayPal keys are not set directly', async () => {
    mockFinance.createPayPalOrder.mockResolvedValue({ orderId: 'FIN_ORD', approveUrl: 'https://fin/approve' });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'acc-1' }], rowCount: 1 } as never);
    const out = await service.createPayPalOrder('u1', 'pro', 'monthly', undefined, businessBuyer);
    expect(out).toMatchObject({ orderId: 'FIN_ORD', approveUrl: 'https://fin/approve', amount: 29, currency: 'EUR' });
    expect(out.reference).toMatch(/^OMNI-/);
    expect(mockAxios.post).not.toHaveBeenCalled();
  });

  it('direct PayPal keys take precedence over the aggregator', async () => {
    const paypal = config.paypal as { clientId: string; clientSecret: string; webhookId: string };
    const saved = { ...paypal };
    Object.assign(paypal, { clientId: 'id', clientSecret: 'secret', webhookId: 'WH' });
    try {
      mockAxios.post.mockResolvedValueOnce({ data: { access_token: 'tok', expires_in: 3600 } } as never);
      mockAxios.request.mockResolvedValueOnce({
        data: { id: 'DIRECT_ORD', status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'payer-action', href: 'https://pp/approve' }] },
      } as never);
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: 'acc-1' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'pay-direct' }], rowCount: 1 } as never);
      const out = await service.createPayPalOrder('u1', 'pro', 'monthly', undefined, businessBuyer);
      expect(out).toMatchObject({ orderId: 'DIRECT_ORD', approveUrl: 'https://pp/approve', paymentId: 'pay-direct' });
      expect(mockFinance.createPayPalOrder).not.toHaveBeenCalled();
    } finally {
      Object.assign(paypal, saved);
    }
  });

  it('capturePayPalOrder uses finance capture for aggregator orders and confirms with an invoice', async () => {
    mockFinance.capturePayPalOrder.mockResolvedValue({ captureId: 'CAP_FIN' });
    routeAggregatorCapture();
    mockTransaction.mockImplementation(async (fn) =>
      fn({ query: jest.fn().mockResolvedValue({ rows: [{ id: 'sub-1' }], rowCount: 1 }) } as never),
    );

    const out = await service.capturePayPalOrder('FIN_ORD', aggregatorPayment.user_id);

    expect(out).toMatchObject({ status: 'completed', planSlug: 'pro' });
    expect(mockAxios.post).not.toHaveBeenCalled();
    expect(mockFinance.capturePayPalOrder).toHaveBeenCalledWith('FIN_ORD', { userId: aggregatorPayment.user_id });
    expect(billingApi.createInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ billingDetails: expect.objectContaining({ paymentMethod: 'PayPal', paymentProvider: 'paypal' }) }),
      expect.anything(),
    );
  });

  it('capturePayPalOrder throws when finance capture returns null', async () => {
    mockFinance.capturePayPalOrder.mockResolvedValue(null);
    routeAggregatorCapture();

    await expect(service.capturePayPalOrder('FIN_ORD', aggregatorPayment.user_id)).rejects.toThrow(
      'Finance aggregator PayPal capture failed',
    );
    expect(billingApi.createInvoice).not.toHaveBeenCalled();
  });

  it('createWiseTransfer returns finance remote payload', async () => {
    mockFinance.createWiseTransfer.mockResolvedValue({
      paymentId: 'wise-remote',
      reference: 'REF-1',
      amount: 29,
      currency: 'USD',
      instructions: { iban: 'X' },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: 'acc-1' }], rowCount: 1 } as never)
      .mockResolvedValueOnce({ rows: [{ id: 'wise-local' }], rowCount: 1 } as never);
    const out = await service.createWiseTransfer('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'pro', 'monthly', undefined, businessBuyer);
    expect(out.paymentId).toBe('wise-local');
    expect(mockQuery).toHaveBeenCalled();
  });
});
