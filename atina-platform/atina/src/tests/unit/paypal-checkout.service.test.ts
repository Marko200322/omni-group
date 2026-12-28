/**
 * PayPal checkout (packages + SaaS plans): order creation, idempotent capture, webhook and invoice snapshot.
 * PayPal itself is replaced by a fake client; payments live in an in-memory repository.
 */
import { config } from '../../config';
import { PaymentError, NotFoundError, ValidationError } from '../../utils/errors';
import { PayPalApiError, type PayPalCapture, type PayPalOrder } from '../../modules/payments/lib/paypal-client';
import { SAAS_PRICE_BOOK } from '../../modules/billing/lib/saas-price-book';
import { applyCountryPriceIndex, getCountryPriceIndex } from '../../modules/billing/lib/country-pricing';
import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';

jest.mock('../../database/connection', () => ({
  query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  transaction: jest.fn(),
}));

jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

type Row = {
  id: string;
  user_id: string;
  status: string;
  amount: number;
  currency: string;
  provider: string;
  provider_payment_id: string | null;
  provider_charge_id: string | null;
  description: string;
  metadata: Record<string, unknown>;
  refunded_amount?: number;
};

// eslint-disable-next-line no-var
var store: {
  payments: Map<string, Row>;
  events: Map<string, { status: string; updatedAt: number }>;
  seq: number;
  completeCalls: number;
};

jest.mock('../../modules/payments/repository/payments.repository', () => {
  store = { payments: new Map(), events: new Map(), seq: 0, completeCalls: 0 };
  const ok = (rows: unknown[] = [], rowCount = rows.length) => Promise.resolve({ rows, rowCount });
  const paypal = (pred: (r: Row) => boolean) => [...store.payments.values()].filter((r) => r.provider === 'paypal' && pred(r));
  const unconfirmed = (r: Row) => r.status === 'pending' || r.status === 'processing';
  class PaymentsRepository {
    runInTransaction<T>(fn: (client: unknown) => Promise<T>) {
      return fn({});
    }
    insertPendingPayPalPayment(p: { userId: string; amount: number; currency: string; orderId?: string | null; description: string; metadataJson: string }) {
      store.seq += 1;
      const id = `00000000-0000-4000-8000-${String(store.seq).padStart(12, '0')}`;
      store.payments.set(id, {
        id,
        user_id: p.userId,
        status: 'pending',
        amount: p.amount,
        currency: p.currency,
        provider: 'paypal',
        provider_payment_id: p.orderId ?? null,
        provider_charge_id: null,
        description: p.description,
        metadata: JSON.parse(p.metadataJson),
      });
      return ok([{ id }]);
    }
    insertManualPendingPayment(p: { userId: string; amount: number; currency: string; description: string; metadataJson: string }) {
      store.seq += 1;
      const id = `00000000-0000-4000-8000-${String(store.seq).padStart(12, '0')}`;
      store.payments.set(id, {
        id,
        user_id: p.userId,
        status: 'pending',
        amount: p.amount,
        currency: p.currency,
        provider: 'manual',
        provider_payment_id: null,
        provider_charge_id: null,
        description: p.description,
        metadata: JSON.parse(p.metadataJson),
      });
      return ok([{ id }]);
    }
    updateProviderPaymentId(id: string, orderId: string) {
      const r = store.payments.get(id);
      if (r) r.provider_payment_id = orderId;
      return ok([], r ? 1 : 0);
    }
    getPayPalPaymentByOrderId(orderId: string) {
      return ok(paypal((r) => r.provider_payment_id === orderId).slice(0, 1));
    }
    getPayPalPaymentById(id: string) {
      return ok(paypal((r) => r.id === id));
    }
    getPayPalPaymentByCaptureId(captureId: string) {
      return ok(paypal((r) => r.provider_charge_id === captureId).slice(0, 1));
    }
    recordPayPalCapture(id: string, captureId: string, patch: Record<string, unknown>, processing: boolean) {
      const r = store.payments.get(id);
      if (!r || !unconfirmed(r)) return ok([], 0);
      r.provider_charge_id = captureId;
      r.metadata = { ...r.metadata, ...patch };
      if (processing) r.status = 'processing';
      return ok([], 1);
    }
    markPayPalPaymentFailed(id: string, patch: Record<string, unknown>) {
      const r = store.payments.get(id);
      if (!r || !unconfirmed(r)) return ok([], 0);
      r.status = 'failed';
      r.metadata = { ...r.metadata, ...patch };
      return ok([{ id }]);
    }
    patchPaymentMetadata(id: string, patch: Record<string, unknown>) {
      const r = store.payments.get(id);
      if (r) r.metadata = { ...r.metadata, ...patch };
      return ok([], r ? 1 : 0);
    }
    getPaymentForConfirm(id: string, provider: string) {
      const r = store.payments.get(id);
      return ok(r && r.provider === provider ? [{ ...r, metadata: { ...r.metadata } }] : []);
    }
    async markPaymentCompleted(_client: unknown, id: string) {
      store.completeCalls += 1;
      // Yield so concurrent confirmations interleave like separate DB round-trips.
      await new Promise((resolve) => setImmediate(resolve));
      const r = store.payments.get(id);
      if (!r || !unconfirmed(r)) return { rows: [], rowCount: 0 };
      r.status = 'completed';
      return { rows: [{ id }], rowCount: 1 };
    }
    getUserById() {
      return ok([{ id: 'u1', email: 'buyer@acme.de', name: 'Ana Buyer' }]);
    }
    insertActiveSubscriptionReturningId() {
      return ok([{ id: 'sub-1' }]);
    }
    updateUserPlanId() {
      return ok([], 1);
    }
    countCompletedDeliverableCustomers() {
      return ok([{ n: '0' }]);
    }
    claimPayPalWebhookEvent(eventId: string) {
      const e = store.events.get(eventId);
      if (e && e.status !== 'failed') return ok([], 0);
      store.events.set(eventId, { status: 'processing', updatedAt: Date.now() });
      return ok([{ event_id: eventId }]);
    }
    completePayPalWebhookEvent(eventId: string) {
      store.events.set(eventId, { status: 'completed', updatedAt: Date.now() });
      return ok([], 1);
    }
    failPayPalWebhookEvent(eventId: string) {
      store.events.set(eventId, { status: 'failed', updatedAt: Date.now() });
      return ok([], 1);
    }
    markPaymentRefunded(id: string, refundedAmount: number, fully: boolean) {
      const r = store.payments.get(id);
      if (r) {
        r.refunded_amount = refundedAmount;
        if (fully) r.status = 'refunded';
      }
      return ok([], r ? 1 : 0);
    }
    noteFulfillmentRefund = jest.fn().mockResolvedValue({ rows: [], rowCount: 1 });
  }
  return { PaymentsRepository };
});

