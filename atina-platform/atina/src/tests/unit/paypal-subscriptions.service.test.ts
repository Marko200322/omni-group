/**
 * PayPal Subscriptions (automatic renewal): checkout, PayPal plan sync, webhooks, per-period payment + delivery,
 * cancel, lapse and the plan lifecycle hook. PayPal is a fake client; subscriptions and payments are in memory.
 */
import { config } from '../../config';
import { NotFoundError, ValidationError } from '../../utils/errors';
import { PayPalApiError, type PayPalSubscription } from '../../modules/payments/lib/paypal-client';
import { CARE_PLAN_TIERS } from '../../modules/billing/lib/package-maintenance-tiers';
import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';
import { resolvePricedPackageId } from '../../modules/billing/lib/industry-priced-package';
import { getCheckoutPlanPrice } from '../../modules/billing/lib/saas-price-book';
import { SUPPORT_PLAN_MIN_MONTHLY_EUR } from '../../modules/billing/lib/category-pricing';
import {
  RECURRING_PLANS,
  findRecurringPlanForDeliverable,
  getRecurringPlan,
  monthlyDeliverablePlan,
  recurringPlanSummaries,
  type RecurringLifecycleEvent,
} from '../../modules/payments/lib/recurring-plans';
import type {
  RecurringSubscriptionRow,
  RecurringSubscriptionsRepository,
} from '../../modules/payments/repository/recurring-subscriptions.repository';

jest.mock('../../database/connection', () => ({
  query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  transaction: jest.fn(),
}));

jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// eslint-disable-next-line no-var
var fakePayPal: Record<string, jest.Mock>;
jest.mock('../../modules/payments/lib/paypal-client', () => {
  const actual = jest.requireActual('../../modules/payments/lib/paypal-client');
  fakePayPal = {
    getProduct: jest.fn(),
    createProduct: jest.fn(),
    createPlan: jest.fn(),
    createSubscription: jest.fn(),
    getSubscription: jest.fn(),
    cancelSubscription: jest.fn(),
    listSubscriptionTransactions: jest.fn(),
  };
  return { ...actual, getPayPalClient: () => fakePayPal };
});

// eslint-disable-next-line no-var
var notifyApi: { createInAppPaymentNotification: jest.Mock };
jest.mock('../../modules/payments/service/payment-notifications.service', () => {
  notifyApi = { createInAppPaymentNotification: jest.fn().mockResolvedValue(undefined) };
  return { PaymentNotificationsService: jest.fn().mockImplementation(() => notifyApi) };
});

const mockSites = { setSubscriptionSitesPublished: jest.fn(), hasSubscriptionSite: jest.fn() };
jest.mock('../../modules/public-site/service/public-site.service', () => ({
  PublicSiteService: jest.fn().mockImplementation(() => mockSites),
}));
const sitesApi = mockSites;

