import * as db from '../../database/connection';
import axios from 'axios';
import { config } from '../../config';
import { PaymentError, NotFoundError } from '../../utils/errors';
import { B2B_TERMS_SHA256, B2B_TERMS_VERSION } from '../../modules/payments/lib/b2b-buyer';
import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';

jest.mock('../../database/connection');

jest.mock('axios');

jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

// eslint-disable-next-line no-var
var testStripeApi: {
  customers: { create: jest.Mock };
  coupons: { retrieve: jest.Mock };
  checkout: { sessions: { create: jest.Mock; retrieve: jest.Mock } };
  webhooks: { constructEvent: jest.Mock };
  subscriptions: { retrieve: jest.Mock; update: jest.Mock };
  billingPortal: { sessions: { create: jest.Mock } };
};

jest.mock('stripe', () => {
  testStripeApi = {
    customers: { create: jest.fn().mockResolvedValue({ id: 'cus_new' }) },
    coupons: {
      retrieve: jest.fn().mockResolvedValue({
        id: 'omni_founding_15_12m',
        max_redemptions: 50,
        times_redeemed: 0,
        valid: true,
      }),
    },
    checkout: {
      sessions: {
        create: jest.fn().mockResolvedValue({ id: 'cs_1', url: 'https://checkout.test' }),
        retrieve: jest.fn().mockResolvedValue({
          id: 'cs_test_1',
          status: 'complete',
          payment_status: 'paid',
          livemode: false,
          metadata: { userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', planSlug: 'pro' },
        }),
      },
    },
    webhooks: { constructEvent: jest.fn() },
    subscriptions: {
      retrieve: jest.fn().mockResolvedValue({
        id: 'sub_ret',
        current_period_start: 1700000000,
        current_period_end: 1702600000,
      }),
      update: jest.fn().mockResolvedValue({}),
    },
    billingPortal: {
      sessions: { create: jest.fn().mockResolvedValue({ url: 'https://portal.test' }) },
    },
  };
  return {
    __esModule: true,
    default: jest.fn().mockImplementation(() => testStripeApi),
  };
});

// eslint-disable-next-line no-var
var billingApi: { getPlanBySlug: jest.Mock; getPlanById: jest.Mock; createInvoice: jest.Mock };

jest.mock('../../modules/billing/service/billing.service', () => {
  billingApi = {
    getPlanBySlug: jest.fn(),
    getPlanById: jest.fn(),
    createInvoice: jest.fn().mockResolvedValue(undefined),
  };
  return {
    BillingService: jest.fn().mockImplementation(() => billingApi),
  };
});

const paymentNotifyApi = {
  sendManualCheckoutInstructions: jest.fn().mockResolvedValue(undefined),
  notifyAdminPaymentPending: jest.fn().mockResolvedValue(undefined),
  sendInvoiceConfirmationToClient: jest.fn().mockResolvedValue(undefined),
  createInAppPaymentNotification: jest.fn().mockResolvedValue(undefined),
  sendPaymentRejectedToClient: jest.fn().mockResolvedValue(undefined),
  buildPurchaseConfirmedMessage: jest.fn().mockReturnValue('Purchased: Pro (Monthly subscription).'),
};

jest.mock('../../modules/payments/service/payment-notifications.service', () => ({
  PaymentNotificationsService: jest.fn().mockImplementation(() => paymentNotifyApi),
}));

jest.mock('../../modules/billing/service/revenue-allocation.service', () => ({
  RevenueAllocationService: jest.fn().mockImplementation(() => ({
    allocateConfirmedPayment: jest.fn().mockResolvedValue({
      paymentId: 'pay',
      grossEur: 29,
      currency: 'EUR',
      paymentFeeEur: 0,
      taxReserveEur: 0,
      resourceReserveEur: 0,
      systemReinvestEur: 0,
      ownerNetEur: 29,
      lines: [],
      quoteSnapshot: null,
      alreadyApplied: false,
    }),
  })),
}));

jest.mock('../../modules/billing/service/deliverable-fulfillment.service', () => ({
  DeliverableFulfillmentService: jest.fn().mockImplementation(() => ({
    dispatchAfterPaymentConfirm: jest.fn(),
  })),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PaymentsService } = require('../../modules/payments/service/payments.service');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const mockLogger = require('../../utils/logger').default as {
  info: jest.Mock;
  debug: jest.Mock;
  warn: jest.Mock;
  error: jest.Mock;
};

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;
const mockTransaction = db.transaction as jest.MockedFunction<typeof db.transaction>;
const mockAxios = axios as jest.Mocked<typeof axios>;

const planFull = {
  id: 'plan-1',
  name: 'Pro',
  slug: 'pro',
  stripe_price_id_monthly: 'price_m',
  stripe_price_id_yearly: 'price_y',
  price_monthly: 29,
  price_yearly: 290,
};

describe('PaymentsService', () => {
  let service: InstanceType<typeof PaymentsService>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockLogger.info.mockClear();
    mockLogger.debug.mockClear();
    (config as { stripe: { secretKey: string; foundingCouponId?: string } }).stripe.secretKey = 'sk_test_unit';
    (config as { stripe: { foundingCouponId?: string } }).stripe.foundingCouponId = '';
    process.env.FOUNDING_CLIENT_PROMO = 'false';
    process.env.NEXT_PUBLIC_FOUNDING_CLIENT_PROMO = 'false';
    (config as { payments: { mode: string } }).payments.mode = 'sandbox';
    testStripeApi.customers.create.mockResolvedValue({ id: 'cus_new' });
    testStripeApi.coupons.retrieve.mockResolvedValue({
      id: 'omni_founding_15_12m',
      max_redemptions: 50,
      times_redeemed: 0,
      valid: true,
    });
    testStripeApi.checkout.sessions.create.mockResolvedValue({ id: 'cs_1', url: 'https://checkout.test' });
    testStripeApi.checkout.sessions.retrieve.mockResolvedValue({
      id: 'cs_test_1',
      status: 'complete',
      payment_status: 'paid',
      livemode: false,
      metadata: { userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', planSlug: 'pro' },
    });
    testStripeApi.subscriptions.retrieve.mockResolvedValue({
      id: 'sub_ret',
      current_period_start: 1700000000,
      current_period_end: 1702600000,
    });
    testStripeApi.subscriptions.update.mockResolvedValue({});
    testStripeApi.billingPortal.sessions.create.mockResolvedValue({ url: 'https://portal.test' });
    billingApi.getPlanBySlug.mockResolvedValue(planFull as never);
    billingApi.getPlanById.mockResolvedValue(planFull as never);
    billingApi.createInvoice.mockResolvedValue({
      invoice_number: 'INV-202605-0001',
      amount: 29,
      total_amount: 29,
      currency: 'EUR',
    });
    mockTransaction.mockImplementation(async (fn) =>
      fn({ query: jest.fn().mockResolvedValue({ rows: [], rowCount: 1 }) } as never)
    );
    service = new PaymentsService();
    // Provider/pricing tests pass no buyer; the B2B rules have their own describe below.
    jest
      .spyOn(service, 'resolveB2bBuyer')
      .mockImplementation(async (_userId: unknown, buyer: unknown) => ({ ...((buyer as object) ?? {}) }));
  });

  describe('B2B buyer (business-only checkout)', () => {
    const uid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const businessBuyer = {
      buyerCompany: 'Acme GmbH',
      buyerCountry: 'de',
      buyerVatId: 'DE 123 456 789',
      acceptB2bTerms: true,
    };

    beforeEach(() => {
      (service.resolveB2bBuyer as jest.Mock).mockRestore();
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.accountName = 'Omni Group';
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.iban = 'RS35100000000000000000';
    });

    it('accepts a complete business buyer from the checkout body and records the acceptance', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ id: 'acc-1' }], rowCount: 1 } as never);
      const out = await service.resolveB2bBuyer(uid, {
        ...businessBuyer,
        client: { ip: '203.0.113.5', userAgent: 'Mozilla/5.0 (X11)' },
      });
      expect(out).toEqual({
        buyerCompany: 'Acme GmbH',
        buyerCountry: 'DE',
        buyerVatId: 'DE 123 456 789',
        buyerBillingAddress: undefined,
        acceptB2bTerms: true,
        b2bTermsAcceptanceId: 'acc-1',
      });
      expect(mockQuery).toHaveBeenCalledTimes(1);
      expect(String(mockQuery.mock.calls[0][0])).toContain('INSERT INTO b2b_terms_acceptances');
      expect(mockQuery.mock.calls[0][1]).toEqual([
        uid,
        B2B_TERMS_VERSION,
        B2B_TERMS_SHA256,
        '203.0.113.5',
        'Mozilla/5.0 (X11)',
        'checkout',
        'Acme GmbH',
        'DE',
      ]);
    });

    it('does not accept a stored acceptance of an earlier terms version', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            company: 'Profile Ltd',
            buyer_country: 'US',
            buyer_vat_id: null,
            b2b_terms_accepted_at: new Date('2026-06-01T00:00:00Z'),
            b2b_terms_version: '2026-06-01',
          },
        ],
        rowCount: 1,
      } as never);
      await expect(service.resolveB2bBuyer(uid, {})).rejects.toMatchObject({ code: 'B2B_TERMS_REQUIRED' });
    });

    it('falls back to the stored account profile (Omi guided checkout sends no buyer fields)', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            company: 'Profile Ltd',
            buyer_country: 'US',
            buyer_vat_id: null,
            b2b_terms_accepted_at: new Date('2027-01-10T00:00:00Z'),
            b2b_terms_version: B2B_TERMS_VERSION,
          },
        ],
        rowCount: 1,
      } as never);
      const out = await service.resolveB2bBuyer(uid, {});
      expect(out).toMatchObject({ buyerCompany: 'Profile Ltd', buyerCountry: 'US', buyerVatId: undefined });
      expect(String(mockQuery.mock.calls[0][0])).toContain('buyer_country');
    });

    it('does not reuse the stored VAT id when the buyer switches country', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            company: 'Acme',
            buyer_country: 'DE',
            buyer_vat_id: 'DE123456789',
            b2b_terms_accepted_at: new Date(),
            b2b_terms_version: B2B_TERMS_VERSION,
          },
        ],
        rowCount: 1,
      } as never);
      await expect(service.resolveB2bBuyer(uid, { buyerCountry: 'FR' })).rejects.toMatchObject({
        statusCode: 400,
        code: 'B2B_VAT_ID_REQUIRED',
      });
    });

    it.each([
      [{ ...businessBuyer, buyerCompany: undefined }, 'B2B_COMPANY_REQUIRED'],
      [{ ...businessBuyer, buyerCountry: undefined }, 'B2B_COUNTRY_REQUIRED'],
      [{ ...businessBuyer, buyerCountry: 'ZZ' }, 'B2B_COUNTRY_INVALID'],
      [{ ...businessBuyer, buyerVatId: undefined }, 'B2B_VAT_ID_REQUIRED'],
      [{ ...businessBuyer, buyerVatId: 'DE12' }, 'B2B_VAT_ID_INVALID'],
      [{ ...businessBuyer, acceptB2bTerms: undefined }, 'B2B_TERMS_REQUIRED'],
    ])('rejects an incomplete buyer with no stored profile (%#)', async (buyer, code) => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(service.resolveB2bBuyer(uid, buyer)).rejects.toMatchObject({ statusCode: 400, code });
    });

    it('allows a buyer from a country without VAT ids to skip the tax id', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ id: 'acc-2' }], rowCount: 1 } as never);
      await expect(
        service.resolveB2bBuyer(uid, { buyerCompany: 'Acme Inc', buyerCountry: 'US', acceptB2bTerms: true }),
      ).resolves.toMatchObject({ buyerCountry: 'US', buyerVatId: undefined });
    });

    it('createManualCheckout refuses a non-business buyer before any payment row is written', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(service.createManualCheckout(uid, 'pro', 'monthly', undefined, {})).rejects.toMatchObject({
        code: 'B2B_COMPANY_REQUIRED',
      });
      expect(mockQuery).toHaveBeenCalledTimes(1);
      expect(String(mockQuery.mock.calls[0][0])).not.toContain('INSERT');
    });

    it('createManualCheckout stores buyerCountry and the terms version on the order and the account', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: 'pay-b2b' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ email: 'buyer@acme.de', name: 'Buyer' }], rowCount: 1 } as never)
        .mockResolvedValue({ rows: [], rowCount: 1 } as never);
      await service.createManualCheckout(uid, 'pro', 'monthly', undefined, businessBuyer, 'EUR');

      const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO payments'));
      expect(insertCall).toBeDefined();
      const meta = JSON.parse(String((insertCall![1] as unknown[]).find((v) => String(v).includes('buyerCountry'))));
      expect(meta).toMatchObject({
        buyerCompany: 'Acme GmbH',
        buyerCountry: 'DE',
        buyerVatId: 'DE 123 456 789',
        b2bTermsVersion: expect.any(String),
      });
      await new Promise((resolve) => setImmediate(resolve));
      const saveCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('UPDATE users'));
      expect(saveCall?.[1]).toEqual([uid, 'Acme GmbH', 'DE', 'DE 123 456 789', expect.any(String), null]);
    });
  });

  describe('sanctioned buyers (BLOCKED_BUYER_COUNTRIES / BLOCKED_BUYER_REGIONS)', () => {
    const uid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const auditCall = () =>
      mockQuery.mock.calls.find((c) => String(c[0]).includes("'buyer_country_blocked'")) as
        | [string, unknown[]]
        | undefined;

    beforeEach(() => {
      (service.resolveB2bBuyer as jest.Mock).mockRestore();
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.accountName = 'Omni Group';
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.iban = 'RS35100000000000000000';
    });

    it.each([
      [{ buyerCompany: 'Tehran Trading', buyerCountry: 'IR', acceptB2bTerms: true }, 'IR', null],
      [{ buyerCompany: 'Pyongyang Co', buyerCountry: 'kp', acceptB2bTerms: true }, 'KP', null],
      [{ buyerCompany: 'Crimea Ltd', buyerCountry: 'UA', buyerRegion: 'UA-43', acceptB2bTerms: true }, 'UA', 'UA-43'],
      [{ buyerCompany: 'Kherson Ltd', buyerCountry: 'UA', buyerRegion: 'ua-65', acceptB2bTerms: true }, 'UA', 'UA-65'],
    ])('refuses a sanctioned buyer at checkout with 403 and an audit event (%#)', async (buyer, country, region) => {
      await expect(service.resolveB2bBuyer(uid, buyer, 'stripe_plan')).rejects.toMatchObject({
        statusCode: 403,
        code: 'BUYER_COUNTRY_BLOCKED',
      });
      const audit = auditCall();
      expect(audit).toBeDefined();
      expect(audit![1].slice(0, 3)).toEqual([uid, 'user', uid]);
      expect(JSON.parse(String(audit![1][3]))).toMatchObject({ source: 'checkout', country, region, checkout: 'stripe_plan' });
    });

    it('refuses a stored sanctioned profile when the checkout sends no buyer fields (Omi)', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            company: 'Havana SA',
            buyer_country: 'CU',
            buyer_region: null,
            buyer_vat_id: null,
            b2b_terms_accepted_at: new Date(),
            b2b_terms_version: B2B_TERMS_VERSION,
          },
        ],
        rowCount: 1,
      } as never);
      await expect(service.resolveB2bBuyer(uid, {})).rejects.toMatchObject({ code: 'BUYER_COUNTRY_BLOCKED' });
      expect(auditCall()).toBeDefined();
    });

    it('reuses the stored Ukrainian region and still refuses an occupied one', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            company: 'Donetsk LLC',
            buyer_country: 'UA',
            buyer_region: 'UA-14',
            buyer_vat_id: null,
            b2b_terms_accepted_at: new Date(),
            b2b_terms_version: B2B_TERMS_VERSION,
          },
        ],
        rowCount: 1,
      } as never);
      await expect(service.resolveB2bBuyer(uid, {})).rejects.toMatchObject({
        statusCode: 403,
        details: { scope: 'region', country: 'UA', region: 'UA-14' },
      });
    });

    it('requires a region for Ukrainian buyers', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(
        service.resolveB2bBuyer(uid, { buyerCompany: 'Kyiv Soft', buyerCountry: 'UA', acceptB2bTerms: true }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'B2B_REGION_REQUIRED' });
      expect(auditCall()).toBeUndefined();
    });

    it('accepts a Ukrainian buyer outside the sanctioned regions and keeps the region on order and account', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: 'pay-ua' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ email: 'buyer@kyiv.ua', name: 'Buyer' }], rowCount: 1 } as never)
        .mockResolvedValue({ rows: [], rowCount: 1 } as never);
      await service.createManualCheckout(
        uid,
        'pro',
        'monthly',
        undefined,
        { buyerCompany: 'Kyiv Soft', buyerCountry: 'UA', buyerRegion: 'ua-30', acceptB2bTerms: true },
        'EUR',
      );
      const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO payments'));
      const meta = JSON.parse(String((insertCall![1] as unknown[]).find((v) => String(v).includes('buyerCountry'))));
      expect(meta).toMatchObject({ buyerCountry: 'UA', buyerRegion: 'UA-30' });
      await new Promise((resolve) => setImmediate(resolve));
      const saveCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('UPDATE users'));
      expect(saveCall?.[1]).toEqual([uid, 'Kyiv Soft', 'UA', null, expect.any(String), 'UA-30']);
      expect(auditCall()).toBeUndefined();
    });

    it('createManualCheckout writes no payment row for a sanctioned buyer', async () => {
      await expect(
        service.createManualCheckout(uid, 'pro', 'monthly', undefined, {
          buyerCompany: 'Damascus Co',
          buyerCountry: 'SY',
          acceptB2bTerms: true,
        }),
      ).rejects.toMatchObject({ code: 'BUYER_COUNTRY_BLOCKED' });
      expect(mockQuery.mock.calls.some((c) => String(c[0]).includes('INSERT INTO payments'))).toBe(false);
      expect(JSON.parse(String(auditCall()![1][3]))).toMatchObject({ checkout: 'manual_plan', country: 'SY' });
    });
  });

  describe('createStripeCheckoutSession', () => {
    it('uses existing stripe_customer_id and monthly price', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'a@b.com', name: 'A', stripe_customer_id: 'cus_old' }],
        rowCount: 1,
      } as never);

      const out = await service.createStripeCheckoutSession('u1', 'pro', 'monthly');

      expect(out.sessionId).toBe('cs_1');
      expect(testStripeApi.customers.create).not.toHaveBeenCalled();
      expect(testStripeApi.checkout.sessions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          customer: 'cus_old',
          line_items: [
            expect.objectContaining({
              price_data: expect.objectContaining({ currency: 'eur', unit_amount: 14900 }),
            }),
          ],
        })
      );
    });

    it('creates customer when missing and uses yearly price', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'b@b.com', name: 'B' }],
        rowCount: 1,
      } as never);

      await service.createStripeCheckoutSession('u2', 'pro', 'yearly');

      expect(testStripeApi.customers.create).toHaveBeenCalled();
      expect(testStripeApi.checkout.sessions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          line_items: [
            expect.objectContaining({
              price_data: expect.objectContaining({ currency: 'eur', unit_amount: 149000 }),
            }),
          ],
        })
      );
    });

    it('sets trial for starter plan', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'c@c.com', name: 'C', stripe_customer_id: 'cus_s' }],
        rowCount: 1,
      } as never);
      billingApi.getPlanBySlug.mockResolvedValueOnce({ ...planFull, slug: 'starter' } as never);

      await service.createStripeCheckoutSession('u3', 'starter', 'monthly');

      expect(testStripeApi.checkout.sessions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          subscription_data: expect.objectContaining({ trial_period_days: 14 }),
        })
      );
    });

    it('omits trial_period_days for Growth and Scale', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'a@b.com', name: 'A', stripe_customer_id: 'cus_old' }],
        rowCount: 1,
      } as never);

      await service.createStripeCheckoutSession('u1', 'pro', 'monthly');

      const payload = testStripeApi.checkout.sessions.create.mock.calls[0][0] as {
        subscription_data?: { trial_period_days?: number };
      };
      expect(payload.subscription_data?.trial_period_days).toBeUndefined();
    });

    it('attaches the founding coupon to list prices instead of baking in a discount', async () => {
      process.env.FOUNDING_CLIENT_PROMO = 'true';
      (config as { stripe: { foundingCouponId?: string } }).stripe.foundingCouponId = 'omni_founding_15_12m';
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'a@b.com', name: 'A', stripe_customer_id: 'cus_old' }],
        rowCount: 1,
      } as never);

      await service.createStripeCheckoutSession('u1', 'pro', 'monthly');

      expect(testStripeApi.coupons.retrieve).toHaveBeenCalledWith('omni_founding_15_12m');
      expect(testStripeApi.checkout.sessions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          line_items: [
            expect.objectContaining({
              price_data: expect.objectContaining({ currency: 'eur', unit_amount: 14900 }),
            }),
          ],
          discounts: [{ coupon: 'omni_founding_15_12m' }],
          metadata: expect.objectContaining({ foundingPromo: '1' }),
        }),
      );
    });

    it('charges list price without a coupon when founding slots are full', async () => {
      process.env.FOUNDING_CLIENT_PROMO = 'true';
      (config as { stripe: { foundingCouponId?: string } }).stripe.foundingCouponId = 'omni_founding_15_12m';
      testStripeApi.coupons.retrieve.mockResolvedValueOnce({
        id: 'omni_founding_15_12m',
        max_redemptions: 50,
        times_redeemed: 50,
        valid: true,
      });
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'a@b.com', name: 'A', stripe_customer_id: 'cus_old' }],
        rowCount: 1,
      } as never);

      await service.createStripeCheckoutSession('u1', 'pro', 'monthly');

      const payload = testStripeApi.checkout.sessions.create.mock.calls[0][0] as {
        discounts?: unknown;
        metadata?: { foundingPromo?: string };
      };
      expect(payload.discounts).toBeUndefined();
      expect(payload.metadata?.foundingPromo).toBeUndefined();
    });

    it('charges the yearly card price even when a Stripe price id exists', async () => {
      const priceIds = config.stripe.priceIds as {
        pro?: string;
        proYearly?: string;
      };
      const prevPro = priceIds.pro;
      const prevYearly = priceIds.proYearly;
      priceIds.pro = 'price_env_m';
      priceIds.proYearly = 'price_env_y';
      billingApi.getPlanBySlug.mockResolvedValueOnce({
        ...planFull,
        stripe_price_id_monthly: null,
        stripe_price_id_yearly: null,
      } as never);
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'a@b.com', name: 'A', stripe_customer_id: 'cus_old' }],
        rowCount: 1,
      } as never);

      try {
        await service.createStripeCheckoutSession('u1', 'pro', 'yearly');
        expect(testStripeApi.checkout.sessions.create).toHaveBeenCalledWith(
          expect.objectContaining({
            line_items: [
              expect.objectContaining({
                price_data: expect.objectContaining({ currency: 'eur', unit_amount: 149000 }),
              }),
            ],
          }),
        );
      } finally {
        priceIds.pro = prevPro;
        priceIds.proYearly = prevYearly;
      }
    });

    it('uses dynamic price_data when Stripe price missing', async () => {
      (config.stripe.priceIds as { pro?: string }).pro = 'price_pro';
      billingApi.getPlanBySlug.mockResolvedValueOnce({
        ...planFull,
        stripe_price_id_monthly: null,
        stripe_price_id_yearly: null,
      } as never);
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'a@b.com', name: 'A', stripe_customer_id: 'cus_old' }],
        rowCount: 1,
      } as never);

      await service.createStripeCheckoutSession('u1', 'pro', 'monthly');

      expect(testStripeApi.checkout.sessions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          line_items: [
            expect.objectContaining({
              price_data: expect.objectContaining({
                currency: 'eur',
                unit_amount: 14900,
              }),
            }),
          ],
        }),
      );
    });

    it('charges the card price for a healthcare buyer, with no industry adjustment', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'a@b.com', name: 'A', stripe_customer_id: 'cus_old' }],
        rowCount: 1,
      } as never);

      await service.createStripeCheckoutSession('u1', 'pro', 'monthly', 'healthcare');

      expect(testStripeApi.checkout.sessions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          line_items: [
            expect.objectContaining({
              price_data: expect.objectContaining({ currency: 'eur', unit_amount: 14900 }),
            }),
          ],
        }),
      );
    });

    it('charges the USD card price when checkout currency is USD', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ email: 'a@b.com', name: 'A', stripe_customer_id: 'cus_old' }],
        rowCount: 1,
      } as never);

      await service.createStripeCheckoutSession('u1', 'pro', 'monthly', null, null, 'USD');

      expect(testStripeApi.checkout.sessions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          line_items: [
            expect.objectContaining({
              price_data: expect.objectContaining({
                currency: 'usd',
                unit_amount: 16900,
              }),
            }),
          ],
          metadata: expect.objectContaining({ currency: 'USD' }),
        }),
      );
    });
  });

  describe('handleStripeWebhook', () => {
    it('throws on invalid signature', async () => {
      testStripeApi.webhooks.constructEvent.mockImplementation(() => {
        throw new Error('bad sig');
      });
      await expect(service.handleStripeWebhook(Buffer.from('x'), 'sig')).rejects.toBeInstanceOf(PaymentError);
      expect(mockLogger.info).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
    });

    it('ignores a duplicate Stripe event that is already claimed', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        id: 'evt_duplicate',
        type: 'checkout.session.completed',
        data: { object: { metadata: { userId: 'u1', planSlug: 'pro' }, subscription: 'sub_x' } },
      } as never);
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO stripe_webhook_events'),
        ['evt_duplicate', 'checkout.session.completed'],
      );
      expect(testStripeApi.subscriptions.retrieve).not.toHaveBeenCalled();
      expect(mockLogger.info).toHaveBeenCalledWith(
        'Stripe webhook already claimed',
        expect.objectContaining({ eventId: 'evt_duplicate' }),
      );
    });

    it('marks a claimed Stripe event completed after processing', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        id: 'evt_unhandled',
        type: 'test.unhandled',
        data: { object: {} },
      } as never);
      mockQuery
        .mockResolvedValueOnce({ rows: [{ event_id: 'evt_unhandled' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(mockQuery).toHaveBeenLastCalledWith(
        expect.stringContaining("status = 'completed'"),
        ['evt_unhandled'],
      );
    });

    it('marks a claimed Stripe event failed so a later delivery can retry', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        id: 'evt_retryable',
        type: 'checkout.session.completed',
        data: {
          object: {
            metadata: { userId: 'u1', planSlug: 'pro', billingCycle: 'monthly' },
            subscription: 'sub_retry',
            customer: 'cus_retry',
          },
        },
      } as never);
      testStripeApi.subscriptions.retrieve.mockRejectedValueOnce(new Error('stripe temporarily unavailable'));
      mockQuery
        .mockResolvedValueOnce({ rows: [{ event_id: 'evt_retryable' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

      await expect(service.handleStripeWebhook(Buffer.from('{}'), 'sig')).rejects.toThrow(
        'stripe temporarily unavailable',
      );

      expect(mockQuery).toHaveBeenLastCalledWith(
        expect.stringContaining("status = 'failed'"),
        ['evt_retryable', 'stripe temporarily unavailable'],
      );
    });

    it('handles checkout.session.completed', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'checkout.session.completed',
        data: {
          object: {
            metadata: { userId: 'u1', planSlug: 'pro', billingCycle: 'yearly' },
            subscription: 'sub_x',
            customer: 'cus_x',
          },
        },
      } as never);

      const clientQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(mockTransaction).toHaveBeenCalled();
      expect(clientQuery).toHaveBeenCalled();
      expect(mockLogger.info).toHaveBeenCalledWith(
        'Stripe webhook received',
        expect.objectContaining({ type: 'checkout.session.completed' })
      );
      const infoPayloads = mockLogger.info.mock.calls.map((c) => JSON.stringify(c));
      expect(infoPayloads.some((s) => s.includes('sk_live') || s.includes('424242424242'))).toBe(false);
    });

    it('checkout.session.completed retrieves subscription when session.subscription is expanded object (N3-E1)', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'checkout.session.completed',
        data: {
          object: {
            metadata: { userId: 'u1', planSlug: 'pro', billingCycle: 'monthly' },
            subscription: { id: 'sub_obj' } as { id: string },
            customer: 'cus_x',
          },
        },
      } as never);

      const clientQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(testStripeApi.subscriptions.retrieve).toHaveBeenCalledWith('sub_obj');
      expect(mockTransaction).toHaveBeenCalled();
    });

    it('checkout completed defaults billingCycle when omitted in metadata', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'checkout.session.completed',
        data: {
          object: {
            metadata: { userId: 'u1', planSlug: 'pro' },
            subscription: 'sub_x',
            customer: 'cus_x',
          },
        },
      } as never);

      const clientQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      const insertArgs = clientQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO subscriptions'))?.[1];
      expect(insertArgs?.[2]).toBe('monthly');
    });

    it('skips checkout when metadata incomplete', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'checkout.session.completed',
        data: { object: { metadata: { userId: 'u1' }, subscription: 'sub_x', customer: 'cus_x' } },
      } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');
      expect(mockTransaction).not.toHaveBeenCalled();
    });

    it('checkout.session.completed skips when subscription reference missing (N3-E1)', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'checkout.session.completed',
        data: {
          object: {
            metadata: { userId: 'u1', planSlug: 'pro' },
            subscription: null,
            customer: 'cus_x',
          },
        },
      } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(testStripeApi.subscriptions.retrieve).not.toHaveBeenCalled();
      expect(mockTransaction).not.toHaveBeenCalled();
    });

    it('checkout completed treats missing metadata as empty object', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'checkout.session.completed',
        data: {
          object: { subscription: 'sub_x', customer: 'cus_x' } as { metadata?: Record<string, string> },
        },
      } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');
      expect(mockTransaction).not.toHaveBeenCalled();
    });

    it('handles customer.subscription.updated', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'customer.subscription.updated',
        data: {
          object: {
            id: 'sub_1',
            status: 'active',
            current_period_start: 10,
            current_period_end: 20,
            cancel_at_period_end: true,
          },
        },
      } as never);
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE subscriptions'),
        expect.arrayContaining(['sub_1', 'active'])
      );
    });

    it('handles customer.subscription.deleted with starter downgrade', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'customer.subscription.deleted',
        data: { object: { id: 'sub_del' } },
      } as never);

      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [{ user_id: 'u9' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'starter-plan' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE users SET plan_id'),
        ['u9', 'starter-plan']
      );
    });

    it('subscription.deleted skips user plan update when starter plan row missing', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'customer.subscription.deleted',
        data: { object: { id: 'sub_no_starter' } },
      } as never);

      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [{ user_id: 'u8' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      const userPlanUpdates = mockQuery.mock.calls.filter((c) =>
        String(c[0]).includes('UPDATE users SET plan_id')
      );
      expect(userPlanUpdates).toHaveLength(0);
    });

    it('handles subscription.deleted when no user row', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'customer.subscription.deleted',
        data: { object: { id: 'sub_del2' } },
      } as never);

      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');
      expect(mockQuery).toHaveBeenCalled();
    });

    it('handles invoice.payment_succeeded', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'invoice.payment_succeeded',
        data: {
          object: {
            id: 'in_1',
            subscription: 'sub_inv',
            amount_paid: 2500,
            currency: 'usd',
            lines: {
              data: [
                { description: 'A', amount: 1000, quantity: 2 },
                { description: null, amount: 500, quantity: null },
              ],
            },
          },
        },
      } as never);

      mockQuery
        .mockResolvedValueOnce({
          rows: [{ user_id: 'u1', plan_id: 'p1', id: 's1' }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'pay_new' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ n: '1' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ email: 'a@b.c', name: 'Ada' }], rowCount: 1 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'u1',
          paymentId: 'pay_new',
          lineItems: expect.arrayContaining([
            expect.objectContaining({ description: 'A', quantity: 2 }),
            expect.objectContaining({ description: 'Subscription', quantity: 1 }),
          ]),
        })
      );
    });

    it('handles invoice.payment_succeeded when subscription is expanded object (N3-E1)', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'invoice.payment_succeeded',
        data: {
          object: {
            id: 'in_exp',
            subscription: { id: 'sub_expanded' } as { id: string },
            amount_paid: 1000,
            currency: 'usd',
            lines: { data: [{ description: 'Line', amount: 1000, quantity: 1 }] },
          },
        },
      } as never);

      mockQuery
        .mockResolvedValueOnce({
          rows: [{ user_id: 'u1', plan_id: 'p1', id: 's1' }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'pay_exp' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ n: '1' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ email: 'a@b.c', name: 'Ada' }], rowCount: 1 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('WHERE stripe_subscription_id = $1'),
        ['sub_expanded']
      );
      expect(billingApi.createInvoice).toHaveBeenCalled();
    });

    it('invoice.payment_succeeded skips when subscription id missing (N3-E1)', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'invoice.payment_succeeded',
        data: {
          object: {
            id: 'in_no_sub',
            subscription: null,
            amount_paid: 0,
            currency: 'usd',
            lines: { data: [] },
          },
        },
      } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(mockQuery).not.toHaveBeenCalled();
      expect(billingApi.createInvoice).not.toHaveBeenCalled();
    });

    it('invoice.payment_succeeds early exit when no subscription row', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'invoice.payment_succeeded',
        data: {
          object: {
            id: 'in_2',
            subscription: 'sub_none',
            amount_paid: 0,
            currency: 'usd',
            lines: { data: [] },
          },
        },
      } as never);

      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');
      expect(billingApi.createInvoice).not.toHaveBeenCalled();
    });

    it('handles invoice.payment_failed', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'invoice.payment_failed',
        data: {
          object: {
            id: 'in_fail',
            subscription: 'sub_pd',
            amount_due: 1500,
            currency: 'eur',
          },
        },
      } as never);
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining("status = 'past_due'"),
        expect.arrayContaining(['sub_pd'])
      );
    });

    it('skips invoice.payment_failed when subscription id missing (N3-E1)', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'invoice.payment_failed',
        data: {
          object: {
            id: 'in_no_sub',
            subscription: null,
            amount_due: 100,
            currency: 'usd',
          },
        },
      } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      const pastDue = mockQuery.mock.calls.filter((c) => String(c[0]).includes("status = 'past_due'"));
      expect(pastDue).toHaveLength(0);
    });

    it('marks a matching Stripe payment refunded', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'charge.refunded',
        data: {
          object: {
            id: 'ch_1',
            payment_intent: 'pi_1',
            amount: 54900,
            amount_refunded: 54900,
            refunded: true,
          },
        },
      } as never);
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: 'pay-1', status: 'completed', amount: 549 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining("status = $2"),
        expect.arrayContaining(['pay-1', 'refunded', 549]),
      );
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('deliverable_fulfillment_jobs'),
        expect.arrayContaining(['pay-1', 'Stripe refund recorded']),
      );
    });

    it('logs unhandled event types', async () => {
      testStripeApi.webhooks.constructEvent.mockReturnValue({
        type: 'customer.created',
        data: { object: {} },
      } as never);

      await service.handleStripeWebhook(Buffer.from('{}'), 'sig');
      expect(mockQuery).not.toHaveBeenCalled();
    });
  });

  describe('cancelSubscription', () => {
    it('throws when no active subscription', async () => {
      mockQuery.mockResolvedValue({ rows: [{}], rowCount: 1 } as never);
      await expect(service.cancelSubscription('u1')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('updates Stripe and DB', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ stripe_subscription_id: 'sub_c' }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      await service.cancelSubscription('u1');

      expect(testStripeApi.subscriptions.update).toHaveBeenCalledWith('sub_c', { cancel_at_period_end: true });
    });
  });

  describe('createBillingPortalSession', () => {
    it('throws when no customer', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);
      await expect(service.createBillingPortalSession('u1')).rejects.toBeInstanceOf(PaymentError);
    });

    it('returns portal url', async () => {
      mockQuery.mockResolvedValue({
        rows: [{ stripe_customer_id: 'cus_bp' }],
        rowCount: 1,
      } as never);

      const url = await service.createBillingPortalSession('u1');
      expect(url).toBe('https://portal.test');
    });
  });

  describe('PayPal', () => {
    const paypalCfg = config as unknown as { paypal: { clientId: string; clientSecret: string } };
    let prevPaypal: { clientId: string; clientSecret: string };
    beforeEach(() => {
      prevPaypal = { ...paypalCfg.paypal };
      paypalCfg.paypal.clientId = 'pp-client';
      paypalCfg.paypal.clientSecret = 'pp-secret';
    });
    afterEach(() => {
      paypalCfg.paypal.clientId = prevPaypal.clientId;
      paypalCfg.paypal.clientSecret = prevPaypal.clientSecret;
    });

    it('createPayPalOrder fails with a clean PaymentError and no outbound call when PayPal keys are missing', async () => {
      paypalCfg.paypal.clientId = '';
      paypalCfg.paypal.clientSecret = '';
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);

      await expect(service.createPayPalOrder('u1', 'pro', 'monthly')).rejects.toThrow('PayPal is not configured');
      expect(mockAxios.post).not.toHaveBeenCalled();
    });

    it('capturePayPalOrder fails cleanly without PayPal keys', async () => {
      paypalCfg.paypal.clientId = '';
      mockQuery.mockResolvedValueOnce({
        rows: [{ user_id: 'u1', metadata: { planSlug: 'pro', billingCycle: 'monthly' } }],
        rowCount: 1,
      } as never);

      await expect(service.capturePayPalOrder('ORD_1', 'u1')).rejects.toBeInstanceOf(PaymentError);
      expect(mockAxios.post).not.toHaveBeenCalled();
    });

    it('createPayPalOrder stores pending payment', async () => {
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 'tok' } } as never)
        .mockResolvedValueOnce({
          data: {
            id: 'ORD_1',
            links: [{ rel: 'approve', href: 'https://paypal.test/approve' }],
          },
        } as never);
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);

      const out = await service.createPayPalOrder('u1', 'pro', 'monthly');

      expect(out).toEqual({
        orderId: 'ORD_1',
        approveUrl: 'https://paypal.test/approve',
      });
      expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO payments'), expect.any(Array));
    });

    it('createPayPalOrder uses live API host when PAYPAL_MODE is live', async () => {
      const prev = config.paypal.mode;
      (config as { paypal: { mode: string } }).paypal.mode = 'live';
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 'tok' } } as never)
        .mockResolvedValueOnce({
          data: { id: 'L1', links: [{ rel: 'approve', href: 'https://live' }] },
        } as never);
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);

      await service.createPayPalOrder('u1', 'pro', 'monthly');

      expect(mockAxios.post.mock.calls[0][0]).toContain('api-m.paypal.com');
      (config as { paypal: { mode: string } }).paypal.mode = prev;
    });

    it('createPayPalOrder allows missing approve link', async () => {
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 't' } } as never)
        .mockResolvedValueOnce({ data: { id: 'ORD2', links: [{ rel: 'self', href: '#' }] } } as never);
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);

      const out = await service.createPayPalOrder('u1', 'pro', 'yearly');

      expect(out.orderId).toBe('ORD2');
      expect(out.approveUrl).toBeUndefined();
    });

    it('capturePayPalOrder throws NotFound when no pending PayPal order', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      await expect(service.capturePayPalOrder('ORD_MISSING', 'u1')).rejects.toBeInstanceOf(NotFoundError);
      expect(mockAxios.post).not.toHaveBeenCalled();
    });

    it('capturePayPalOrder throws NotFound when order belongs to another user', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ user_id: 'victim' }], rowCount: 1 } as never);

      await expect(service.capturePayPalOrder('ORD_X', 'attacker')).rejects.toBeInstanceOf(NotFoundError);
      expect(mockAxios.post).not.toHaveBeenCalled();
    });

    it('capturePayPalOrder throws on bad custom_id', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ user_id: 'u1' }], rowCount: 1 } as never);
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 't' } } as never)
        .mockResolvedValueOnce({
          data: { purchase_units: [{ custom_id: 'bad', payments: { captures: [{ amount: { value: '10' } }] } }] },
        } as never);

      await expect(service.capturePayPalOrder('ORD_X', 'u1')).rejects.toBeInstanceOf(PaymentError);
    });

    it('capturePayPalOrder throws when purchase unit has no custom_id', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ user_id: 'u1' }], rowCount: 1 } as never);
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 't' } } as never)
        .mockResolvedValueOnce({
          data: {
            purchase_units: [{ payments: { captures: [{ id: 'c' }] } }],
          },
        } as never);

      await expect(service.capturePayPalOrder('ORD_NO_CID', 'u1')).rejects.toBeInstanceOf(PaymentError);
    });

    it('capturePayPalOrder throws when purchase_units missing', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ user_id: 'u1' }], rowCount: 1 } as never);
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 't' } } as never)
        .mockResolvedValueOnce({ data: {} } as never);

      await expect(service.capturePayPalOrder('ORD_NOPU', 'u1')).rejects.toBeInstanceOf(PaymentError);
    });

    it('capturePayPalOrder completes monthly subscription path', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ user_id: 'user-uuid-here' }], rowCount: 1 } as never);
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 't' } } as never)
        .mockResolvedValueOnce({
          data: {
            purchase_units: [
              {
                custom_id: 'user-uuid-here:pro:monthly',
                payments: { captures: [{ id: 'cap_1', amount: { value: '29.00' } }] },
              },
            ],
          },
        } as never);

      const clientQuery = jest
        .fn()
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'sub_pp' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      billingApi.getPlanBySlug.mockResolvedValueOnce(planFull as never);

      await service.capturePayPalOrder('ORD_1', 'user-uuid-here');

      expect(mockTransaction).toHaveBeenCalled();
    });

    it('capturePayPalOrder uses yearly billing cycle in subscription window', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }],
        rowCount: 1,
      } as never);
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 't' } } as never)
        .mockResolvedValueOnce({
          data: {
            purchase_units: [
              {
                custom_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:pro:yearly',
                payments: { captures: [{ id: 'cap_y', amount: { value: '290.00' } }] },
              },
            ],
          },
        } as never);

      const clientQuery = jest
        .fn()
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'sub_y' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      billingApi.getPlanBySlug.mockResolvedValueOnce(planFull as never);

      await service.capturePayPalOrder('ORD_Y', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      expect(mockTransaction).toHaveBeenCalled();
    });

    it('capturePayPalOrder handles missing capture amount value', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }],
        rowCount: 1,
      } as never);
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 't' } } as never)
        .mockResolvedValueOnce({
          data: {
            purchase_units: [
              {
                custom_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:pro:monthly',
                payments: { captures: [{ id: 'cap_z' }] },
              },
            ],
          },
        } as never);

      const clientQuery = jest
        .fn()
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'sub_z' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      billingApi.getPlanBySlug.mockResolvedValueOnce(planFull as never);

      await service.capturePayPalOrder('ORD_Z', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      expect(mockTransaction).toHaveBeenCalled();
    });

    it('capturePayPalOrder uses live PayPal host when mode is live', async () => {
      const prev = config.paypal.mode;
      (config as { paypal: { mode: string } }).paypal.mode = 'live';
      mockQuery.mockResolvedValueOnce({
        rows: [{ user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }],
        rowCount: 1,
      } as never);
      mockAxios.post
        .mockResolvedValueOnce({ data: { access_token: 't' } } as never)
        .mockResolvedValueOnce({
          data: {
            purchase_units: [
              {
                custom_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:pro:monthly',
                payments: { captures: [{ id: 'c' }] },
              },
            ],
          },
        } as never);
      const clientQuery = jest
        .fn()
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 's' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });
      billingApi.getPlanBySlug.mockResolvedValueOnce(planFull as never);

      await service.capturePayPalOrder('ORD_LIVE', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

      expect(mockAxios.post.mock.calls[0][0]).toContain('api-m.paypal.com');
      (config as { paypal: { mode: string } }).paypal.mode = prev;
    });
  });

  describe('Wise', () => {
    beforeEach(() => {
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.accountName =
        'Omni Group';
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.iban =
        'RS35100000000000000000';
    });

    it('createWiseTransfer returns instructions (yearly amount)', async () => {
      mockQuery.mockResolvedValue({
        rows: [{ id: 'wise-pay-1' }],
        rowCount: 1,
      } as never);

      const out = await service.createWiseTransfer('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'pro', 'yearly');

      expect(out.paymentId).toBe('wise-pay-1');
      expect(out.reference).toMatch(/^OMNI-AAAAAAAA-\d+$/);
      expect(out.instructions.reference).toBe(out.reference);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO payments'),
        expect.arrayContaining([1490])
      );
    });

    it('createWiseTransfer uses monthly price when billingCycle is monthly', async () => {
      mockQuery.mockResolvedValue({
        rows: [{ id: 'wise-m' }],
        rowCount: 1,
      } as never);

      await service.createWiseTransfer('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'pro', 'monthly');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO payments'),
        expect.arrayContaining([149])
      );
    });

    it('confirmWisePayment throws when payment missing', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);
      await expect(service.confirmWisePayment('pid', 'admin')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('confirmWisePayment throws when metadata missing planSlug', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ user_id: 'u1', amount: 10, currency: 'USD', status: 'pending', metadata: { billingCycle: 'monthly' } }],
        rowCount: 1,
      } as never);

      await expect(service.confirmWisePayment('pay-bad-meta', 'admin-1')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('confirmWisePayment runs transaction', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              user_id: 'u1',
              amount: 50,
              currency: 'USD',
              status: 'pending',
              metadata: { planSlug: 'pro', billingCycle: 'monthly' },
            },
          ],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'client@test.com', name: 'Client' }],
          rowCount: 1,
        } as never);

      const clientQuery = jest
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'pay' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'sub_w' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      await service.confirmWisePayment('pay-w', 'admin-1');

      expect(billingApi.createInvoice).toHaveBeenCalled();
    });

    it('confirmWisePayment extends period by 12 months when billingCycle is yearly', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              user_id: 'u1',
              amount: 100,
              currency: 'USD',
              status: 'processing',
              metadata: { planSlug: 'pro', billingCycle: 'yearly' },
            },
          ],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'client@test.com', name: 'Client' }],
          rowCount: 1,
        } as never);

      const clientQuery = jest
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'pay' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'sub_wy' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      await service.confirmWisePayment('pay-y', 'admin-1');

      expect(billingApi.createInvoice).toHaveBeenCalled();
    });
  });

  describe('Manual payments (bez firme)', () => {
    beforeEach(() => {
      (config as { payments: { mode: string } }).payments.mode = 'manual';
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.accountName = 'Omni Group';
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.iban = 'RS35100000000000000000';
    });

    it('getPaymentMethods keeps bank transfer available when Stripe is also configured', () => {
      const out = service.getPaymentMethods();
      expect(out.mode).toBe('sandbox');
      expect(out.stripeLivemode).toBe(false);
      expect(out.note).toMatch(/TEST/);
      expect(out.methods.some((m: { id: string; available: boolean }) => m.id === 'stripe' && m.available)).toBe(true);
      expect(out.methods.some((m: { id: string; available: boolean }) => m.id === 'manual' && m.available)).toBe(true);
    });

    it('getDeliverablePriceQuote returns the phase anchor and intro charge used by checkout', async () => {
      const prevPhase = process.env.FACTORY_PHASE;
      process.env.FACTORY_PHASE = 'M6';
      try {
        mockQuery.mockResolvedValueOnce({ rows: [{ n: '3' }], rowCount: 1 } as never);
        const quote = await service.getDeliverablePriceQuote('audit__healthcare');
        expect(quote).toMatchObject({
          deliverableId: 'audit__healthcare',
          currency: 'EUR',
          // 890 × industry factor capped at 1.2; intro −18%.
          listPriceEur: 1068,
          chargeEur: 876,
          introApplied: true,
          discountPct: 18,
        });

        process.env.FACTORY_PHASE = 'M0';
        mockQuery.mockResolvedValueOnce({ rows: [{ n: '50' }], rowCount: 1 } as never);
        const m0 = await service.getDeliverablePriceQuote('audit');
        expect(m0).toMatchObject({ listPriceEur: 449, chargeEur: 449, introApplied: false });
      } finally {
        if (prevPhase === undefined) delete process.env.FACTORY_PHASE;
        else process.env.FACTORY_PHASE = prevPhase;
      }
    });

    it('getDeliverablePriceQuote rejects unknown packages', async () => {
      await expect(service.getDeliverablePriceQuote('not-a-package')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('getPaymentMethods includes manual when Stripe is not configured', () => {
      (config as { stripe: { secretKey: string } }).stripe.secretKey = '';
      const out = service.getPaymentMethods();
      expect(out.mode).toBe('manual');
      expect(out.methods.some((m: { id: string }) => m.id === 'manual')).toBe(true);
    });

    it('getStripeCheckoutSessionStatus returns PROCESSING when Stripe paid but local unpaid', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      const out = await service.getStripeCheckoutSessionStatus(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'cs_test_1',
      );
      expect(out.state).toBe('PROCESSING');
      expect(out.message).toMatch(/confirming/i);
      expect(out.livemode).toBe(false);
    });

    it('getStripeCheckoutSessionStatus returns PAID when local payment confirmed', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'pay-1', user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', status: 'completed' }],
        rowCount: 1,
      } as never);
      const out = await service.getStripeCheckoutSessionStatus(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'cs_test_1',
      );
      expect(out.state).toBe('PAID');
    });

    it('getStripeCheckoutSessionStatus rejects foreign sessions', async () => {
      testStripeApi.checkout.sessions.retrieve.mockResolvedValueOnce({
        id: 'cs_other',
        status: 'complete',
        payment_status: 'paid',
        livemode: false,
        metadata: { userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
      });
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(
        service.getStripeCheckoutSessionStatus('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'cs_other'),
      ).rejects.toMatchObject({ code: 'AUTHORIZATION_ERROR' });
    });

    it('marks manual as unavailable when bank details are missing', () => {
      (config as { stripe: { secretKey: string } }).stripe.secretKey = '';
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.accountName = '';
      (config as { payments: { manual: { accountName: string; iban: string } } }).payments.manual.iban = '';

      const out = service.getPaymentMethods();
      const manual = out.methods.find((m: { id: string }) => m.id === 'manual');
      expect(manual?.available).toBe(false);
      expect(out.manualSetupMissing).toBe(true);
    });

    it('createManualCheckout returns bank instructions', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ id: 'manual-pay-1' }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'client@test.com', name: 'Client' }],
          rowCount: 1,
        } as never);

      const out = await service.createManualCheckout(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'pro',
        'monthly',
        'healthcare',
      );

      expect(out.paymentId).toBe('manual-pay-1');
      expect(out.amount).toBe(149);
      expect(out.reference).toMatch(/^OMNI-AAAAAAAA-\d+$/);
      expect(out.instructions.accountName).toBeTruthy();
      expect(paymentNotifyApi.sendManualCheckoutInstructions).toHaveBeenCalled();
    });

    it('markManualPaymentSent updates status to processing', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', status: 'pending' }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({
          rows: [{
            id: 'manual-pay-1',
            user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            amount: 29,
            currency: 'EUR',
            metadata: { planSlug: 'pro', billingCycle: 'monthly', reference: 'ATINA-REF' },
          }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'client@test.com', name: 'Client' }],
          rowCount: 1,
        } as never);

      await service.markManualPaymentSent('manual-pay-1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining("status = 'processing'"),
        ['manual-pay-1']
      );
      expect(paymentNotifyApi.notifyAdminPaymentPending).toHaveBeenCalledWith(
        expect.objectContaining({ reference: 'ATINA-REF' }),
      );
    });

    it('markManualPaymentSent hides another user payment and never updates it', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ user_id: 'different-user', status: 'pending' }],
        rowCount: 1,
      } as never);

      await expect(
        service.markManualPaymentSent('manual-pay-other', 'requesting-user')
      ).rejects.toThrow('Payment not found');

      expect(mockQuery).toHaveBeenCalledTimes(1);
      expect(paymentNotifyApi.notifyAdminPaymentPending).not.toHaveBeenCalled();
    });

    it('confirmPendingPayment activates subscription for manual provider', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              user_id: 'u1',
              amount: 29,
              currency: 'EUR',
              status: 'processing',
              metadata: { planSlug: 'pro', billingCycle: 'monthly', reference: 'ATINA-1A2B3C4D-1769990400000' },
            },
          ],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'ana@test.com', name: 'Ana Buyer' }],
          rowCount: 1,
        } as never);

      const clientQuery = jest
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'pay' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'sub_manual' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      await service.confirmPendingPayment('pay-manual', 'admin-1', 'manual');

      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          billingDetails: expect.objectContaining({
            paymentReference: 'ATINA-1A2B3C4D-1769990400000',
            clientName: 'Ana Buyer',
            clientEmail: 'ana@test.com',
          }),
        }),
        expect.anything(),
      );
      expect(paymentNotifyApi.sendInvoiceConfirmationToClient).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentReference: 'ATINA-1A2B3C4D-1769990400000',
          toEmail: 'ana@test.com',
          toName: 'Ana Buyer',
        }),
      );
    });

    it('confirmPendingPayment coerces decimal string amounts from Postgres', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              user_id: 'u1',
              amount: '39.00',
              currency: 'EUR',
              status: 'processing',
              metadata: { planSlug: 'starter', billingCycle: 'monthly' },
            },
          ],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'client@test.com', name: 'Client' }],
          rowCount: 1,
        } as never);

      const clientQuery = jest
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'pay' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'sub_manual' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: clientQuery } as never);
      });

      await service.confirmPendingPayment('pay-manual-str', 'admin-1', 'manual');

      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 39, currency: 'EUR' }),
        expect.anything(),
      );
    });

    it('confirmPendingPayment creates listable package invoice for deliverable purchase', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              user_id: 'u1',
              amount: 549,
              currency: 'EUR',
              status: 'pending',
              metadata: {
                purchaseType: 'deliverable',
                deliverableId: 'setup-quick',
                industryCategory: 'marketing',
              },
            },
          ],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'buyer@test.com', name: 'Buyer' }],
          rowCount: 1,
        } as never);

      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: jest.fn().mockResolvedValue({ rows: [{ id: 'pay' }], rowCount: 1 }) } as never);
      });

      billingApi.createInvoice.mockResolvedValueOnce({
        invoice_number: 'INV-202610-0099',
        amount: 549,
        total_amount: 549,
        currency: 'EUR',
      });

      await service.confirmPendingPayment('pay-setup-quick', 'admin-1', 'manual');

      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'u1',
          paymentId: 'pay-setup-quick',
          amount: 549,
          currency: 'EUR',
          billingDetails: expect.objectContaining({
            receiptType: 'deliverable_purchase',
            deliverableId: 'setup-quick',
            planName: 'Quick setup',
            planSlug: 'setup-quick',
            clientName: 'Buyer',
            clientEmail: 'buyer@test.com',
            documentKind: expect.stringMatching(/^(tax_invoice|payment_receipt)$/),
          }),
        }),
        expect.anything(),
      );
      expect(paymentNotifyApi.sendInvoiceConfirmationToClient).toHaveBeenCalledWith(
        expect.objectContaining({
          toEmail: 'buyer@test.com',
          invoiceNumber: 'INV-202610-0099',
          planSlug: 'setup-quick',
          amount: 549,
        })
      );
      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          lineItems: [{ description: 'Quick setup', amount: 549, quantity: 1 }],
        }),
        expect.anything(),
      );
    });

    it('confirmPendingPayment itemizes a custom-combo invoice per part', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              user_id: 'u1',
              amount: 1781,
              currency: 'EUR',
              status: 'pending',
              metadata: {
                purchaseType: 'deliverable',
                deliverableId: 'custom-combo',
                industryCategory: 'retail',
                comboComponentPackageIds: ['landing__retail', 'audit__retail'],
                comboLineItems: [
                  { deliverableId: 'landing__retail', listPriceEur: 1033 },
                  { deliverableId: 'audit__retail', listPriceEur: 685 },
                ],
              },
            },
          ],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'buyer@test.com', name: 'Buyer' }],
          rowCount: 1,
        } as never);
      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: jest.fn().mockResolvedValue({ rows: [{ id: 'pay' }], rowCount: 1 }) } as never);
      });
      billingApi.createInvoice.mockResolvedValueOnce({ invoice_number: 'INV-202610-0100' });

      await service.confirmPendingPayment('pay-combo', 'admin-1', 'manual');

      const [invoice] = billingApi.createInvoice.mock.calls.at(-1) as [{ lineItems: Array<{ description: string; amount: number }> }];
      expect(invoice.lineItems.map((l) => l.description)).toEqual([
        'Custom combo (pick & combine): Retail — Niche landing page',
        'Custom combo (pick & combine): Retail — Technical audit',
      ]);
      expect(invoice.lineItems.reduce((sum, l) => sum + Math.round(l.amount * 100), 0)).toBe(178100);
      expect(paymentNotifyApi.sendInvoiceConfirmationToClient).toHaveBeenCalledWith(
        expect.objectContaining({ lineItems: invoice.lineItems }),
      );
    });

    it.each([
      ['deliverable', { purchaseType: 'deliverable', deliverableId: 'setup-quick' }],
      ['platform plan', { planSlug: 'pro', billingCycle: 'monthly' }],
    ])('confirmPendingPayment losing a concurrent confirm race (%s) issues no invoice, email or fulfillment', async (_label, metadata) => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ user_id: 'u1', amount: 549, currency: 'EUR', status: 'processing', metadata }],
        rowCount: 1,
      } as never);
      const clientQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
      mockTransaction.mockImplementation(async (fn) => fn({ query: clientQuery } as never));

      await expect(service.confirmPendingPayment('pay-race', 'admin-1', 'manual')).rejects.toThrow(
        'Payment is already confirmed',
      );

      expect(clientQuery).toHaveBeenCalledWith(
        expect.stringContaining("status IN ('pending', 'processing')"),
        ['pay-race'],
      );
      expect(billingApi.createInvoice).not.toHaveBeenCalled();
      expect(paymentNotifyApi.sendInvoiceConfirmationToClient).not.toHaveBeenCalled();
    });

    it('confirmPendingPayment rolls the deliverable claim back with the invoice when creation fails', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{
            user_id: 'u1', amount: 549, currency: 'EUR', status: 'processing',
            metadata: { purchaseType: 'deliverable', deliverableId: 'setup-quick' },
          }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [{ email: 'buyer@test.com', name: 'Buyer' }], rowCount: 1 } as never);
      const clientQuery = jest.fn().mockResolvedValue({ rows: [{ id: 'pay' }], rowCount: 1 });
      mockTransaction.mockImplementation(async (fn) => fn({ query: clientQuery } as never));
      billingApi.createInvoice.mockRejectedValueOnce(
        new Error('duplicate key value violates unique constraint "invoices_invoice_number_key"')
      );

      await expect(service.confirmPendingPayment('pay-inv-fail', 'admin-1', 'manual')).rejects.toThrow(
        'invoices_invoice_number_key',
      );

      expect(clientQuery).toHaveBeenCalledWith(
        expect.stringContaining("status IN ('pending', 'processing')"),
        ['pay-inv-fail'],
      );
      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({ paymentId: 'pay-inv-fail' }),
        expect.anything(),
      );
      expect(paymentNotifyApi.sendInvoiceConfirmationToClient).not.toHaveBeenCalled();
    });

    it('confirmPendingPayment snapshots the issuer tax identity onto the invoice for the printable copy', async () => {
      const manual = config.payments.manual;
      const saved = { ...manual };
      Object.assign(manual, {
        companyLegalName: 'Omni Group d.o.o.',
        companyTaxId: '100000001',
        companyRegistrationNumber: '20000001',
        companyAddress: 'Beograd',
      });
      try {
        mockQuery
          .mockResolvedValueOnce({
            rows: [{ user_id: 'u1', amount: 29, currency: 'EUR', status: 'processing',
              metadata: { planSlug: 'pro', billingCycle: 'monthly' } }],
            rowCount: 1,
          } as never)
          .mockResolvedValueOnce({ rows: [{ email: 'client@test.com', name: 'Client' }], rowCount: 1 } as never);
        const clientQuery = jest
          .fn()
          .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never)
          .mockResolvedValueOnce({ rows: [{ id: 'sub_issuer' }], rowCount: 1 } as never)
          .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
        mockTransaction.mockImplementation(async (fn) => fn({ query: clientQuery } as never));

        await service.confirmPendingPayment('pay-issuer', 'admin-1', 'manual');

        expect(billingApi.createInvoice).toHaveBeenCalledWith(
          expect.objectContaining({
            billingDetails: expect.objectContaining({
              documentKind: 'tax_invoice',
              issuer: {
                companyLegalName: 'Omni Group d.o.o.',
                companyTaxId: '100000001',
                companyRegistrationNumber: '20000001',
                companyAddress: 'Beograd',
              },
            }),
          }),
          expect.anything(),
        );
      } finally {
        Object.assign(manual, saved);
      }
    });

    it('confirmPendingPayment carries an EU buyer VAT ID and reverse-charge treatment onto the package invoice', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              user_id: 'u1',
              amount: 549,
              currency: 'EUR',
              status: 'pending',
              metadata: {
                purchaseType: 'deliverable',
                deliverableId: 'setup-quick',
                buyerCompany: 'Acme GmbH',
                buyerVatId: 'DE123456789',
                buyerBillingAddress: 'Hauptstr. 1, Berlin',
              },
            },
          ],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'anna@acme.de', name: 'Anna' }],
          rowCount: 1,
        } as never);
      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: jest.fn().mockResolvedValue({ rows: [{ id: 'pay' }], rowCount: 1 }) } as never);
      });
      billingApi.createInvoice.mockResolvedValueOnce({ invoice_number: 'INV-202612-0001' });

      await service.confirmPendingPayment('pay-de', 'admin-1', 'manual');

      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          billingDetails: expect.objectContaining({
            buyerCompany: 'Acme GmbH',
            buyerVatId: 'DE123456789',
            taxTreatment: 'eu_reverse_charge',
            buyerCountry: 'DE',
          }),
        }),
        expect.anything(),
      );
      expect(paymentNotifyApi.sendInvoiceConfirmationToClient).toHaveBeenCalledWith(
        expect.objectContaining({
          buyer: { company: 'Acme GmbH', vatId: 'DE123456789', billingAddress: 'Hauptstr. 1, Berlin' },
        })
      );
    });

    it('createDeliverableManualCheckout refuses an order without an industry instead of defaulting one', async () => {
      mockQuery.mockResolvedValue({ rows: [{ id: 'pay-x', email: 'buyer@test.com', name: 'Buyer', n: '50' }], rowCount: 1 } as never);
      await expect(service.createDeliverableManualCheckout('u1', { deliverableId: 'setup-quick' })).rejects.toMatchObject({
        statusCode: 400,
        code: 'INDUSTRY_REQUIRED',
      });
      await expect(
        service.createDeliverableManualCheckout('u1', { deliverableId: 'setup-quick', industryCategory: 'not-an-industry' }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'INDUSTRY_UNKNOWN' });
      expect(mockQuery.mock.calls.some((c) => String(c[0]).includes('INSERT INTO payments'))).toBe(false);
    });

    it('createDeliverableStripeCheckout refuses an order without an industry', async () => {
      const stripeCfg = config.stripe as { secretKey: string };
      const saved = stripeCfg.secretKey;
      stripeCfg.secretKey = 'sk_test_industry';
      mockQuery.mockResolvedValue({ rows: [{ id: 'u1', email: 'buyer@test.com', name: 'Buyer' }], rowCount: 1 } as never);
      try {
        await expect(service.createDeliverableStripeCheckout('u1', { deliverableId: 'setup-quick' })).rejects.toMatchObject({
          statusCode: 400,
          code: 'INDUSTRY_REQUIRED',
        });
      } finally {
        stripeCfg.secretKey = saved;
      }
    });

    it('createDeliverableManualCheckout stores the industry locked by an industry SKU', async () => {
      mockQuery.mockResolvedValue({ rows: [{ id: 'pay-l', email: 'buyer@test.com', name: 'Buyer', n: '50' }], rowCount: 1 } as never);
      await service.createDeliverableManualCheckout('u1', { deliverableId: 'landing__healthcare' });
      const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO payments'));
      const meta = JSON.parse(String((insertCall?.[1] as unknown[]).at(-1))) as { industryCategory?: string };
      expect(meta.industryCategory).toBe('healthcare');
    });

    it('createDeliverableManualCheckout labels the EUR package price as EUR whatever MANUAL_PAYMENT_CURRENCY says', async () => {
      const manual = (config as { payments: { manual: { currency: string } } }).payments.manual;
      const saved = manual.currency;
      manual.currency = 'RSD';
      try {
        mockQuery.mockResolvedValue({ rows: [{ id: 'pay-eur', email: 'buyer@test.com', name: 'Buyer', n: '50' }], rowCount: 1 } as never);
        const out = await service.createDeliverableManualCheckout('u1', {
          deliverableId: 'setup-quick',
          industryCategory: 'retail',
        });
        const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO payments'));
        expect(insertCall?.[1]).toEqual(expect.arrayContaining(['EUR']));
        expect(insertCall?.[1]).not.toEqual(expect.arrayContaining(['RSD']));
        expect(out).toMatchObject({ currency: 'EUR' });
      } finally {
        manual.currency = saved;
      }
    });

    it('createDeliverableManualCheckout charges an RS company the country-indexed price and Care tier', async () => {
      mockQuery.mockResolvedValue({ rows: [{ id: 'pay-rs', email: 'ana@cacak.rs', name: 'Ana', n: '50' }], rowCount: 1 } as never);
      const listEur = getPackageAnchorEur('landing__retail');
      const out = await service.createDeliverableManualCheckout('u1', {
        deliverableId: 'landing__retail',
        maintenanceTierId: 'professional',
        buyerCompany: 'Čačak Digital DOO',
        buyerCountry: 'RS',
        acceptB2bTerms: true,
      });
      const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO payments'));
      const params = insertCall?.[1] as unknown[];
      const meta = JSON.parse(String(params.at(-1))) as Record<string, unknown>;
      const expected = Math.round(listEur * 0.45);
      expect(params).toEqual(expect.arrayContaining([expected]));
      expect(out).toMatchObject({ amount: expected, currency: 'EUR' });
      expect(meta).toMatchObject({
        listPriceEur: expected,
        chargeEur: expected,
        countryPriceIndex: 0.45,
        buyerCountry: 'RS',
        maintenanceTierId: 'professional',
        maintenanceMonthlyEur: 27,
        maintenanceLabel: 'Care Plus',
      });
    });

    it('createDeliverableManualCheckout charges DE/UK/US companies the list price', async () => {
      mockQuery.mockResolvedValue({ rows: [{ id: 'pay-de2', email: 'a@acme.de', name: 'A', n: '50' }], rowCount: 1 } as never);
      const listEur = getPackageAnchorEur('landing__retail');
      const out = await service.createDeliverableManualCheckout('u1', {
        deliverableId: 'landing__retail',
        buyerCountry: 'DE',
      });
      expect(out).toMatchObject({ amount: listEur });
    });

    it('getDeliverablePriceQuote returns the same country-indexed amount checkout charges', async () => {
      mockQuery.mockResolvedValue({ rows: [{ n: '50' }], rowCount: 1 } as never);
      const listEur = getPackageAnchorEur('seo-audit');
      const rs = await service.getDeliverablePriceQuote('seo-audit', { buyerCountry: 'rs' });
      expect(rs).toMatchObject({ buyerCountry: 'RS', countryPriceIndex: 0.45, listPriceEur: Math.round(listEur * 0.45) });
      const es = await service.getDeliverablePriceQuote('seo-audit', { buyerCountry: 'ES' });
      expect(es).toMatchObject({ countryPriceIndex: 0.7, listPriceEur: Math.round(listEur * 0.7) });
      const unknown = await service.getDeliverablePriceQuote('seo-audit', { buyerCountry: 'ZZ' });
      expect(unknown).toMatchObject({ buyerCountry: null, countryPriceIndex: 1, listPriceEur: listEur });
    });

    it('confirmPendingPayment splits Serbian VAT out of the paid total while the seller is in the VAT system', async () => {
      const invoiceCfg = config.invoice as { vatStatus?: string };
      const saved = invoiceCfg.vatStatus;
      invoiceCfg.vatStatus = 'in_vat_system';
      try {
        mockQuery
          .mockResolvedValueOnce({
            rows: [
              {
                user_id: 'u1',
                amount: 549,
                currency: 'EUR',
                status: 'pending',
                metadata: {
                  purchaseType: 'deliverable',
                  deliverableId: 'setup-quick',
                  buyerCompany: 'Čačak Digital DOO',
                  buyerVatId: '109876543',
                  buyerCountry: 'RS',
                },
              },
            ],
            rowCount: 1,
          } as never)
          .mockResolvedValueOnce({ rows: [{ email: 'ana@cacak.rs', name: 'Ana' }], rowCount: 1 } as never);
        mockTransaction.mockImplementation(async (fn) => {
          return fn({ query: jest.fn().mockResolvedValue({ rows: [{ id: 'pay' }], rowCount: 1 }) } as never);
        });
        billingApi.createInvoice.mockResolvedValueOnce({ invoice_number: 'INV-202702-0003' });

        await service.confirmPendingPayment('pay-rs', 'admin-1', 'manual');

        expect(billingApi.createInvoice).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: 457.5,
            taxAmount: 91.5,
            currency: 'EUR',
            billingDetails: expect.objectContaining({
              buyerCountry: 'RS',
              taxTreatment: 'domestic',
              sellerVatStatus: 'in_vat_system',
              vatRate: 20,
              vatAmount: 91.5,
              subtotal: 457.5,
              taxNote: expect.stringContaining('PDV obračunat po stopi od 20%'),
            }),
          }),
          expect.anything(),
        );
      } finally {
        invoiceCfg.vatStatus = saved;
      }
    });

    it('confirmPendingPayment stores the ISO buyer country from B2B checkout, not the VAT prefix', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              user_id: 'u1',
              amount: 549,
              currency: 'EUR',
              status: 'pending',
              metadata: {
                purchaseType: 'deliverable',
                deliverableId: 'setup-quick',
                buyerCompany: 'Hellas AE',
                buyerVatId: 'EL123456789',
                buyerCountry: 'GR',
              },
            },
          ],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ email: 'nikos@hellas.gr', name: 'Nikos' }],
          rowCount: 1,
        } as never);
      mockTransaction.mockImplementation(async (fn) => {
        return fn({ query: jest.fn().mockResolvedValue({ rows: [{ id: 'pay' }], rowCount: 1 }) } as never);
      });
      billingApi.createInvoice.mockResolvedValueOnce({ invoice_number: 'INV-202702-0002' });

      await service.confirmPendingPayment('pay-gr', 'admin-1', 'manual');

      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          billingDetails: expect.objectContaining({
            buyerCompany: 'Hellas AE',
            buyerVatId: 'EL123456789',
            taxTreatment: 'eu_reverse_charge',
            buyerCountry: 'GR',
          }),
        }),
        expect.anything(),
      );
      expect(paymentNotifyApi.sendInvoiceConfirmationToClient).toHaveBeenCalledWith(
        expect.objectContaining({
          buyer: expect.objectContaining({ company: 'Hellas AE', vatId: 'EL123456789', country: 'GR' }),
        }),
      );
    });

    const deliverablePaymentRow = {
      user_id: 'u1',
      amount: 566,
      currency: 'EUR',
      status: 'processing',
      metadata: { purchaseType: 'deliverable', deliverableId: 'setup-quick' },
    };

    it('confirmPendingPayment only completes a payment still pending/processing (conditional update)', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [deliverablePaymentRow], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ email: 'buyer@test.com', name: 'Buyer' }], rowCount: 1 } as never);
      const txQuery = jest.fn().mockResolvedValue({ rows: [{ id: 'pay-cond' }], rowCount: 1 });
      const tx = { query: txQuery };
      mockTransaction.mockImplementation(async (fn) => fn(tx as never));
      billingApi.createInvoice.mockResolvedValueOnce({ invoice_number: 'INV-202612-0007' });

      await service.confirmPendingPayment('pay-cond', 'admin-1', 'manual');

      expect(txQuery).toHaveBeenCalledWith(
        expect.stringMatching(/WHERE id = \$1 AND status IN \('pending', 'processing'\)/),
        ['pay-cond'],
      );
      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({ paymentId: 'pay-cond' }),
        tx,
      );
    });

    it('confirmPendingPayment that loses a concurrent confirm creates no invoice and no side effects', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [deliverablePaymentRow], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ email: 'buyer@test.com', name: 'Buyer' }], rowCount: 1 } as never);
      mockTransaction.mockImplementation(async (fn) =>
        fn({ query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }) } as never),
      );

      await expect(service.confirmPendingPayment('pay-race', 'admin-1', 'manual')).rejects.toThrow(
        'Payment is already confirmed',
      );
      expect(billingApi.createInvoice).not.toHaveBeenCalled();
      expect(paymentNotifyApi.sendInvoiceConfirmationToClient).not.toHaveBeenCalled();
    });

    it('confirmPendingPayment propagates invoice failure from inside the payment transaction', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [deliverablePaymentRow], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ email: 'buyer@test.com', name: 'Buyer' }], rowCount: 1 } as never);
      let invoiceCalledInsideTx = false;
      mockTransaction.mockImplementation(async (fn) => {
        const result = fn({ query: jest.fn().mockResolvedValue({ rows: [{ id: 'p' }], rowCount: 1 }) } as never);
        return result;
      });
      billingApi.createInvoice.mockImplementationOnce(async (_data: unknown, tx: unknown) => {
        invoiceCalledInsideTx = Boolean(tx);
        throw new Error('duplicate key value violates unique constraint "invoices_invoice_number_key"');
      });

      await expect(service.confirmPendingPayment('pay-dup', 'admin-1', 'manual')).rejects.toThrow(
        'invoices_invoice_number_key',
      );
      expect(invoiceCalledInsideTx).toBe(true);
      expect(paymentNotifyApi.sendInvoiceConfirmationToClient).not.toHaveBeenCalled();
    });

    it('platform plan confirm creates the invoice on the same transaction as the subscription', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ ...deliverablePaymentRow, metadata: { planSlug: 'pro', billingCycle: 'monthly' } }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [{ email: 'client@test.com', name: 'Client' }], rowCount: 1 } as never);
      const txQuery = jest
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'pay-plan' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'sub_tx' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      const tx = { query: txQuery };
      mockTransaction.mockImplementation(async (fn) => fn(tx as never));

      await service.confirmPendingPayment('pay-plan', 'admin-1', 'manual');

      expect(mockTransaction).toHaveBeenCalledTimes(1);
      expect(billingApi.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({ paymentId: 'pay-plan', subscriptionId: 'sub_tx' }),
        tx,
      );
    });
  });

  describe('rejectPendingPayment', () => {
    it('marks a processing payment failed, writes audit, and emails the client', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'pay-rej',
              user_id: 'u1',
              amount: '99',
              currency: 'EUR',
              status: 'processing',
              provider: 'manual',
              metadata: { deliverableId: 'setup-quick', reference: 'REF1' },
              description: 'Manual checkout',
              email: 'client@test.com',
              name: 'Client',
            },
          ],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'pay-rej' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

      await service.rejectPendingPayment('pay-rej', 'admin-9', 'Amount mismatch');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining("status = 'failed'"),
        expect.arrayContaining(['pay-rej']),
      );
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('admin_payment_rejected'),
        expect.arrayContaining(['admin-9', 'pay-rej']),
      );
      expect(paymentNotifyApi.sendPaymentRejectedToClient).toHaveBeenCalledWith(
        expect.objectContaining({ toEmail: 'client@test.com', reason: 'Amount mismatch' }),
      );
      expect(paymentNotifyApi.createInAppPaymentNotification).toHaveBeenCalled();
    });

    it('refuses to reject an already completed payment', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            id: 'pay-done',
            user_id: 'u1',
            amount: '10',
            currency: 'EUR',
            status: 'completed',
            provider: 'manual',
            metadata: {},
            description: null,
            email: 'a@b.com',
            name: 'A',
          },
        ],
        rowCount: 1,
      } as never);

      await expect(service.rejectPendingPayment('pay-done', 'admin-1', 'too late')).rejects.toThrow(
        'already confirmed',
      );
    });
  });

  describe('getPaymentHistory', () => {
    it('returns payments and total', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ count: '2' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 'p1' }, { id: 'p2' }], rowCount: 2 } as never);

      const out = await service.getPaymentHistory('u1', 1, 10);

      expect(out.total).toBe(2);
      expect(out.payments).toHaveLength(2);
    });

    it('defaults page and limit when omitted', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ count: '0' }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      const out = await service.getPaymentHistory('u1');

      expect(out.total).toBe(0);
      expect(mockQuery.mock.calls[1][1]).toEqual(['u1', 20, 0]);
    });
  });
});