// eslint-disable-next-line no-var
var fakePayPal: {
  createOrder: jest.Mock;
  captureOrder: jest.Mock;
  getOrder: jest.Mock;
  verifyWebhookSignature: jest.Mock;
};

jest.mock('../../modules/payments/lib/paypal-client', () => {
  const actual = jest.requireActual('../../modules/payments/lib/paypal-client');
  fakePayPal = {
    createOrder: jest.fn(),
    captureOrder: jest.fn(),
    getOrder: jest.fn(),
    verifyWebhookSignature: jest.fn(),
  };
  return { ...actual, getPayPalClient: () => fakePayPal };
});

// eslint-disable-next-line no-var
var billingApi: { getPlanBySlug: jest.Mock; createInvoice: jest.Mock };
jest.mock('../../modules/billing/service/billing.service', () => {
  billingApi = {
    getPlanBySlug: jest.fn(),
    createInvoice: jest.fn(),
  };
  return { BillingService: jest.fn().mockImplementation(() => billingApi) };
});

// eslint-disable-next-line no-var
var notifyApi: Record<string, jest.Mock>;
jest.mock('../../modules/payments/service/payment-notifications.service', () => {
  notifyApi = {
    sendInvoiceConfirmationToClient: jest.fn().mockResolvedValue(undefined),
    createInAppPaymentNotification: jest.fn().mockResolvedValue(undefined),
    buildPurchaseConfirmedMessage: jest.fn().mockReturnValue('Purchased'),
    sendManualCheckoutInstructions: jest.fn().mockResolvedValue(undefined),
  };
  return { PaymentNotificationsService: jest.fn().mockImplementation(() => notifyApi) };
});

jest.mock('../../modules/billing/service/revenue-allocation.service', () => ({
  RevenueAllocationService: jest.fn().mockImplementation(() => ({
    allocateConfirmedPayment: jest.fn().mockResolvedValue({ alreadyApplied: false, lines: [] }),
  })),
}));

// eslint-disable-next-line no-var
var fulfillmentApi: { dispatchAfterPaymentConfirm: jest.Mock };
jest.mock('../../modules/billing/service/deliverable-fulfillment.service', () => {
  fulfillmentApi = { dispatchAfterPaymentConfirm: jest.fn() };
  return { DeliverableFulfillmentService: jest.fn().mockImplementation(() => fulfillmentApi) };
});

// eslint-disable-next-line no-var
var recurringRepoApi: Record<string, jest.Mock>;
jest.mock('../../modules/payments/repository/recurring-subscriptions.repository', () => {
  recurringRepoApi = {
    getLocalSubscriptionId: jest.fn(),
    extendLocalSubscription: jest.fn().mockResolvedValue({ rows: [], rowCount: 1 }),
    linkLocalSubscription: jest.fn().mockResolvedValue({ rows: [], rowCount: 1 }),
  };
  return { RecurringSubscriptionsRepository: jest.fn().mockImplementation(() => recurringRepoApi) };
});