// eslint-disable-next-line no-var
var adminNotify: jest.Mock;
jest.mock('../../modules/admin/service/admin-ops-notifier.service', () => {
  adminNotify = jest.fn().mockResolvedValue(undefined);
  return { adminOpsNotifier: { notify: adminNotify } };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PayPalSubscriptionsService, recurringState } = require('../../modules/payments/service/paypal-subscriptions.service');

type Payment = { id: string; user_id: string; status: string; amount: number; currency: string; provider: string; provider_payment_id: string; metadata: Record<string, unknown>; created_at?: Date };
type Store = {
  subs: Map<string, RecurringSubscriptionRow>;
  plans: Array<Record<string, unknown>>;
  payments: Map<string, Payment>;
  local: Map<string, string>;
  seq: number;
};

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ok = <T>(rows: T[]) => Promise.resolve({ rows, rowCount: rows.length });

/** Same semantics as the SQL in recurring-subscriptions.repository.ts (exercised against Postgres separately). */
function fakeRepo(store: Store) {
  const clone = (r: RecurringSubscriptionRow) => ({ ...r, metadata: { ...r.metadata } });
  const ended = (s: string) => s === 'cancelled' || s === 'expired';
  return {
    findBillingPlan: (k: { mode: string; planKey: string; variant: string; interval: string; currency: string; amount: number }) =>
      ok(
        store.plans.filter(
          (p) =>
            p.paypal_mode === k.mode &&
            p.plan_key === k.planKey &&
            p.variant === k.variant &&
            p.interval_unit === k.interval &&
            p.currency === k.currency &&
            p.amount === k.amount,
        ),
      ),
    insertBillingPlan: (k: { mode: string; planKey: string; variant: string; interval: string; currency: string; amount: number; productId: string; planId: string }) => {
      const row = {
        id: `bp-${store.plans.length + 1}`,
        paypal_mode: k.mode,
        plan_key: k.planKey,
        variant: k.variant,
        interval_unit: k.interval,
        currency: k.currency,
        amount: k.amount,
        paypal_product_id: k.productId,
        paypal_plan_id: k.planId,
        created_at: new Date(),
      };
      store.plans.push(row);
      return ok([row]);
    },
    listBillingPlans: () => ok(store.plans),
    insertSubscription: (p: { userId: string; planKey: string; variant: string; interval: 'MONTH' | 'YEAR'; amount: number; currency: string; metadata: Record<string, unknown> }) => {
      store.seq += 1;
      const row: RecurringSubscriptionRow = {
        id: uuid(store.seq),
        user_id: p.userId,
        plan_key: p.planKey,
        variant: p.variant,
        provider: 'paypal',
        provider_subscription_id: null,
        provider_plan_id: null,
        status: 'approval_pending',
        interval_unit: p.interval,
        amount: p.amount,
        currency: p.currency,
        local_subscription_id: null,
        current_period_start: null,
        current_period_end: null,
        next_billing_at: null,
        last_payment_at: null,
        paid_periods: 0,
        failed_payments: 0,
        last_payment_failed_at: null,
        cancel_requested_at: null,
        cancelled_at: null,
        suspended_at: null,
        lapsed_at: null,
        status_reason: null,
        metadata: p.metadata,
        created_at: new Date('2027-02-05T09:00:00Z'),
        updated_at: new Date('2027-02-05T09:00:00Z'),
      };
      store.subs.set(row.id, row);
      return ok([clone(row)]);
    },
    setProviderIds: (id: string, subId: string, planId: string) => {
      const r = store.subs.get(id)!;
      r.provider_subscription_id = subId;
      r.provider_plan_id = planId;
      return ok([]);
    },
    markCreateFailed: (id: string, reason: string) => {
      const r = store.subs.get(id);
      if (r?.status === 'approval_pending') Object.assign(r, { status: 'failed', status_reason: reason });
      return ok([]);
    },
    getById: (id: string) => ok(store.subs.has(id) ? [clone(store.subs.get(id)!)] : []),
    getByProviderId: (id: string) => ok([...store.subs.values()].filter((r) => r.provider_subscription_id === id).map(clone)),
    listLiveForUserPlan: (userId: string, planKey: string) =>
      ok([...store.subs.values()].filter((r) => r.user_id === userId && r.plan_key === planKey && (r.status === 'active' || r.status === 'suspended')).map(clone)),
    hasEarlierPeriodPayment: async (subId: string, saleId: string) =>
      [...store.payments.values()].some((x) => x.metadata.recurringSubscriptionId === subId && x.provider_payment_id !== saleId),
    listSourcePayments: (userId: string, key: string) =>
      ok([...store.payments.values()].filter((x) => x.user_id === userId && x.status === 'completed' && x.metadata[key] && !x.metadata.recurringSubscriptionId)),
    getUserPayment: (userId: string, id: string) => ok([...store.payments.values()].filter((x) => x.id === id && x.user_id === userId)),
    listForUser: (userId: string) => ok([...store.subs.values()].filter((r) => r.user_id === userId).map(clone)),
    adminList: () => Promise.all([ok([{ count: String(store.subs.size) }]), ok([...store.subs.values()].map((r) => ({ ...clone(r), user_email: 'a@b.c', user_name: 'A' })))]),
    updateState: (id: string, patch: Record<string, unknown>) => {
      const r = store.subs.get(id);
      if (!r) return ok([]);
      Object.assign(r, patch);
      return ok([clone(r)]);
    },
    recordPeriodPaid: (id: string, paymentId: string, paidAt: Date, periodEnd: Date) => {
      const p = store.payments.get(paymentId);
      if (!p || p.status !== 'completed' || p.metadata.recurringPeriodRecorded) return ok([]);
      p.metadata.recurringPeriodRecorded = true;
      const r = store.subs.get(id)!;
      const prev = { prev_status: r.status, prev_lapsed_at: r.lapsed_at };
      const curEnd = r.current_period_end ? new Date(r.current_period_end) : null;
      if (!ended(r.status)) Object.assign(r, { status: 'active', suspended_at: null, lapsed_at: null });
      if (!curEnd || periodEnd >= curEnd) r.current_period_start = paidAt;
      r.current_period_end = !curEnd || periodEnd > curEnd ? periodEnd : curEnd;
      r.last_payment_at = paidAt;
      r.paid_periods += 1;
      r.failed_payments = 0;
      return ok([{ ...clone(r), ...prev }]);
    },
    listLapseDue: (graceDays: number, now: Date) =>
      ok(
        [...store.subs.values()].filter(
          (r) =>
            !r.lapsed_at &&
            ['suspended', 'cancelled', 'expired'].includes(r.status) &&
            new Date(r.current_period_end ?? r.updated_at).getTime() + graceDays * 86_400_000 <= now.getTime(),
        ),
      ),
    claimLapse: (id: string) => {
      const r = store.subs.get(id)!;
      if (r.lapsed_at || !['suspended', 'cancelled', 'expired'].includes(r.status)) return ok([]);
      r.lapsed_at = new Date();
      return ok([clone(r)]);
    },
    insertPeriodPayment: (p: { userId: string; saleId: string; amount: number; currency: string; description: string; metadata: Record<string, unknown> }) => {
      if ([...store.payments.values()].some((x) => x.provider_payment_id === p.saleId)) return ok([]);
      store.seq += 1;
      const id = uuid(store.seq);
      store.payments.set(id, { id, user_id: p.userId, status: 'pending', amount: p.amount, currency: p.currency, provider: 'paypal', provider_payment_id: p.saleId, metadata: { ...p.metadata } });
      return ok([{ id }]);
    },
    getPeriodPaymentBySaleId: (saleId: string) => ok([...store.payments.values()].filter((x) => x.provider_payment_id === saleId)),
    setLocalSubscriptionStatus: jest.fn((subId: string, status: string) => {
      store.local.set(subId, status);
      return ok([]);
    }),
  };
}

const USER = 'u1';
const buyerDe = { buyerCompany: 'Acme GmbH', buyerCountry: 'DE', buyerVatId: 'DE123456789', acceptB2bTerms: true as const };
const paypalCfg = config.paypal as { clientId: string; clientSecret: string; webhookId: string; mode: string; subscriptionsEnabled: boolean; subscriptionGraceDays: number };
const saved = { ...paypalCfg };

function remote(id: string, status: string, extra: Partial<PayPalSubscription> = {}): PayPalSubscription {
  return { id, status, billing_info: { next_billing_time: '2027-03-05T10:00:00Z', failed_payments_count: 0 }, ...extra };
}

const CARE_PRICE = CARE_PLAN_TIERS.professional.monthlyEur;

function saleEvent(subscriptionId: string, saleId: string, total = CARE_PRICE.toFixed(2), time = '2027-02-05T10:00:00Z') {
  return { id: saleId, state: 'completed', billing_agreement_id: subscriptionId, amount: { total, currency: 'EUR' }, create_time: time, update_time: time };
}

describe('PayPal subscriptions', () => {
  let store: Store;
  let repo: ReturnType<typeof fakeRepo>;
  let deps: Record<string, jest.Mock>;
  let service: InstanceType<typeof PayPalSubscriptionsService>;
  let hook: jest.Mock;
  const care = getRecurringPlan('care-plan')!;
  const careHook = care.onLifecycle;

  beforeEach(() => {
    jest.clearAllMocks();
    store = { subs: new Map(), plans: [], payments: new Map(), local: new Map(), seq: 0 };
    repo = fakeRepo(store);
    Object.assign(paypalCfg, { clientId: 'pp-client', clientSecret: 'pp-secret', webhookId: 'WH-ID', mode: 'sandbox', subscriptionsEnabled: true, subscriptionGraceDays: 7 });
    deps = {
      resolveBuyer: jest.fn(async (_u: string, b: Record<string, unknown>) => ({ buyer: b, meta: { buyerCompany: b.buyerCompany } })),
      rememberBuyer: jest.fn(),
      newReference: jest.fn(() => 'OMNI-REF'),
      confirmPayment: jest.fn(async (id: string) => {
        store.payments.get(id)!.status = 'completed';
      }),
      markRefunded: jest.fn(async () => undefined),
      checkoutError: jest.fn((err: unknown) => err),
      webAppUrl: jest.fn((p: string) => `https://omni.test${p}`),
    };
    fakePayPal.getProduct.mockRejectedValue(new PayPalApiError('not found', 404, 'RESOURCE_NOT_FOUND', null));
    fakePayPal.createProduct.mockResolvedValue({ id: 'OMNI-CARE-PLAN' });
    let planSeq = 0;
    fakePayPal.createPlan.mockImplementation(async () => ({ id: `P-${++planSeq}`, status: 'ACTIVE' }));
    fakePayPal.createSubscription.mockImplementation(async (input: { subscriptionId: string }) => ({
      id: `I-${input.subscriptionId.slice(-4)}`,
      status: 'APPROVAL_PENDING',
      links: [{ rel: 'approve', href: `https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=${input.subscriptionId}` }],
    }));
    fakePayPal.cancelSubscription.mockResolvedValue(undefined);
    fakePayPal.listSubscriptionTransactions.mockResolvedValue([]);
    sitesApi.hasSubscriptionSite.mockResolvedValue(false);
    sitesApi.setSubscriptionSitesPublished.mockResolvedValue({ sites: [] });
    hook = jest.fn();
    care.onLifecycle = hook;
    service = new PayPalSubscriptionsService(deps, repo as unknown as RecurringSubscriptionsRepository);
  });

  afterAll(() => {
    Object.assign(paypalCfg, saved);
    care.onLifecycle = careHook;
  });

  async function startCare(variant = 'professional') {
    const res = await service.createSubscription(USER, { planKey: 'care-plan', variant, ...buyerDe });
    return { res, row: () => store.subs.get(res.subscriptionId)! };
  }

  async function activeCare() {
    const started = await startCare();
    fakePayPal.getSubscription.mockResolvedValue(remote(started.res.paypalSubscriptionId, 'ACTIVE'));
    await service.handleWebhook('BILLING.SUBSCRIPTION.ACTIVATED', { id: started.res.paypalSubscriptionId });
    await service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent(started.res.paypalSubscriptionId, 'SALE-1'));
    hook.mockClear();
    return started;
  }

  const hookTypes = () => hook.mock.calls.map((c) => (c[0] as RecurringLifecycleEvent).type);

  describe('plan registry', () => {
    it('reads Care tiers and SaaS plans from the catalogs, never hard-coded', () => {
      for (const variant of care.variants) {
        const tier = CARE_PLAN_TIERS[variant as 'essential'];
        expect(care.price({ variant, interval: 'MONTH', currency: 'EUR', buyerCountry: null, industryCategory: null }).amount).toBe(tier.monthlyEur);
        expect(care.price({ variant, interval: 'MONTH', currency: 'EUR', buyerCountry: 'CH', industryCategory: 'legal' }).amount).toBe(tier.monthlyEur);
      }
      const saas = getRecurringPlan('saas-plan')!;
      for (const slug of ['starter', 'pro', 'enterprise'] as const) {
        expect(saas.price({ variant: slug, interval: 'MONTH', currency: 'EUR', buyerCountry: null, industryCategory: null }).amount).toBe(getCheckoutPlanPrice(slug, 'monthly', 'EUR'));
        expect(saas.price({ variant: slug, interval: 'YEAR', currency: 'USD', buyerCountry: null, industryCategory: null }).amount).toBe(getCheckoutPlanPrice(slug, 'yearly', 'USD'));
      }
      expect(saas.periodPaymentMetadata({ variant: 'pro', interval: 'YEAR', currency: 'USD', buyerCountry: null, industryCategory: null })).toMatchObject({
        purchaseType: 'platform_plan',
        planSlug: 'pro',
        billingCycle: 'yearly',
        currency: 'USD',
      });
    });

    it('maps the Care package to the Care plan', () => {
      expect(findRecurringPlanForDeliverable('support-priority')).toMatchObject({ plan: { key: 'care-plan' }, variant: 'professional' });
      expect(findRecurringPlanForDeliverable('landing')).toBeNull();
    });

    it('a monthly package is one entry priced from the package catalog', () => {
      const plan = monthlyDeliverablePlan({ key: 'test-monthly', deliverableId: 'support-priority', industry: 'optional' });
      const meta = plan.periodPaymentMetadata({ variant: 'standard', interval: 'MONTH', currency: 'EUR', buyerCountry: 'DE', industryCategory: null });
      expect(meta).toMatchObject({ purchaseType: 'deliverable', deliverableId: 'support-priority', billing: 'monthly' });
      expect(plan.price({ variant: 'standard', interval: 'MONTH', currency: 'EUR', buyerCountry: 'DE', industryCategory: null }).amount).toBe(meta.chargeEur);
    });

    it('publishes list prices per option for the portal', () => {
      const care = recurringPlanSummaries().find((p) => p.key === 'care-plan')!;
      expect(care.deliverableIds).toEqual(['support-priority']);
      expect(care.options.map((o) => [o.variant, o.amount])).toEqual(
        (['essential', 'professional', 'premium'] as const).map((v) => [v, CARE_PLAN_TIERS[v].monthlyEur]),
      );
    });

    it('keys are unique', () => {
      expect(new Set(RECURRING_PLANS.map((p) => p.key)).size).toBe(RECURRING_PLANS.length);
    });

    it('the monthly packages renew at their catalog price for the industry and country', () => {
      for (const id of ['content-pack', 'website-subscription']) {
        const found = findRecurringPlanForDeliverable(`${id}__legal`)!;
        expect(found).toMatchObject({ baseId: id, lockedIndustry: 'legal' });
        const anchor = getPackageAnchorEur(resolvePricedPackageId(id, 'legal'));
        expect(anchor).toBeGreaterThan(0);
        expect(found.plan.price({ variant: 'standard', interval: 'MONTH', currency: 'EUR', buyerCountry: null, industryCategory: 'legal' }).amount).toBe(anchor);
      }
    });

    it('monthly packages renew at the checkout price: global packages stay flat, support plans keep their floor', () => {
      const flat = monthlyDeliverablePlan({ key: 'flat-monthly', deliverableId: 'support-priority', industry: 'optional' });
      const anchor = getPackageAnchorEur('support-priority');
      for (const buyerCountry of [null, 'IN', 'CH']) {
        expect(flat.price({ variant: 'standard', interval: 'MONTH', currency: 'EUR', buyerCountry, industryCategory: null }).amount).toBe(anchor);
      }
      const floored = monthlyDeliverablePlan({ key: 'floored-monthly', deliverableId: 'ai-support-retainer', industry: 'optional' });
      for (const buyerCountry of [null, 'IN', 'PK']) {
        expect(floored.price({ variant: 'standard', interval: 'MONTH', currency: 'EUR', buyerCountry, industryCategory: null }).amount).toBeGreaterThanOrEqual(SUPPORT_PLAN_MIN_MONTHLY_EUR);
      }
    });
  });

  describe('monthly packages', () => {
    async function activePackage(deliverableId: string) {
      const res = await service.createSubscription(USER, { deliverableId, industryCategory: 'legal', ...buyerDe });
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'ACTIVE'));
      const pay = (saleId: string, time: string) =>
        service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent(res.paypalSubscriptionId, saleId, res.amount.toFixed(2), time));
      return { res, row: () => store.subs.get(res.subscriptionId)!, pay };
    }
    const periodPayments = () => [...store.payments.values()].map((p) => p.metadata);

    it('content pack: every paid month is delivered', async () => {
      const { pay } = await activePackage('content-pack');
      await pay('SALE-1', '2027-02-05T10:00:00Z');
      await pay('SALE-2', '2027-03-05T10:00:00Z');
      expect(periodPayments()).toHaveLength(2);
      for (const meta of periodPayments()) {
        expect(meta).toMatchObject({ purchaseType: 'deliverable', deliverableId: 'content-pack', industryCategory: 'legal' });
        expect(meta.recurringSkipDelivery).toBeUndefined();
      }
    });

    it('website subscription: the first month builds the site, later months keep it online', async () => {
      const { pay, row } = await activePackage('website-subscription');
      await pay('SALE-1', '2027-02-05T10:00:00Z');
      sitesApi.hasSubscriptionSite.mockResolvedValue(true);
      await pay('SALE-2', '2027-03-05T10:00:00Z');
      const [first, second] = periodPayments();
      expect(first.recurringSkipDelivery).toBeUndefined();
      expect(second.recurringSkipDelivery).toBe(true);
      expect(row().paid_periods).toBe(2);
      expect(sitesApi.setSubscriptionSitesPublished).toHaveBeenCalledWith({ userId: USER, publish: true });
    });

    it('website subscription: a new subscription reuses the site the owner already has', async () => {
      sitesApi.hasSubscriptionSite.mockResolvedValue(true);
      const { pay } = await activePackage('website-subscription');
      await pay('SALE-1', '2027-02-05T10:00:00Z');
      expect(periodPayments()[0].recurringSkipDelivery).toBe(true);
    });

    it('website subscription: a lapse takes the sites offline and paying again brings them back', async () => {
      const { pay, row, res } = await activePackage('website-subscription');
      await pay('SALE-1', '2027-02-05T10:00:00Z');
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'SUSPENDED'));
      await service.handleWebhook('BILLING.SUBSCRIPTION.SUSPENDED', { id: res.paypalSubscriptionId });
      sitesApi.setSubscriptionSitesPublished.mockClear();
      await service.sweepLapses(new Date('2027-03-20T00:00:00Z'));
      expect(sitesApi.setSubscriptionSitesPublished).toHaveBeenCalledWith({ userId: USER, publish: false });
      expect(row().lapsed_at).toBeTruthy();
      sitesApi.setSubscriptionSitesPublished.mockClear();
      sitesApi.hasSubscriptionSite.mockResolvedValue(true);
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'ACTIVE'));
      await pay('SALE-2', '2027-03-21T10:00:00Z');
      expect(sitesApi.setSubscriptionSitesPublished).toHaveBeenCalledWith({ userId: USER, publish: true });
      expect(periodPayments()[1].recurringSkipDelivery).toBe(true);
    });
  });

  describe('Local Growth', () => {
    const intake = { localBusinessName: 'Kanzlei Weber', localCity: 'Berlin', localSearchPhrases: ['anwalt berlin'] };

    it('takes the business and city once and stores them on every paid month', async () => {
      for (const key of ['local-growth', 'local-growth-plus']) {
        expect(getRecurringPlan(key)).toBeTruthy();
        expect(findRecurringPlanForDeliverable(key)!.plan.key).toBe(key);
      }
      const res = await service.createSubscription(USER, { planKey: 'local-growth-plus', industryCategory: 'legal', intake, ...buyerDe });
      expect(res.amount).toBe(getPackageAnchorEur(resolvePricedPackageId('local-growth-plus', 'legal')));
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'ACTIVE'));
      await service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent(res.paypalSubscriptionId, 'SALE-L1', res.amount.toFixed(2), '2027-02-05T10:00:00Z'));
      await service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent(res.paypalSubscriptionId, 'SALE-L2', res.amount.toFixed(2), '2027-03-05T10:00:00Z'));
      const metas = [...store.payments.values()].map((p) => p.metadata);
      expect(metas).toHaveLength(2);
      for (const meta of metas) {
        expect(meta).toMatchObject({
          deliverableId: 'local-growth-plus',
          localGrowth: { businessName: 'Kanzlei Weber', city: 'Berlin', siteUrl: null, searchPhrases: ['anwalt berlin'] },
        });
        expect(meta.recurringSkipDelivery).toBeUndefined();
      }
    });

    it('needs the intake unless an earlier Local Growth order has one', async () => {
      await expect(service.createSubscription(USER, { deliverableId: 'local-growth', industryCategory: 'legal', ...buyerDe })).rejects.toBeInstanceOf(ValidationError);
      const { query } = jest.requireMock('../../database/connection') as { query: jest.Mock };
      query.mockResolvedValueOnce({ rows: [{ metadata: { localGrowth: { businessName: 'Kanzlei Weber', city: 'Berlin' } } }], rowCount: 1 });
      const res = await service.createSubscription(USER, { deliverableId: 'local-growth', industryCategory: 'legal', ...buyerDe });
      expect(store.subs.get(res.subscriptionId)!.metadata).toMatchObject({
        periodPaymentMetadata: { localGrowth: { businessName: 'Kanzlei Weber', city: 'Berlin' } },
      });
    });
  });

  describe('Care added to a one-time package', () => {
    function packageOrder(id: string, extra: Partial<Payment> = {}, meta: Record<string, unknown> = {}) {
      store.payments.set(id, {
        id,
        user_id: USER,
        status: 'completed',
        amount: 1490,
        currency: 'EUR',
        provider: 'paypal',
        provider_payment_id: `ORDER-${id}`,
        metadata: { purchaseType: 'deliverable', deliverableId: 'website-business', billing: 'one_time', industryCategory: 'legal', maintenanceTierId: 'essential', maintenanceLabel: 'Care Basic', ...meta },
        ...extra,
      });
    }

    it('starts the tier recorded on the order, one subscription per order, next to a standalone Care plan', async () => {
      packageOrder(uuid(901));
      packageOrder(uuid(902), {}, { maintenanceTierId: 'premium', maintenanceLabel: 'Care Pro' });
      expect((await service.listStartableFromPurchases(USER)).map((o: { sourcePaymentId: string; variant: string; amount: number }) => [o.sourcePaymentId, o.variant, o.amount])).toEqual([
        [uuid(901), 'essential', CARE_PLAN_TIERS.essential.monthlyEur],
        [uuid(902), 'premium', CARE_PLAN_TIERS.premium.monthlyEur],
      ]);

      const res = await service.createSubscription(USER, { planKey: 'care-plan', sourcePaymentId: uuid(901), ...buyerDe });
      expect(res).toMatchObject({ variant: 'essential', amount: CARE_PLAN_TIERS.essential.monthlyEur });
      const row = store.subs.get(res.subscriptionId)!;
      expect(row.metadata).toMatchObject({ sourcePaymentId: uuid(901), sourceDeliverableId: 'website-business', industryCategory: 'legal' });
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'ACTIVE'));
      await service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent(res.paypalSubscriptionId, 'SALE-C1', CARE_PLAN_TIERS.essential.monthlyEur.toFixed(2)));
      const period = [...store.payments.values()].find((p) => p.provider_payment_id === 'SALE-C1')!;
      expect(period.metadata).toMatchObject({ deliverableId: 'support-priority', maintenanceTierId: 'essential', sourcePaymentId: uuid(901) });
      expect(period.metadata.recurringSkipDelivery).toBeUndefined();

      await expect(service.createSubscription(USER, { planKey: 'care-plan', sourcePaymentId: uuid(901), ...buyerDe })).rejects.toMatchObject({ statusCode: 409 });
      expect((await service.listStartableFromPurchases(USER)).map((o: { sourcePaymentId: string }) => o.sourcePaymentId)).toEqual([uuid(902)]);
      await expect(service.createSubscription(USER, { planKey: 'care-plan', variant: 'professional', ...buyerDe })).resolves.toMatchObject({ variant: 'professional' });
    });

    it('refuses orders without Care, unpaid, of another user, billed by card or with another tier', async () => {
      packageOrder(uuid(911), {}, { maintenanceTierId: null });
      packageOrder(uuid(912), { status: 'pending' });
      packageOrder(uuid(913), { user_id: 'u2' });
      packageOrder(uuid(914), { provider: 'stripe' });
      packageOrder(uuid(915));
      const start = (id: string, variant?: string) => service.createSubscription(USER, { planKey: 'care-plan', sourcePaymentId: id, variant, ...buyerDe });
      await expect(start(uuid(911))).rejects.toBeInstanceOf(ValidationError);
      await expect(start(uuid(912))).rejects.toBeInstanceOf(ValidationError);
      await expect(start(uuid(913))).rejects.toBeInstanceOf(NotFoundError);
      await expect(start(uuid(914))).rejects.toMatchObject({ statusCode: 409 });
      await expect(start(uuid(915), 'premium')).rejects.toBeInstanceOf(ValidationError);
      await expect(service.createSubscription(USER, { planKey: 'saas-plan', sourcePaymentId: uuid(915), ...buyerDe })).rejects.toBeInstanceOf(ValidationError);
      expect((await service.listStartableFromPurchases(USER)).map((o: { sourcePaymentId: string }) => o.sourcePaymentId)).toEqual([uuid(915)]);
      expect(fakePayPal.createSubscription).not.toHaveBeenCalled();
    });
  });

  describe('checkout', () => {
    it('creates the PayPal product and plan once per price point, then the subscription with an approval link', async () => {
      const { res, row } = await startCare();
      const price = CARE_PRICE;
      expect(res).toMatchObject({ planKey: 'care-plan', variant: 'professional', interval: 'MONTH', amount: price, currency: 'EUR' });
      expect(res.approveUrl).toContain('sandbox.paypal.com');
      expect(fakePayPal.createProduct).toHaveBeenCalledWith(expect.objectContaining({ id: 'OMNI-CARE-PLAN' }));
      expect(fakePayPal.createPlan).toHaveBeenCalledWith(
        expect.objectContaining({ productId: 'OMNI-CARE-PLAN', amount: price, currency: 'EUR', intervalUnit: 'MONTH', paymentFailureThreshold: 3 }),
      );
      expect(fakePayPal.createSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          planId: 'P-1',
          subscriptionId: res.subscriptionId,
          returnUrl: `https://omni.test/dashboard/billing/paypal/subscription?local=${res.subscriptionId}`,
        }),
      );
      expect(row()).toMatchObject({ status: 'approval_pending', provider_subscription_id: res.paypalSubscriptionId, provider_plan_id: 'P-1' });
      expect(row().metadata).toMatchObject({ periodPaymentMetadata: { purchaseType: 'deliverable', deliverableId: 'support-priority', maintenanceTierId: 'professional' } });
      expect(deps.rememberBuyer).toHaveBeenCalled();

      store.subs.clear();
      await service.createSubscription('u2', { deliverableId: 'support-priority', ...buyerDe });
      expect(fakePayPal.createPlan).toHaveBeenCalledTimes(1);
      expect(fakePayPal.createProduct).toHaveBeenCalledTimes(1);
    });

    it('starts a SaaS plan subscription at the price-book price', async () => {
      const res = await service.createSubscription(USER, { planKey: 'saas-plan', variant: 'starter', interval: 'YEAR', currency: 'USD', ...buyerDe });
      expect(res).toMatchObject({ amount: getCheckoutPlanPrice('starter', 'yearly', 'USD'), currency: 'USD', interval: 'YEAR' });
      expect(fakePayPal.createPlan).toHaveBeenCalledWith(expect.objectContaining({ intervalUnit: 'YEAR', currency: 'USD' }));
    });

    it('refuses plans, options and intervals that cannot renew', async () => {
      await expect(service.createSubscription(USER, { deliverableId: 'landing', ...buyerDe })).rejects.toBeInstanceOf(ValidationError);
      await expect(service.createSubscription(USER, { planKey: 'nope', ...buyerDe })).rejects.toBeInstanceOf(ValidationError);
      await expect(service.createSubscription(USER, { planKey: 'care-plan', variant: 'gold', ...buyerDe })).rejects.toBeInstanceOf(ValidationError);
      await expect(service.createSubscription(USER, { planKey: 'care-plan', interval: 'YEAR', ...buyerDe })).rejects.toBeInstanceOf(ValidationError);
      expect(fakePayPal.createSubscription).not.toHaveBeenCalled();
    });

    it('refuses a second live subscription of the same plan', async () => {
      await activeCare();
      await expect(startCare('premium')).rejects.toMatchObject({ statusCode: 409, code: 'SUBSCRIPTION_ALREADY_ACTIVE' });
    });

    it('is off when PAYPAL_SUBSCRIPTIONS_ENABLED=false (per-period order and IBAN stay)', async () => {
      paypalCfg.subscriptionsEnabled = false;
      expect(service.isEnabled()).toBe(false);
      await expect(startCare()).rejects.toMatchObject({ statusCode: 409, code: 'PAYPAL_SUBSCRIPTIONS_DISABLED' });
    });

    it('marks the subscription failed when PayPal refuses it', async () => {
      fakePayPal.createSubscription.mockRejectedValue(new PayPalApiError('bad', 422, 'UNPROCESSABLE_ENTITY', null));
      await expect(startCare()).rejects.toBeInstanceOf(PayPalApiError);
      expect([...store.subs.values()][0].status).toBe('failed');
    });
  });

  describe('webhooks', () => {
    it('activation is read back from PayPal and fires the hook once', async () => {
      const { res, row } = await startCare();
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'ACTIVE'));
      expect(await service.handleWebhook('BILLING.SUBSCRIPTION.ACTIVATED', { id: res.paypalSubscriptionId })).toBe(true);
      expect(await service.handleWebhook('BILLING.SUBSCRIPTION.ACTIVATED', { id: res.paypalSubscriptionId })).toBe(true);
      expect(row().status).toBe('active');
      expect(hookTypes()).toEqual(['activated']);
    });

    it('each completed sale is one confirmed payment (invoice + delivery) and one paid period, even when repeated', async () => {
      const { res, row } = await startCare();
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'ACTIVE'));
      const sale = saleEvent(res.paypalSubscriptionId, 'SALE-1');
      await service.handleWebhook('PAYMENT.SALE.COMPLETED', sale);
      await service.handleWebhook('PAYMENT.SALE.COMPLETED', sale);

      expect(deps.confirmPayment).toHaveBeenCalledTimes(1);
      const payments = [...store.payments.values()];
      expect(payments).toHaveLength(1);
      expect(payments[0]).toMatchObject({ status: 'completed', amount: CARE_PRICE, provider_payment_id: 'SALE-1' });
      expect(payments[0].metadata).toMatchObject({
        purchaseType: 'deliverable',
        deliverableId: 'support-priority',
        recurringSubscriptionId: res.subscriptionId,
        paypalCaptureId: 'SALE-1',
        paypalPaidAt: '2027-02-05T10:00:00.000Z',
        buyerCompany: 'Acme GmbH',
      });
      expect(row()).toMatchObject({ status: 'active', paid_periods: 1 });
      expect(new Date(row().current_period_end!).toISOString()).toBe('2027-03-05T10:00:00.000Z');
      expect(hookTypes()).toEqual(['activated', 'payment_completed']);
      expect(hook.mock.calls[1][0]).toMatchObject({ paymentId: payments[0].id, userId: USER, planKey: 'care-plan' });

      await service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent(res.paypalSubscriptionId, 'SALE-2', undefined, '2027-03-05T10:00:00Z'));
      expect(row().paid_periods).toBe(2);
      expect(new Date(row().current_period_end!).toISOString()).toBe('2027-04-05T10:00:00.000Z');
      expect(deps.confirmPayment).toHaveBeenCalledTimes(2);
    });

    it('a retried webhook after a failed confirmation finishes the period exactly once', async () => {
      const { res, row } = await startCare();
      deps.confirmPayment.mockRejectedValueOnce(new Error('db down'));
      const sale = saleEvent(res.paypalSubscriptionId, 'SALE-1');
      await expect(service.handleWebhook('PAYMENT.SALE.COMPLETED', sale)).rejects.toThrow('db down');
      expect(row().paid_periods).toBe(0);
      await service.handleWebhook('PAYMENT.SALE.COMPLETED', sale);
      await service.handleWebhook('PAYMENT.SALE.COMPLETED', sale);
      expect(store.payments.size).toBe(1);
      expect(row().paid_periods).toBe(1);
    });

    it('flags a sale whose amount differs from the plan', async () => {
      const { res } = await startCare();
      await service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent(res.paypalSubscriptionId, 'SALE-1', '99.00'));
      expect([...store.payments.values()][0].metadata).toMatchObject({ paypalAmountMismatch: { expected: `${Math.round(CARE_PRICE * 100)} EUR`, received: '9900 EUR' } });
      expect(adminNotify).toHaveBeenCalledWith('subscription_alert', expect.any(Array));
    });

    it('ignores sales and events that are not about our subscriptions', async () => {
      expect(await service.handleWebhook('PAYMENT.SALE.COMPLETED', { id: 'S', state: 'completed' })).toBe(false);
      expect(await service.handleWebhook('PAYMENT.CAPTURE.COMPLETED', {})).toBe(false);
      expect(await service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent('I-UNKNOWN', 'S-9'))).toBe(true);
      expect(store.payments.size).toBe(0);
    });

    it('failed renewal: past due, hook and client notice; suspension then payment reactivates', async () => {
      const { res, row } = await activeCare();
      fakePayPal.getSubscription.mockResolvedValue(
        remote(res.paypalSubscriptionId, 'ACTIVE', {
          billing_info: { failed_payments_count: 1, last_failed_payment: { time: '2027-03-05T10:00:00Z' } },
        }),
      );
      await service.handleWebhook('BILLING.SUBSCRIPTION.PAYMENT.FAILED', { id: res.paypalSubscriptionId });
      expect(recurringState(row())).toBe('past_due');
      expect(notifyApi.createInAppPaymentNotification).toHaveBeenCalledWith(USER, 'payment_pending', 'PayPal payment failed', expect.any(String), expect.any(Object));

      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'SUSPENDED', { status_update_time: '2027-03-15T10:00:00Z' }));
      await service.handleWebhook('BILLING.SUBSCRIPTION.SUSPENDED', { id: res.paypalSubscriptionId });
      expect(row().status).toBe('suspended');

      await service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent(res.paypalSubscriptionId, 'SALE-2', undefined, '2027-03-16T10:00:00Z'));
      expect(row()).toMatchObject({ status: 'active', failed_payments: 0, paid_periods: 2 });
      expect(hookTypes()).toEqual(['payment_failed', 'suspended', 'reactivated', 'payment_completed']);
    });

    it('a stale ACTIVE snapshot never revives a cancelled subscription', async () => {
      const { res, row } = await activeCare();
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'CANCELLED'));
      await service.handleWebhook('BILLING.SUBSCRIPTION.CANCELLED', { id: res.paypalSubscriptionId });
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'ACTIVE'));
      await service.handleWebhook('BILLING.SUBSCRIPTION.ACTIVATED', { id: res.paypalSubscriptionId });
      expect(row().status).toBe('cancelled');
      expect(hookTypes()).toEqual(['cancelled']);
    });

    it('a refunded sale refunds its period payment', async () => {
      await activeCare();
      const payment = [...store.payments.values()][0];
      expect(await service.handleWebhook('PAYMENT.SALE.REFUNDED', { id: 'R-1', sale_id: 'SALE-1', amount: { total: CARE_PRICE.toFixed(2) } })).toBe(true);
      expect(deps.markRefunded).toHaveBeenCalledWith(payment.id, CARE_PRICE, true);
    });
  });

  describe('portal and admin', () => {
    it('the client cancels in the portal: PayPal stops renewing, the paid period stays', async () => {
      const { res, row } = await activeCare();
      await expect(service.cancelForUser('someone-else', res.subscriptionId)).rejects.toBeInstanceOf(NotFoundError);
      const view = await service.cancelForUser(USER, res.subscriptionId);
      expect(fakePayPal.cancelSubscription).toHaveBeenCalledWith(res.paypalSubscriptionId, 'Cancelled by the client in the portal');
      expect(view).toMatchObject({ status: 'cancelled', state: 'cancelled', canCancel: false, paidThrough: '2027-03-05T10:00:00.000Z' });
      expect(row().status).toBe('cancelled');
      await service.cancelForUser(USER, res.subscriptionId);
      expect(fakePayPal.cancelSubscription).toHaveBeenCalledTimes(1);
      expect(hookTypes()).toEqual(['cancelled']);
    });

    it('return from PayPal records payments already made (no webhook needed)', async () => {
      const { res, row } = await startCare();
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'ACTIVE'));
      fakePayPal.listSubscriptionTransactions.mockResolvedValue([
        { id: 'SALE-1', status: 'COMPLETED', time: '2027-02-05T10:00:00Z', amount_with_breakdown: { gross_amount: { value: CARE_PRICE.toFixed(2), currency_code: 'EUR' } } },
      ]);
      const result = await service.confirmReturn(USER, res.paypalSubscriptionId);
      expect(result).toMatchObject({ recordedPayments: 1, subscription: { state: 'active', paidPeriods: 1 } });
      await service.handleWebhook('PAYMENT.SALE.COMPLETED', saleEvent(res.paypalSubscriptionId, 'SALE-1'));
      expect(row().paid_periods).toBe(1);
      await expect(service.confirmReturn('someone-else', res.paypalSubscriptionId)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('admin plan sync creates one PayPal plan per list price', async () => {
      const result = await service.syncCatalogPlans();
      const saas = result.plans.filter((p: { planKey: string }) => p.planKey === 'saas-plan');
      expect(saas).toHaveLength(3 * 2 * 2);
      expect(result.plans.every((p: { paypalPlanId: string | null }) => p.paypalPlanId)).toBe(true);
      const again = await service.syncCatalogPlans();
      expect(again.plans).toHaveLength(result.plans.length);
      expect(fakePayPal.createPlan).toHaveBeenCalledTimes(result.plans.length);
    });
  });

  describe('lapse', () => {
    it('runs the lapse hook once after the paid period plus grace days', async () => {
      const { res, row } = await activeCare();
      await service.cancelForUser(USER, res.subscriptionId);
      hook.mockClear();
      expect(await service.sweepLapses(new Date('2027-03-10T00:00:00Z'))).toEqual({ lapsed: 0 });
      expect(await service.sweepLapses(new Date('2027-03-13T00:00:00Z'))).toEqual({ lapsed: 1 });
      expect(await service.sweepLapses(new Date('2027-03-14T00:00:00Z'))).toEqual({ lapsed: 0 });
      expect(hookTypes()).toEqual(['lapsed']);
      expect(recurringState(row())).toBe('ended');
    });

    it('a hook error is logged, never blocks billing', async () => {
      hook.mockRejectedValue(new Error('site api down'));
      const { row } = await activeCare();
      expect(row().paid_periods).toBe(1);
    });

    it('SaaS: the local subscription follows suspension, reactivation and lapse', async () => {
      const res = await service.createSubscription(USER, { planKey: 'saas-plan', variant: 'pro', ...buyerDe });
      const row = store.subs.get(res.subscriptionId)!;
      row.local_subscription_id = 'local-1';
      row.status = 'active';
      row.current_period_end = new Date('2027-03-05T10:00:00Z');
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'SUSPENDED'));
      await service.handleWebhook('BILLING.SUBSCRIPTION.SUSPENDED', { id: res.paypalSubscriptionId });
      expect(store.local.get('local-1')).toBe('past_due');
      await service.sweepLapses(new Date('2027-04-01T00:00:00Z'));
      expect(store.local.get('local-1')).toBe('canceled');
      fakePayPal.getSubscription.mockResolvedValue(remote(res.paypalSubscriptionId, 'ACTIVE'));
      await service.handleWebhook('BILLING.SUBSCRIPTION.ACTIVATED', { id: res.paypalSubscriptionId });
      expect(store.local.get('local-1')).toBe('active');
    });
  });
});