jest.mock('../../modules/marketing/lib/payment-attribution', () => ({ dispatchPaymentAttribution: jest.fn() }));
jest.mock('../../modules/billing/service/factory-phase-auto.service', () => ({
  factoryPhaseAutoService: { evaluate: jest.fn().mockResolvedValue(undefined) },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PaymentsService } = require('../../modules/payments/service/payments.service');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PayPalSubscriptionsService } = require('../../modules/payments/service/paypal-subscriptions.service');

const USER = 'u1';
const buyerDe = {
  buyerCompany: 'Acme GmbH',
  buyerCountry: 'DE',
  buyerVatId: 'DE123456789',
  acceptB2bTerms: true,
};
const proPlan = { id: 'plan-pro', name: 'Pro', slug: 'pro', description: 'Pro', price_monthly: 29, price_yearly: 290 };

const paypalCfg = config.paypal as { clientId: string; clientSecret: string; webhookId: string; mode: string };
const saved = { ...paypalCfg };

function approvedOrder(orderId: string): PayPalOrder {
  return { id: orderId, status: 'CREATED', links: [{ rel: 'payer-action', href: `https://www.sandbox.paypal.com/checkoutnow?token=${orderId}` }] };
}

function capturedOrder(payment: Row, overrides: Partial<PayPalCapture> = {}): PayPalOrder {
  return {
    id: payment.provider_payment_id ?? 'ORDER',
    status: 'COMPLETED',
    purchase_units: [
      {
        custom_id: payment.id,
        payments: {
          captures: [
            {
              id: 'CAP-1',
              status: 'COMPLETED',
              amount: { currency_code: payment.currency, value: payment.amount.toFixed(2) },
              custom_id: payment.id,
              create_time: '2027-02-05T10:14:00Z',
              update_time: '2027-02-05T10:15:00Z',
              ...overrides,
            },
          ],
        },
      },
    ],
  };
}

function onlyPayment(): Row {
  const rows = [...store.payments.values()];
  expect(rows).toHaveLength(1);
  return rows[0];
}

describe('PayPal checkout', () => {
  let service: InstanceType<typeof PaymentsService>;
  let resolveBuyerSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    store.payments.clear();
    store.events.clear();
    store.completeCalls = 0;
    paypalCfg.clientId = 'pp-client';
    paypalCfg.clientSecret = 'pp-secret';
    paypalCfg.webhookId = 'WH-ID';
    paypalCfg.mode = 'sandbox';
    billingApi.getPlanBySlug.mockResolvedValue(proPlan);
    billingApi.createInvoice.mockImplementation(async (data: { amount: number; totalAmount?: number; currency: string }) => ({
      invoice_number: 'INV-202702-0001',
      amount: data.amount,
      total_amount: data.totalAmount ?? data.amount,
      currency: data.currency,
      created_at: '2027-02-05T10:15:00Z',
    }));
    fakePayPal.createOrder.mockImplementation(async (input: { paymentId: string }) => approvedOrder(`ORDER-${input.paymentId.slice(-4)}`));
    service = new PaymentsService();
    resolveBuyerSpy = jest
      .spyOn(service, 'resolveB2bBuyer')
      .mockImplementation(async (_u: unknown, buyer: unknown) => ({ ...((buyer as object) ?? {}) }));
  });

  afterAll(() => {
    Object.assign(paypalCfg, saved);
  });

  describe('configuration gate', () => {
    it('hides PayPal and refuses orders unless client id, secret and webhook id are all set', async () => {
      paypalCfg.webhookId = '';
      expect(service.getPaymentMethods().methods.some((m: { id: string }) => m.id === 'paypal')).toBe(false);
      await expect(service.createDeliverablePayPalOrder(USER, { deliverableId: 'setup-quick', industryCategory: 'retail', ...buyerDe })).rejects.toThrow(
        'PayPal is not configured',
      );
      expect(fakePayPal.createOrder).not.toHaveBeenCalled();
      expect(store.payments.size).toBe(0);
    });

    it('lists PayPal with its mode and the Serbian-buyer exclusion when configured', () => {
      const paypal = service.getPaymentMethods().methods.find((m: { id: string }) => m.id === 'paypal');
      expect(paypal).toMatchObject({ available: true, mode: 'sandbox', excludedBuyerCountries: ['RS'] });
      expect(paypal.description).toMatch(/SANDBOX/);
      paypalCfg.mode = 'live';
      expect(service.getPaymentMethods().methods.find((m: { id: string }) => m.id === 'paypal')).toMatchObject({ mode: 'live' });
    });
  });

  describe('package order', () => {
    it('creates an EUR order at the charged (intro) price with an OMNI- reference and the B2B buyer snapshot', async () => {
      const out = await service.createDeliverablePayPalOrder(USER, {
        deliverableId: 'setup-quick',
        industryCategory: 'retail',
        ...buyerDe,
      });
      const payment = onlyPayment();
      expect(resolveBuyerSpy).toHaveBeenCalledWith(USER, expect.objectContaining(buyerDe), 'paypal_deliverable');
      expect(out.approveUrl).toContain('sandbox.paypal.com');
      expect(out.reference).toMatch(/^OMNI-/);
      expect(out.currency).toBe('EUR');
      expect(payment).toMatchObject({ status: 'pending', currency: 'EUR', amount: out.amount, provider_payment_id: out.orderId });
      expect(payment.metadata).toMatchObject({
        purchaseType: 'deliverable',
        deliverableId: 'setup-quick',
        industryCategory: 'retail',
        reference: out.reference,
        chargeEur: out.amount,
        listPriceEur: out.listPriceEur,
        buyerCompany: 'Acme GmbH',
        buyerCountry: 'DE',
        buyerVatId: 'DE123456789',
        paypalMode: 'sandbox',
      });
      expect(fakePayPal.createOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentId: payment.id,
          reference: out.reference,
          amount: out.amount,
          currency: 'EUR',
          returnUrl: expect.stringContaining('/dashboard/billing/paypal/success?deliverable=setup-quick'),
          cancelUrl: expect.stringContaining('/dashboard/billing/cancel?provider=paypal'),
        }),
      );
    });

    it('charges the same amount as the IBAN checkout for the same package', async () => {
      const manual = config.payments.manual as { accountName: string; iban: string };
      const savedManual = { ...manual };
      manual.accountName = 'Omni Group DOO';
      manual.iban = 'RS35100000000000000000';
      try {
        const viaPayPal = await service.createDeliverablePayPalOrder(USER, { deliverableId: 'landing__healthcare', ...buyerDe });
        const viaIban = await service.createDeliverableManualCheckout(USER, { deliverableId: 'landing__healthcare', ...buyerDe });
        expect(viaPayPal.amount).toBe(viaIban.amount);
        expect(viaPayPal.listPriceEur).toBe(viaIban.listPriceEur);
      } finally {
        Object.assign(manual, savedManual);
      }
    });

    it('prices a base package with a chosen industry as that industry SKU in quote, IBAN, PayPal and the invoice amount', async () => {
      const manual = config.payments.manual as { accountName: string; iban: string };
      const savedManual = { ...manual };
      manual.accountName = 'Omni Group DOO';
      manual.iban = 'RS35100000000000000000';
      const skuEur = getPackageAnchorEur('landing__finance');
      expect(skuEur).not.toBe(getPackageAnchorEur('landing'));
      try {
        for (const country of ['DE', 'HR']) {
          const buyer = { ...buyerDe, buyerCountry: country };
          const expected = applyCountryPriceIndex(skuEur, country);
          const results = [];
          for (const pkg of [{ deliverableId: 'landing', industryCategory: 'finance' }, { deliverableId: 'landing__finance' }]) {
            store.payments.clear();
            const viaPayPal = await service.createDeliverablePayPalOrder(USER, { ...pkg, ...buyer });
            const paypalRow = onlyPayment();
            const viaIban = await service.createDeliverableManualCheckout(USER, { ...pkg, ...buyer });
            const quote = await service.getDeliverablePriceQuote(pkg.deliverableId, { ...pkg, buyerCountry: country });
            expect(quote.listPriceEur).toBe(expected);
            expect(viaPayPal.listPriceEur).toBe(expected);
            expect(viaIban.listPriceEur).toBe(expected);
            expect(viaPayPal.amount).toBe(quote.chargeEur);
            expect(viaIban.amount).toBe(quote.chargeEur);
            expect(paypalRow.amount).toBe(quote.chargeEur);
            expect(paypalRow.metadata).toMatchObject({ industryCategory: 'finance', listPriceEur: expected });
            results.push(viaPayPal.amount);
          }
          expect(results[0]).toBe(results[1]);
        }
      } finally {
        Object.assign(manual, savedManual);
      }
    });

    it('keeps the base price when no industry SKU matches the chosen industry', async () => {
      const quote = await service.getDeliverablePriceQuote('landing', { industryCategory: 'not-an-industry' });
      expect(quote.listPriceEur).toBe(getPackageAnchorEur('landing'));
    });

    it('charges the country-indexed price shown in the quote, the same as IBAN, for every price group', async () => {
      const manual = config.payments.manual as { accountName: string; iban: string };
      const savedManual = { ...manual };
      manual.accountName = 'Omni Group DOO';
      manual.iban = 'RS35100000000000000000';
      const packages = [
        { deliverableId: 'landing__healthcare' },
        { deliverableId: 'custom-combo', industryCategory: 'retail', comboParts: ['landing', 'audit'] },
      ];
      const charged: Record<string, number> = {};
      try {
        for (const country of ['DE', 'US', 'HR', 'PL', 'BA']) {
          for (const pkg of packages) {
            const buyer = { ...buyerDe, buyerCountry: country };
            store.payments.clear();
            const viaPayPal = await service.createDeliverablePayPalOrder(USER, { ...pkg, ...buyer });
            const paypalRow = onlyPayment();
            const viaIban = await service.createDeliverableManualCheckout(USER, { ...pkg, ...buyer });
            const quote = await service.getDeliverablePriceQuote(pkg.deliverableId, { ...pkg, buyerCountry: country });
            expect({ country, pkg: pkg.deliverableId, paypal: viaPayPal.amount }).toEqual({
              country,
              pkg: pkg.deliverableId,
              paypal: viaIban.amount,
            });
            expect(viaPayPal.amount).toBe(quote.chargeEur);
            expect(viaPayPal.listPriceEur).toBe(quote.listPriceEur);
            expect(paypalRow.metadata.countryPriceIndex).toBe(getCountryPriceIndex(country));
            if (pkg.deliverableId === 'landing__healthcare') {
              expect(viaPayPal.listPriceEur).toBe(applyCountryPriceIndex(getPackageAnchorEur('landing__healthcare'), country));
            }
            charged[`${country}:${pkg.deliverableId}`] = viaPayPal.amount;
          }
        }
      } finally {
        Object.assign(manual, savedManual);
      }
      expect(charged['US:landing__healthcare']).toBe(charged['DE:landing__healthcare']);
      expect(charged['HR:landing__healthcare']).toBeLessThan(charged['DE:landing__healthcare']);
      expect(charged['BA:custom-combo']).toBeLessThan(charged['PL:custom-combo']);
    });

    it('prices a custom combo from its parts and keeps the combo line items for the invoice', async () => {
      const out = await service.createDeliverablePayPalOrder(USER, {
        deliverableId: 'custom-combo',
        industryCategory: 'retail',
        comboParts: ['landing', 'audit'],
        ...buyerDe,
      });
      const { metadata } = onlyPayment();
      expect(metadata.comboComponentPackageIds).toEqual(['landing__retail', 'audit__retail']);
      expect(Array.isArray(metadata.comboLineItems)).toBe(true);
      expect(out.listPriceEur).toBeGreaterThan(0);
    });

    it('requires the site URL for the SEO audit and stores the intake', async () => {
      await expect(
        service.createDeliverablePayPalOrder(USER, { deliverableId: 'seo-audit', industryCategory: 'retail', ...buyerDe }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(fakePayPal.createOrder).not.toHaveBeenCalled();

      await service.createDeliverablePayPalOrder(USER, {
        deliverableId: 'seo-audit',
        industryCategory: 'retail',
        seoSiteUrl: 'https://acme.de',
        seoCompetitorUrls: ['https://rival.de'],
        ...buyerDe,
      });
      expect(onlyPayment().metadata.seoAudit).toMatchObject({ siteUrl: expect.stringContaining('acme.de') });
    });

    it('refuses a package without an industry before talking to PayPal', async () => {
      await expect(service.createDeliverablePayPalOrder(USER, { deliverableId: 'setup-quick', ...buyerDe })).rejects.toMatchObject({
        code: 'INDUSTRY_REQUIRED',
      });
      expect(fakePayPal.createOrder).not.toHaveBeenCalled();
      expect(store.payments.size).toBe(0);
    });

    it('propagates B2B buyer refusals (sanctions, missing VAT ID) without creating an order', async () => {
      resolveBuyerSpy.mockRejectedValueOnce(Object.assign(new Error('Sanctioned region'), { statusCode: 403, code: 'B2B_SANCTIONED_REGION' }));
      await expect(
        service.createDeliverablePayPalOrder(USER, { deliverableId: 'setup-quick', industryCategory: 'retail', ...buyerDe }),
      ).rejects.toMatchObject({ code: 'B2B_SANCTIONED_REGION' });
      expect(fakePayPal.createOrder).not.toHaveBeenCalled();
    });

    it('refuses buyers registered in Serbia (NBS: a Serbian PayPal account collects only from abroad)', async () => {
      await expect(
        service.createDeliverablePayPalOrder(USER, {
          deliverableId: 'setup-quick',
          industryCategory: 'retail',
          ...buyerDe,
          buyerCountry: 'RS',
        }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'PAYPAL_BUYER_COUNTRY_NOT_ALLOWED' });
      expect(fakePayPal.createOrder).not.toHaveBeenCalled();
    });

    it('marks the payment failed when PayPal refuses the order and returns a client-safe error', async () => {
      fakePayPal.createOrder.mockRejectedValueOnce(new PayPalApiError('PayPal timeout', null, null, 'dbg-1'));
      await expect(
        service.createDeliverablePayPalOrder(USER, { deliverableId: 'setup-quick', industryCategory: 'retail', ...buyerDe }),
      ).rejects.toMatchObject({ statusCode: 502, code: 'PAYPAL_UNAVAILABLE' });
      expect(onlyPayment()).toMatchObject({ status: 'failed' });
      expect(onlyPayment().metadata.paypalError).toBe('PayPal timeout');
    });
  });

  describe('plan order', () => {
    it('creates a plan order in the requested currency (USD) at the plan price', async () => {
      const out = await service.createPayPalOrder(USER, 'pro', 'monthly', 'retail', buyerDe, 'USD');
      const payment = onlyPayment();
      expect(out.currency).toBe('USD');
      expect(payment).toMatchObject({ currency: 'USD', amount: out.amount });
      expect(payment.metadata).toMatchObject({ purchaseType: 'platform_plan', planSlug: 'pro', billingCycle: 'monthly', currency: 'USD' });
      expect(String(payment.metadata.reference)).toMatch(/^OMNI-/);
      expect(resolveBuyerSpy).toHaveBeenCalledWith(USER, buyerDe, 'paypal_plan');
      expect(fakePayPal.createOrder).toHaveBeenCalledWith(
        expect.objectContaining({ currency: 'USD', returnUrl: expect.stringContaining('/dashboard/billing/paypal/success?plan=pro') }),
      );
    });

    it('charges the card price, the same as the IBAN checkout, for every plan, cycle, currency and industry', async () => {
      const manual = config.payments.manual as { accountName: string; iban: string };
      const savedManual = { ...manual };
      manual.accountName = 'Omni Group DOO';
      manual.iban = 'RS35100000000000000000';
      billingApi.getPlanBySlug.mockImplementation(async (slug: string) => ({ ...proPlan, id: `plan-${slug}`, slug, name: slug }));
      try {
        for (const slug of ['starter', 'pro', 'enterprise'] as const) {
          for (const cycle of ['monthly', 'yearly'] as const) {
            for (const currency of ['EUR', 'USD'] as const) {
              const card = SAAS_PRICE_BOOK[slug][cycle][currency];
              for (const industry of [undefined, 'retail', 'healthcare']) {
                const viaPayPal = await service.createPayPalOrder(USER, slug, cycle, industry, buyerDe, currency);
                const viaIban = await service.createManualCheckout(USER, slug, cycle, industry, buyerDe, currency);
                expect({ slug, cycle, currency, industry, paypal: viaPayPal.amount, iban: viaIban.amount }).toEqual({
                  slug,
                  cycle,
                  currency,
                  industry,
                  paypal: card,
                  iban: card,
                });
                expect(viaPayPal.currency).toBe(currency);
              }
            }
          }
        }
        const paypalRows = [...store.payments.values()].filter((p) => p.provider === 'paypal');
        expect(paypalRows).toHaveLength(36);
        expect(paypalRows.every((p) => Number(p.amount) === SAAS_PRICE_BOOK[p.metadata.planSlug as 'pro'][p.metadata.billingCycle as 'monthly'][p.currency as 'EUR'])).toBe(true);
      } finally {
        Object.assign(manual, savedManual);
      }
    });

    it('refuses Serbian buyers for plans too', async () => {
      await expect(service.createPayPalOrder(USER, 'pro', 'monthly', null, { ...buyerDe, buyerCountry: 'rs' })).rejects.toMatchObject({
        code: 'PAYPAL_BUYER_COUNTRY_NOT_ALLOWED',
      });
    });
  });

  describe('capture', () => {
    async function pendingPackage() {
      const out = await service.createDeliverablePayPalOrder(USER, { deliverableId: 'setup-quick', industryCategory: 'retail', ...buyerDe });
      return { out, payment: onlyPayment() };
    }

    it('confirms once: invoice with payment method PayPal, capture id and paid time; fulfillment dispatched', async () => {
      const { out, payment } = await pendingPackage();
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment));

      const result = await service.capturePayPalOrder(out.orderId, USER);

      expect(result).toMatchObject({ status: 'completed', purchaseType: 'deliverable', deliverableId: 'setup-quick', reference: out.reference });
      expect(fakePayPal.captureOrder).toHaveBeenCalledWith(out.orderId, payment.id);
      expect(payment.status).toBe('completed');
      expect(payment.provider_charge_id).toBe('CAP-1');
      expect(billingApi.createInvoice).toHaveBeenCalledTimes(1);
      const invoice = billingApi.createInvoice.mock.calls[0][0];
      expect(invoice.paidAt).toEqual(new Date('2027-02-05T10:15:00Z'));
      expect(invoice.totalAmount ?? invoice.amount).toBe(out.amount);
      expect(invoice.billingDetails).toMatchObject({
        paymentProvider: 'paypal',
        paymentMethod: 'PayPal',
        paymentTransactionId: 'CAP-1',
        paidAt: '2027-02-05T10:15:00.000Z',
        paymentReference: out.reference,
        buyerCompany: 'Acme GmbH',
      });
      await new Promise((resolve) => setImmediate(resolve));
      expect(notifyApi.sendInvoiceConfirmationToClient).toHaveBeenCalledWith(
        expect.objectContaining({ paymentMethod: 'PayPal', paymentTransactionId: 'CAP-1', paidAt: '2027-02-05T10:15:00.000Z', userId: USER }),
      );
      expect(fulfillmentApi.dispatchAfterPaymentConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ paymentId: payment.id, purchaseType: 'deliverable', deliverableId: 'setup-quick' }),
      );
    });

    it('a Care tier added to the package prompts the buyer to start its monthly PayPal payment', async () => {
      const { out, payment } = await pendingPackage();
      Object.assign(payment.metadata, { maintenanceTierId: 'essential', maintenanceLabel: 'Care Basic' });
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment));
      await service.capturePayPalOrder(out.orderId, USER);
      await new Promise((resolve) => setImmediate(resolve));
      expect(notifyApi.createInAppPaymentNotification).toHaveBeenCalledWith(
        USER,
        'payment_pending',
        'Start your Care plan',
        expect.stringContaining('Care Basic'),
        expect.objectContaining({ paymentId: payment.id, maintenanceTierId: 'essential' }),
      );
    });

    it('an automatic renewal flagged recurringSkipDelivery is invoiced without a new delivery', async () => {
      const { out, payment } = await pendingPackage();
      Object.assign(payment.metadata, { recurringSubscriptionId: 'rs-9', recurringSkipDelivery: true, maintenanceTierId: 'essential', maintenanceLabel: 'Care Basic' });
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment));
      await service.capturePayPalOrder(out.orderId, USER);
      await new Promise((resolve) => setImmediate(resolve));
      expect(payment.status).toBe('completed');
      expect(billingApi.createInvoice).toHaveBeenCalledTimes(1);
      expect(fulfillmentApi.dispatchAfterPaymentConfirm).not.toHaveBeenCalled();
      expect(notifyApi.createInAppPaymentNotification).not.toHaveBeenCalledWith(USER, 'payment_pending', 'Start your Care plan', expect.anything(), expect.anything());
    });

    it('return page and webhook racing on the same order issue exactly one invoice (audit #5)', async () => {
      const { out, payment } = await pendingPackage();
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment));
      fakePayPal.verifyWebhookSignature.mockResolvedValue(true);
      const event = {
        id: 'WH-EVT-1',
        event_type: 'PAYMENT.CAPTURE.COMPLETED',
        resource: capturedOrder(payment).purchase_units![0].payments!.captures![0],
      };

      const [a, b] = await Promise.all([
        service.capturePayPalOrder(out.orderId, USER),
        service.handlePayPalWebhook(Buffer.from(JSON.stringify(event)), { transmissionId: 't' }),
      ]);

      expect(a.status).toBe('completed');
      expect(b).toBeUndefined();
      expect(payment.status).toBe('completed');
      expect(billingApi.createInvoice).toHaveBeenCalledTimes(1);
    });

    it('a second return-page capture (refresh) is a no-op that reports completed', async () => {
      const { out, payment } = await pendingPackage();
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment));
      await service.capturePayPalOrder(out.orderId, USER);
      const again = await service.capturePayPalOrder(out.orderId, USER);
      expect(again.status).toBe('completed');
      expect(fakePayPal.captureOrder).toHaveBeenCalledTimes(1);
      expect(billingApi.createInvoice).toHaveBeenCalledTimes(1);
    });

    it('ORDER_ALREADY_CAPTURED (webhook captured first) reads the order and confirms', async () => {
      const { out, payment } = await pendingPackage();
      fakePayPal.captureOrder.mockRejectedValueOnce(new PayPalApiError('already', 422, 'ORDER_ALREADY_CAPTURED', null));
      fakePayPal.getOrder.mockResolvedValueOnce(capturedOrder(payment));
      const result = await service.capturePayPalOrder(out.orderId, USER);
      expect(result.status).toBe('completed');
      expect(billingApi.createInvoice).toHaveBeenCalledTimes(1);
    });

    it('a capture held by PayPal stays processing without an invoice until the webhook completes it', async () => {
      const { out, payment } = await pendingPackage();
      fakePayPal.captureOrder.mockResolvedValueOnce(
        capturedOrder(payment, { status: 'PENDING', status_details: { reason: 'PENDING_REVIEW' } }),
      );
      const result = await service.capturePayPalOrder(out.orderId, USER);
      expect(result.status).toBe('pending');
      expect(payment.status).toBe('processing');
      expect(billingApi.createInvoice).not.toHaveBeenCalled();

      fakePayPal.verifyWebhookSignature.mockResolvedValue(true);
      await service.handlePayPalWebhook(
        Buffer.from(
          JSON.stringify({
            id: 'WH-EVT-2',
            event_type: 'PAYMENT.CAPTURE.COMPLETED',
            resource: { ...capturedOrder(payment).purchase_units![0].payments!.captures![0] },
          }),
        ),
        {},
      );
      expect(payment.status).toBe('completed');
      expect(billingApi.createInvoice).toHaveBeenCalledTimes(1);
    });

    it('a declined funding source returns a 402 the buyer can act on; the payment stays open for a retry', async () => {
      const { out, payment } = await pendingPackage();
      fakePayPal.captureOrder.mockRejectedValueOnce(new PayPalApiError('declined', 422, 'INSTRUMENT_DECLINED', null));
      await expect(service.capturePayPalOrder(out.orderId, USER)).rejects.toMatchObject({
        statusCode: 402,
        code: 'PAYPAL_INSTRUMENT_DECLINED',
      });
      expect(payment.status).toBe('pending');
    });

    it('a declined capture fails the payment without an invoice', async () => {
      const { out, payment } = await pendingPackage();
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment, { status: 'DECLINED' }));
      const result = await service.capturePayPalOrder(out.orderId, USER);
      expect(result.status).toBe('failed');
      expect(payment.status).toBe('failed');
      expect(billingApi.createInvoice).not.toHaveBeenCalled();
    });

    it('never confirms a capture whose amount or currency differs from the order', async () => {
      const { out, payment } = await pendingPackage();
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment, { amount: { currency_code: 'EUR', value: '1.00' } }));
      await expect(service.capturePayPalOrder(out.orderId, USER)).rejects.toBeInstanceOf(PaymentError);
      expect(payment.status).toBe('pending');
      expect(payment.metadata.paypalMismatch).toBeTruthy();
      expect(billingApi.createInvoice).not.toHaveBeenCalled();

      fakePayPal.captureOrder.mockResolvedValueOnce(
        capturedOrder(payment, { amount: { currency_code: 'USD', value: payment.amount.toFixed(2) } }),
      );
      await expect(service.capturePayPalOrder(out.orderId, USER)).rejects.toBeInstanceOf(PaymentError);
      expect(billingApi.createInvoice).not.toHaveBeenCalled();
    });

    it('never confirms a capture that belongs to another payment', async () => {
      const { out, payment } = await pendingPackage();
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment, { custom_id: '00000000-0000-4000-8000-999999999999' }));
      await expect(service.capturePayPalOrder(out.orderId, USER)).rejects.toBeInstanceOf(PaymentError);
      expect(billingApi.createInvoice).not.toHaveBeenCalled();
    });

    it('hides other buyers’ orders', async () => {
      const { out } = await pendingPackage();
      await expect(service.capturePayPalOrder(out.orderId, 'attacker')).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.capturePayPalOrder('ORDER-UNKNOWN', USER)).rejects.toBeInstanceOf(NotFoundError);
      expect(fakePayPal.captureOrder).not.toHaveBeenCalled();
    });

    it('activates the SaaS plan with an invoice in the plan currency', async () => {
      const out = await service.createPayPalOrder(USER, 'pro', 'yearly', null, buyerDe, 'EUR');
      const payment = onlyPayment();
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment));
      const result = await service.capturePayPalOrder(out.orderId, USER);
      expect(result).toMatchObject({ status: 'completed', purchaseType: 'platform_plan', planSlug: 'pro' });
      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          subscriptionId: 'sub-1',
          currency: 'EUR',
          paidAt: new Date('2027-02-05T10:15:00Z'),
          billingDetails: expect.objectContaining({ paymentMethod: 'PayPal', paymentTransactionId: 'CAP-1', billingCycle: 'yearly' }),
        }),
        expect.anything(),
      );
    });
  });

  describe('webhook', () => {
    const headers = {
      authAlgo: 'SHA256withRSA',
      certUrl: 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT',
      transmissionId: 'tid',
      transmissionSig: 'sig',
      transmissionTime: '2027-02-05T10:15:00Z',
    };

    it('rejects an invalid signature with 400 and touches nothing', async () => {
      fakePayPal.verifyWebhookSignature.mockResolvedValueOnce(false);
      await expect(
        service.handlePayPalWebhook(Buffer.from('{"id":"WH-X","event_type":"PAYMENT.CAPTURE.COMPLETED","resource":{}}'), headers),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(store.events.size).toBe(0);
    });

    it('answers 503 (PayPal retries) when PayPal cannot verify right now', async () => {
      fakePayPal.verifyWebhookSignature.mockRejectedValueOnce(new PayPalApiError('timeout', null, null, null));
      await expect(service.handlePayPalWebhook(Buffer.from('{}'), headers)).rejects.toMatchObject({ statusCode: 503 });
    });

    it('verifies against the exact raw bytes PayPal sent', async () => {
      fakePayPal.verifyWebhookSignature.mockResolvedValueOnce(true);
      const raw = '{"id":"WH-RAW","event_type":"BILLING.PLAN.CREATED",  "resource":{"id":"P-1"}}';
      await service.handlePayPalWebhook(Buffer.from(raw), headers);
      expect(fakePayPal.verifyWebhookSignature).toHaveBeenCalledWith(headers, raw);
    });

    it('CHECKOUT.ORDER.APPROVED captures server-side when the buyer never returns', async () => {
      const out = await service.createDeliverablePayPalOrder(USER, { deliverableId: 'setup-quick', industryCategory: 'retail', ...buyerDe });
      const payment = onlyPayment();
      fakePayPal.verifyWebhookSignature.mockResolvedValue(true);
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment));
      await service.handlePayPalWebhook(
        Buffer.from(
          JSON.stringify({
            id: 'WH-APPROVED',
            event_type: 'CHECKOUT.ORDER.APPROVED',
            resource: { id: out.orderId, status: 'APPROVED', purchase_units: [{ custom_id: payment.id }] },
          }),
        ),
        headers,
      );
      expect(payment.status).toBe('completed');
      expect(billingApi.createInvoice).toHaveBeenCalledTimes(1);
      expect(store.events.get('WH-APPROVED')?.status).toBe('completed');
    });

    it('a redelivered event is processed once', async () => {
      const out = await service.createDeliverablePayPalOrder(USER, { deliverableId: 'setup-quick', industryCategory: 'retail', ...buyerDe });
      const payment = onlyPayment();
      fakePayPal.verifyWebhookSignature.mockResolvedValue(true);
      fakePayPal.captureOrder.mockResolvedValue(capturedOrder(payment));
      const body = Buffer.from(
        JSON.stringify({
          id: 'WH-DUP',
          event_type: 'CHECKOUT.ORDER.APPROVED',
          resource: { id: out.orderId, purchase_units: [{ custom_id: payment.id }] },
        }),
      );
      await service.handlePayPalWebhook(body, headers);
      await service.handlePayPalWebhook(body, headers);
      expect(fakePayPal.captureOrder).toHaveBeenCalledTimes(1);
      expect(billingApi.createInvoice).toHaveBeenCalledTimes(1);
    });

    it('a failed event is released so PayPal’s retry is processed', async () => {
      const out = await service.createDeliverablePayPalOrder(USER, { deliverableId: 'setup-quick', industryCategory: 'retail', ...buyerDe });
      const payment = onlyPayment();
      fakePayPal.verifyWebhookSignature.mockResolvedValue(true);
      fakePayPal.captureOrder.mockRejectedValueOnce(new PayPalApiError('boom', 500, null, null));
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment));
      const body = Buffer.from(
        JSON.stringify({ id: 'WH-RETRY', event_type: 'CHECKOUT.ORDER.APPROVED', resource: { id: out.orderId } }),
      );
      await expect(service.handlePayPalWebhook(body, headers)).rejects.toMatchObject({ code: 'PAYPAL_UNAVAILABLE' });
      expect(store.events.get('WH-RETRY')?.status).toBe('failed');
      await service.handlePayPalWebhook(body, headers);
      expect(payment.status).toBe('completed');
    });

    it('PAYMENT.CAPTURE.REFUNDED marks the payment refunded and notes it on the fulfillment', async () => {
      const out = await service.createDeliverablePayPalOrder(USER, { deliverableId: 'setup-quick', industryCategory: 'retail', ...buyerDe });
      const payment = onlyPayment();
      fakePayPal.captureOrder.mockResolvedValueOnce(capturedOrder(payment));
      await service.capturePayPalOrder(out.orderId, USER);
      fakePayPal.verifyWebhookSignature.mockResolvedValue(true);

      await service.handlePayPalWebhook(
        Buffer.from(
          JSON.stringify({
            id: 'WH-REFUND',
            event_type: 'PAYMENT.CAPTURE.REFUNDED',
            resource: {
              id: 'REFUND-1',
              status: 'COMPLETED',
              amount: { currency_code: 'EUR', value: payment.amount.toFixed(2) },
              links: [{ rel: 'up', href: 'https://api.sandbox.paypal.com/v2/payments/captures/CAP-1' }],
            },
          }),
        ),
        headers,
      );
      expect(payment.status).toBe('refunded');
      expect(payment.refunded_amount).toBe(payment.amount);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((service as any).db.noteFulfillmentRefund).toHaveBeenCalledWith(payment.id, true, 'PayPal');
    });

    it('acknowledges events for payments this platform does not know', async () => {
      fakePayPal.verifyWebhookSignature.mockResolvedValue(true);
      await service.handlePayPalWebhook(
        Buffer.from(
          JSON.stringify({
            id: 'WH-FOREIGN',
            event_type: 'PAYMENT.CAPTURE.COMPLETED',
            resource: { id: 'CAP-OTHER', status: 'COMPLETED', amount: { currency_code: 'EUR', value: '5.00' } },
          }),
        ),
        headers,
      );
      expect(store.events.get('WH-FOREIGN')?.status).toBe('completed');
      expect(billingApi.createInvoice).not.toHaveBeenCalled();
    });

    it('refuses webhooks when PayPal is not configured', async () => {
      paypalCfg.webhookId = '';
      await expect(service.handlePayPalWebhook(Buffer.from('{}'), headers)).rejects.toMatchObject({ statusCode: 503 });
      expect(fakePayPal.verifyWebhookSignature).not.toHaveBeenCalled();
    });
  });

  describe('automatic renewal (PayPal Subscriptions)', () => {
    const headers = { transmissionId: 'tid' };

    function pendingRenewal(recurringSubscriptionId: string): Row {
      const id = '00000000-0000-4000-8000-0000000000aa';
      const row: Row = {
        id,
        user_id: USER,
        status: 'pending',
        amount: 29,
        currency: 'EUR',
        provider: 'paypal',
        provider_payment_id: 'SALE-1',
        provider_charge_id: 'SALE-1',
        description: 'PayPal subscription — Growth plan (monthly)',
        metadata: {
          purchaseType: 'platform_plan',
          planSlug: 'pro',
          billingCycle: 'monthly',
          currency: 'EUR',
          recurringSubscriptionId,
          paypalCaptureId: 'SALE-1',
          paypalPaidAt: '2027-03-05T10:00:00Z',
        },
      };
      store.payments.set(id, row);
      return row;
    }

    it('lists automatic renewal on the PayPal method with the plans that support it', () => {
      const paypal = service.getPaymentMethods().methods.find((m: { id: string }) => m.id === 'paypal');
      expect(paypal.subscriptions).toBe(true);
      expect(paypal.recurringPlans.map((p: { key: string }) => p.key)).toEqual(expect.arrayContaining(['care-plan', 'saas-plan']));
      const saved = config.paypal.subscriptionsEnabled;
      (config.paypal as { subscriptionsEnabled: boolean }).subscriptionsEnabled = false;
      const off = service.getPaymentMethods().methods.find((m: { id: string }) => m.id === 'paypal');
      expect(off).toMatchObject({ available: true, subscriptions: false });
      expect(off.recurringPlans).toBeUndefined();
      (config.paypal as { subscriptionsEnabled: boolean }).subscriptionsEnabled = saved;
    });

    it('subscription webhooks go through the same signature check and event claim, then to the subscription service', async () => {
      const handle = jest.spyOn(PayPalSubscriptionsService.prototype, 'handleWebhook').mockResolvedValue(true);
      fakePayPal.verifyWebhookSignature.mockResolvedValue(true);
      const body = Buffer.from(JSON.stringify({ id: 'WH-SUB', event_type: 'BILLING.SUBSCRIPTION.ACTIVATED', resource: { id: 'I-1' } }));
      await service.handlePayPalWebhook(body, headers);
      await service.handlePayPalWebhook(body, headers);
      expect(handle).toHaveBeenCalledTimes(1);
      expect(handle).toHaveBeenCalledWith('BILLING.SUBSCRIPTION.ACTIVATED', { id: 'I-1' });
      expect(store.events.get('WH-SUB')?.status).toBe('completed');

      fakePayPal.verifyWebhookSignature.mockResolvedValueOnce(false);
      await expect(
        service.handlePayPalWebhook(Buffer.from('{"id":"WH-SUB2","event_type":"PAYMENT.SALE.COMPLETED","resource":{}}'), headers),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(handle).toHaveBeenCalledTimes(1);
      handle.mockRestore();
    });

    it('a SaaS renewal extends the subscription row of the first period and does not repeat the setup delivery', async () => {
      recurringRepoApi.getLocalSubscriptionId.mockResolvedValue({ rows: [{ local_subscription_id: 'sub-first' }] });
      const payment = pendingRenewal('rs-1');
      await service.confirmPendingPayment(payment.id, 'paypal-subscription', 'paypal');
      expect(payment.status).toBe('completed');
      expect(recurringRepoApi.extendLocalSubscription).toHaveBeenCalledWith(expect.anything(), 'sub-first', expect.any(Date), expect.any(Date));
      expect(recurringRepoApi.linkLocalSubscription).not.toHaveBeenCalled();
      expect(fulfillmentApi.dispatchAfterPaymentConfirm).not.toHaveBeenCalled();
      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          subscriptionId: 'sub-first',
          paidAt: new Date('2027-03-05T10:00:00Z'),
          billingDetails: expect.objectContaining({ paymentMethod: 'PayPal', paymentTransactionId: 'SALE-1' }),
        }),
        expect.anything(),
      );
    });

    it('the first SaaS period creates the subscription row, links it and delivers the plan setup', async () => {
      recurringRepoApi.getLocalSubscriptionId.mockResolvedValue({ rows: [{ local_subscription_id: null }] });
      const payment = pendingRenewal('rs-2');
      await service.confirmPendingPayment(payment.id, 'paypal-subscription', 'paypal');
      expect(recurringRepoApi.linkLocalSubscription).toHaveBeenCalledWith(expect.anything(), 'rs-2', 'sub-1');
      expect(recurringRepoApi.extendLocalSubscription).not.toHaveBeenCalled();
      expect(fulfillmentApi.dispatchAfterPaymentConfirm).toHaveBeenCalledWith(expect.objectContaining({ purchaseType: 'platform_plan', planSlug: 'pro' }));
    });
  });
});
