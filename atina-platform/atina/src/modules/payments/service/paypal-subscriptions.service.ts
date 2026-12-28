import { config } from '../../../config';
import { DEFAULT_BRAND_NAME } from '../../../config/launch-env';
import { AppError, NotFoundError, PaymentError, ValidationError } from '../../../utils/errors';
import logger from '../../../utils/logger';
import { resolveCheckoutIndustry } from '../../billing/lib/checkout-industry';
import { normalizeBillingCurrency, type BillingCurrency } from '../../billing/lib/saas-price-book';
import { adminOpsNotifier } from '../../admin/service/admin-ops-notifier.service';
import {
  PayPalApiError,
  getPayPalClient,
  isPayPalConfigured,
  payPalMode,
  payPalSubscriptionApproveUrl,
  type PayPalSubscription,
} from '../lib/paypal-client';
import {
  RecurringPlanError,
  findRecurringPlanForDeliverable,
  getRecurringPlan,
  listRecurringPlans,
  type RecurringInterval,
  type RecurringLifecycleEvent,
  type RecurringLifecycleEventType,
  type RecurringPlanDefinition,
  type RecurringPrice,
  type RecurringPriceInput,
} from '../lib/recurring-plans';
import {
  RecurringSubscriptionsRepository,
  type PayPalBillingPlanRow,
  type RecurringStatePatch,
  type RecurringSubscriptionRow,
  type RecurringSubscriptionStatus,
} from '../repository/recurring-subscriptions.repository';
import { PaymentNotificationsService } from './payment-notifications.service';
import type { BuyerBillingInput } from './payments.service';

/** Consecutive failed renewals after which PayPal suspends the subscription (PayPal retries in between). */
export const PAYPAL_PAYMENT_FAILURE_THRESHOLD = 3;

/** PayPal events this service handles (also listed in docs/DEPLOY-NEW-SERVER.md §6.4). */
export const PAYPAL_SUBSCRIPTION_EVENTS = [
  'BILLING.SUBSCRIPTION.ACTIVATED',
  'BILLING.SUBSCRIPTION.CANCELLED',
  'BILLING.SUBSCRIPTION.SUSPENDED',
  'BILLING.SUBSCRIPTION.EXPIRED',
  'BILLING.SUBSCRIPTION.PAYMENT.FAILED',
  'PAYMENT.SALE.COMPLETED',
  'PAYMENT.SALE.REFUNDED',
  'PAYMENT.SALE.REVERSED',
] as const;

export type RecurringBillingDeps = {
  /** B2B buyer checks (same as every checkout) plus the PayPal buyer-country rule. */
  resolveBuyer(
    userId: string,
    buyer: BuyerBillingInput,
  ): Promise<{ buyer: BuyerBillingInput; meta: Record<string, string> }>;
  rememberBuyer(userId: string, buyer: BuyerBillingInput, input: BuyerBillingInput): void;
  newReference(userId: string): string;
  /** `confirmPendingPayment(paymentId, …, 'paypal')`: invoice, email, revenue allocation and that period's delivery. */
  confirmPayment(paymentId: string): Promise<void>;
  markRefunded(paymentId: string, refundedAmount: number, fully: boolean): Promise<void>;
  checkoutError(err: unknown): AppError;
  webAppUrl(path: string): string;
};

export type CreateRecurringSubscriptionInput = {
  planKey?: string;
  variant?: string;
  /** Package id (industry SKUs allowed) instead of `planKey`: the plan that renews it. */
  deliverableId?: string;
  interval?: RecurringInterval;
  currency?: BillingCurrency;
  industryCategory?: string;
  /** Completed one-time purchase this plan is started for (`plan.startFromPurchase`, e.g. its Care tier). */
  sourcePaymentId?: string;
  /** Plan checkout fields (`plan.checkoutIntake`), e.g. the Local Growth business name and city. */
  intake?: Record<string, unknown>;
} & BuyerBillingInput;

/** Portal/admin state: `past_due` = active at PayPal with a failed renewal PayPal is still retrying. */
export type RecurringSubscriptionState =
  | 'pending_approval'
  | 'active'
  | 'past_due'
  | 'suspended'
  | 'cancelled'
  | 'ended'
  | 'failed';

const PAYPAL_STATUS: Record<string, RecurringSubscriptionStatus> = {
  APPROVAL_PENDING: 'approval_pending',
  APPROVED: 'approval_pending',
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
};

const TERMINAL: ReadonlySet<RecurringSubscriptionStatus> = new Set(['cancelled', 'expired', 'failed']);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function iso(value: Date | string | null | undefined): string | null {
  return toDate(value)?.toISOString() ?? null;
}

function addInterval(from: Date, interval: RecurringInterval): Date {
  const d = new Date(from);
  if (interval === 'YEAR') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
}

function cents(value: unknown): number {
  return Math.round(Number(value) * 100);
}

function metadataOf(row: RecurringSubscriptionRow): Record<string, unknown> {
  const raw = row.metadata as unknown;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return (raw as Record<string, unknown>) ?? {};
}

/** PayPal product ids are caller-chosen (6–50 chars); one product per plan key. */
export function payPalProductId(planKey: string): string {
  return `OMNI-${planKey.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`.slice(0, 50);
}

export function recurringState(row: RecurringSubscriptionRow): RecurringSubscriptionState {
  switch (row.status) {
    case 'approval_pending':
      return 'pending_approval';
    case 'active':
      return row.failed_payments > 0 ? 'past_due' : 'active';
    case 'suspended':
      return 'suspended';
    case 'cancelled':
      return row.lapsed_at ? 'ended' : 'cancelled';
    case 'expired':
      return 'ended';
    default:
      return 'failed';
  }
}

export function recurringSubscriptionView(row: RecurringSubscriptionRow) {
  const plan = getRecurringPlan(row.plan_key);
  const meta = metadataOf(row);
  const state = recurringState(row);
  return {
    id: row.id,
    provider: row.provider,
    planKey: row.plan_key,
    planLabel: plan?.label ?? row.plan_key,
    variant: row.variant,
    name: typeof meta.priceName === 'string' ? meta.priceName : plan?.label ?? row.plan_key,
    status: row.status,
    state,
    interval: row.interval_unit,
    amount: Number(row.amount),
    currency: row.currency,
    paidThrough: iso(row.current_period_end),
    nextBillingAt: row.status === 'active' ? iso(row.next_billing_at) : null,
    lastPaymentAt: iso(row.last_payment_at),
    paidPeriods: row.paid_periods,
    failedPayments: row.failed_payments,
    lastPaymentFailedAt: iso(row.last_payment_failed_at),
    cancelRequestedAt: iso(row.cancel_requested_at),
    cancelledAt: iso(row.cancelled_at),
    suspendedAt: iso(row.suspended_at),
    lapsedAt: iso(row.lapsed_at),
    statusReason: row.status_reason,
    canCancel: row.status === 'active' || row.status === 'suspended' || row.status === 'approval_pending',
    deliverableId: typeof meta.deliverableId === 'string' ? meta.deliverableId : null,
    industryCategory: typeof meta.industryCategory === 'string' ? meta.industryCategory : null,
    sourcePaymentId: typeof meta.sourcePaymentId === 'string' ? meta.sourcePaymentId : null,
    sourceDeliverableId: typeof meta.sourceDeliverableId === 'string' ? meta.sourceDeliverableId : null,
    paypalSubscriptionId: row.provider_subscription_id,
    createdAt: iso(row.created_at),
  };
}

export type RecurringSubscriptionView = ReturnType<typeof recurringSubscriptionView>;

type SaleInput = { saleId: string; amount: number; currency: string; paidAt: Date };

export class PayPalSubscriptionsService {
  private readonly notifications = new PaymentNotificationsService();
  private readonly productIds = new Map<string, string>();

  constructor(
    private readonly deps: RecurringBillingDeps,
    private readonly repo = new RecurringSubscriptionsRepository(),
  ) {}

  isEnabled(): boolean {
    return isPayPalConfigured() && config.paypal.subscriptionsEnabled;
  }

  // ========================
  // CHECKOUT
  // ========================

  async createSubscription(userId: string, input: CreateRecurringSubscriptionInput) {
    if (!isPayPalConfigured()) {
      throw new PaymentError('PayPal is not configured. Pay by bank transfer.');
    }
    if (!config.paypal.subscriptionsEnabled) {
      throw new AppError(
        'Automatic renewal is switched off right now. Pay this period with PayPal or by bank transfer.',
        409,
        'PAYPAL_SUBSCRIPTIONS_DISABLED',
      );
    }

    const byDeliverable = input.deliverableId ? findRecurringPlanForDeliverable(input.deliverableId) : null;
    const plan = byDeliverable?.plan ?? (input.planKey ? getRecurringPlan(input.planKey) : null);
    if (!plan || (input.deliverableId && !byDeliverable)) {
      throw new ValidationError('This plan cannot renew automatically. Pay it per period instead.');
    }
    const source = input.sourcePaymentId ? await this.resolvePurchaseSource(userId, plan, input.sourcePaymentId) : null;
    if (source && input.variant && input.variant !== source.variant) {
      throw new ValidationError(`That order includes ${plan.label} option "${source.variant}"`);
    }
    const variant = source?.variant ?? input.variant ?? byDeliverable?.variant ?? plan.defaultVariant;
    if (!plan.variants.includes(variant)) throw new ValidationError(`Unknown ${plan.label} option "${variant}"`);
    const interval: RecurringInterval = input.interval ?? 'MONTH';
    if (!plan.intervals.includes(interval)) throw new ValidationError(`${plan.label} does not renew every ${interval.toLowerCase()}`);
    const currency = normalizeBillingCurrency(input.currency ?? plan.currencies[0]);
    if (!plan.currencies.includes(currency)) throw new ValidationError(`${plan.label} is billed in ${plan.currencies.join(' or ')}`);

    const { buyer, meta: buyerMeta } = await this.deps.resolveBuyer(userId, input);
    const industryCategory = this.resolveIndustry(
      plan,
      byDeliverable?.baseId ?? null,
      byDeliverable?.lockedIndustry ?? source?.industryCategory ?? null,
      input.industryCategory,
    );

    // One live subscription per plan, or per purchase for plans started from a purchase (one Care plan per package).
    if (!plan.allowMultiple || source) {
      const { rows: live } = await this.repo.listLiveForUserPlan(userId, plan.key);
      const sourceId = source?.paymentId ?? null;
      if (live.some((row) => (metadataOf(row).sourcePaymentId ?? null) === sourceId)) {
        throw new AppError(
          source
            ? `That order already has a ${plan.label} subscription.`
            : `You already have a ${plan.label} subscription. Cancel it in Billing before starting another one.`,
          409,
          'SUBSCRIPTION_ALREADY_ACTIVE',
        );
      }
    }

    const priceInput: RecurringPriceInput = {
      variant,
      interval,
      currency,
      buyerCountry: buyer.buyerCountry ?? null,
      industryCategory,
    };
    let intake: Record<string, unknown> = {};
    try {
      if (plan.checkoutIntake) {
        intake = await plan.checkoutIntake({ userId, deliverableId: byDeliverable?.baseId ?? null, fields: input.intake ?? {} });
      }
    } catch (err) {
      if (err instanceof RecurringPlanError) throw new ValidationError(err.message);
      throw err;
    }
    let price: RecurringPrice;
    let periodPaymentMetadata: Record<string, unknown>;
    try {
      price = plan.price(priceInput);
      periodPaymentMetadata = {
        ...plan.periodPaymentMetadata(priceInput),
        ...intake,
        ...(source ? { sourcePaymentId: source.paymentId, sourceDeliverableId: source.deliverableId } : {}),
      };
    } catch (err) {
      if (err instanceof RecurringPlanError) throw new PaymentError(err.message);
      throw err;
    }
    if (!(price.amount > 0)) throw new PaymentError(`No price for ${plan.label}`);

    const { rows } = await this.repo.insertSubscription({
      userId,
      planKey: plan.key,
      variant,
      interval,
      amount: price.amount,
      currency: price.currency,
      metadata: {
        priceName: price.name,
        periodPaymentMetadata,
        buyerMeta,
        buyerCountry: buyer.buyerCountry ?? null,
        ...(industryCategory ? { industryCategory } : {}),
        ...(byDeliverable ? { deliverableId: byDeliverable.baseId } : {}),
        ...(source ? { sourcePaymentId: source.paymentId, sourceDeliverableId: source.deliverableId } : {}),
        paypalMode: payPalMode(),
      },
    });
    const local = rows[0];

    let paypalSubscription: PayPalSubscription;
    let billingPlan: PayPalBillingPlanRow;
    try {
      billingPlan = await this.ensureBillingPlan(plan, variant, interval, price);
      paypalSubscription = await getPayPalClient().createSubscription({
        planId: billingPlan.paypal_plan_id,
        subscriptionId: local.id,
        brandName: config.app.brandName?.trim() || DEFAULT_BRAND_NAME,
        returnUrl: this.deps.webAppUrl(`/dashboard/billing/paypal/subscription?local=${local.id}`),
        cancelUrl: this.deps.webAppUrl('/dashboard/billing/cancel?provider=paypal'),
      });
    } catch (err) {
      await this.repo.markCreateFailed(local.id, err instanceof Error ? err.message : String(err)).catch(() => undefined);
      throw this.deps.checkoutError(err);
    }
    const approveUrl = payPalSubscriptionApproveUrl(paypalSubscription);
    if (!paypalSubscription?.id || !approveUrl) {
      await this.repo.markCreateFailed(local.id, 'PayPal returned no approval link');
      throw new PaymentError('PayPal checkout is unavailable right now. Please try again or pay by bank transfer.');
    }
    await this.repo.setProviderIds(local.id, paypalSubscription.id, billingPlan.paypal_plan_id);
    this.deps.rememberBuyer(userId, buyer, input);
    logger.info('PayPal subscription created', {
      subscriptionId: local.id,
      paypalSubscriptionId: paypalSubscription.id,
      planKey: plan.key,
      variant,
      amount: price.amount,
      currency: price.currency,
    });
    return {
      subscriptionId: local.id,
      paypalSubscriptionId: paypalSubscription.id,
      approveUrl,
      planKey: plan.key,
      variant,
      interval,
      name: price.name,
      amount: price.amount,
      currency: price.currency,
    };
  }

  private async resolvePurchaseSource(userId: string, plan: RecurringPlanDefinition, paymentId: string) {
    if (!plan.startFromPurchase) throw new ValidationError(`${plan.label} cannot be started for an order`);
    if (!UUID_RE.test(paymentId)) throw new ValidationError('Unknown order');
    const { rows } = await this.repo.getUserPayment(userId, paymentId);
    const payment = rows[0];
    if (!payment) throw new NotFoundError('Order');
    if (payment.status !== 'completed') throw new ValidationError('That order is not paid yet');
    if (payment.provider === 'stripe') {
      throw new AppError(`${plan.label} for that order is already billed monthly by card.`, 409, 'SUBSCRIPTION_ALREADY_ACTIVE');
    }
    const meta = payment.metadata ?? {};
    const resolved = plan.startFromPurchase.resolve(meta);
    if (!resolved || !plan.variants.includes(resolved.variant)) {
      throw new ValidationError(`That order does not include ${plan.label}`);
    }
    return {
      paymentId: payment.id,
      deliverableId: typeof meta.deliverableId === 'string' ? meta.deliverableId : null,
      ...resolved,
    };
  }

  /** Paid one-time orders that recorded a plan (e.g. a Care tier) and have no live subscription for it yet. */
  async listStartableFromPurchases(userId: string) {
    if (!this.isEnabled()) return [];
    const out: Array<{
      planKey: string;
      planLabel: string;
      variant: string;
      sourcePaymentId: string;
      sourceDeliverableId: string | null;
      purchasedAt: string | null;
      name: string;
      amount: number;
      currency: string;
      interval: RecurringInterval;
    }> = [];
    for (const plan of listRecurringPlans()) {
      if (!plan.startFromPurchase) continue;
      const [{ rows: payments }, { rows: live }] = await Promise.all([
        this.repo.listSourcePayments(userId, plan.startFromPurchase.metadataKey),
        this.repo.listLiveForUserPlan(userId, plan.key),
      ]);
      const covered = new Set(live.map((row) => metadataOf(row).sourcePaymentId).filter(Boolean));
      for (const payment of payments) {
        if (payment.provider === 'stripe' || covered.has(payment.id)) continue;
        const meta = payment.metadata ?? {};
        const resolved = plan.startFromPurchase.resolve(meta);
        if (!resolved || !plan.variants.includes(resolved.variant)) continue;
        const interval = plan.intervals[0];
        try {
          const price = plan.price({
            variant: resolved.variant,
            interval,
            currency: plan.currencies[0],
            buyerCountry: null,
            industryCategory: resolved.industryCategory,
          });
          out.push({
            planKey: plan.key,
            planLabel: plan.label,
            variant: resolved.variant,
            sourcePaymentId: payment.id,
            sourceDeliverableId: typeof meta.deliverableId === 'string' ? meta.deliverableId : null,
            purchasedAt: iso(payment.created_at),
            name: price.name,
            amount: price.amount,
            currency: price.currency,
            interval,
          });
        } catch (err) {
          if (!(err instanceof RecurringPlanError)) throw err;
        }
      }
    }
    return out;
  }

  private resolveIndustry(
    plan: RecurringPlanDefinition,
    deliverableId: string | null,
    locked: string | null,
    requested?: string,
  ): string | null {
    if (locked) return locked;
    const wanted = requested?.trim();
    if (!wanted && plan.industry === 'optional') return null;
    const resolved = resolveCheckoutIndustry({ deliverableIds: [deliverableId], requested: wanted });
    if (!resolved.ok) throw new AppError(resolved.message, 400, resolved.code.toUpperCase());
    return resolved.industryCategory;
  }

  /** PayPal product + plan for this price point, created on first use and stored per PayPal mode. */
  async ensureBillingPlan(
    plan: RecurringPlanDefinition,
    variant: string,
    interval: RecurringInterval,
    price: RecurringPrice,
  ): Promise<PayPalBillingPlanRow> {
    const key = { mode: payPalMode(), planKey: plan.key, variant, interval, currency: price.currency, amount: price.amount };
    const { rows: existing } = await this.repo.findBillingPlan(key);
    if (existing[0]) return existing[0];

    const productId = await this.ensureProduct(plan);
    const created = await getPayPalClient().createPlan({
      productId,
      name: price.name,
      description: `${plan.label}: renews every ${interval.toLowerCase()} until cancelled`,
      amount: price.amount,
      currency: price.currency,
      intervalUnit: interval,
      paymentFailureThreshold: PAYPAL_PAYMENT_FAILURE_THRESHOLD,
      requestId: `plan-${key.mode}-${plan.key}-${variant}-${interval}-${price.currency}-${cents(price.amount)}`,
    });
    const { rows: inserted } = await this.repo.insertBillingPlan({ ...key, productId, planId: created.id });
    if (inserted[0]) {
      logger.info('PayPal billing plan created', { ...key, paypalPlanId: created.id });
      return inserted[0];
    }
    const { rows: again } = await this.repo.findBillingPlan(key);
    if (!again[0]) throw new PaymentError('PayPal plan could not be stored');
    return again[0];
  }

  private async ensureProduct(plan: RecurringPlanDefinition): Promise<string> {
    const id = payPalProductId(plan.key);
    const cacheKey = `${payPalMode()}|${id}`;
    if (this.productIds.has(cacheKey)) return id;
    const client = getPayPalClient();
    try {
      await client.getProduct(id);
    } catch (err) {
      if (!(err instanceof PayPalApiError && (err.status === 404 || err.issue === 'RESOURCE_NOT_FOUND'))) throw err;
      await client.createProduct({ id, name: `${config.app.brandName?.trim() || DEFAULT_BRAND_NAME} ${plan.label}`, description: plan.label });
      logger.info('PayPal catalog product created', { productId: id, planKey: plan.key });
    }
    this.productIds.set(cacheKey, id);
    return id;
  }

  /** Admin: create the PayPal product and plan for every list price (no country index, no industry). */
  async syncCatalogPlans() {
    if (!isPayPalConfigured()) throw new PaymentError('PayPal is not configured');
    const results: Array<{
      planKey: string;
      variant: string;
      interval: RecurringInterval;
      currency: BillingCurrency;
      amount: number | null;
      paypalPlanId: string | null;
      error?: string;
    }> = [];
    for (const plan of listRecurringPlans()) {
      for (const variant of plan.variants) {
        for (const interval of plan.intervals) {
          for (const currency of plan.currencies) {
            const input: RecurringPriceInput = { variant, interval, currency, buyerCountry: null, industryCategory: null };
            try {
              const price = plan.price(input);
              const row = await this.ensureBillingPlan(plan, variant, interval, price);
              results.push({ planKey: plan.key, variant, interval, currency, amount: price.amount, paypalPlanId: row.paypal_plan_id });
            } catch (err) {
              results.push({
                planKey: plan.key,
                variant,
                interval,
                currency,
                amount: null,
                paypalPlanId: null,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }
        }
      }
    }
    return { mode: payPalMode(), plans: results };
  }

  async listBillingPlans() {
    const { rows } = await this.repo.listBillingPlans(payPalMode());
    return rows.map((r) => ({
      planKey: r.plan_key,
      variant: r.variant,
      interval: r.interval_unit,
      currency: r.currency,
      amount: Number(r.amount),
      paypalProductId: r.paypal_product_id,
      paypalPlanId: r.paypal_plan_id,
      createdAt: iso(r.created_at),
    }));
  }

  // ========================
  // PORTAL / ADMIN
  // ========================

  /** Buyer came back from PayPal (`subscription_id`): read the state from PayPal and record payments already made. */
  async confirmReturn(userId: string, paypalSubscriptionId: string) {
    const { rows } = await this.repo.getByProviderId(paypalSubscriptionId);
    if (!rows[0] || rows[0].user_id !== userId) throw new NotFoundError('Subscription');
    return this.syncRow(rows[0]);
  }

  async listForUser(userId: string): Promise<RecurringSubscriptionView[]> {
    const { rows } = await this.repo.listForUser(userId);
    return rows.map(recurringSubscriptionView);
  }

  async adminList(filters: { status?: string; planKey?: string; page: number; limit: number }) {
    const [count, list] = await this.repo.adminList({
      status: filters.status,
      planKey: filters.planKey,
      limit: filters.limit,
      offset: (filters.page - 1) * filters.limit,
    });
    return {
      rows: list.rows.map((r) => ({ ...recurringSubscriptionView(r), userId: r.user_id, userEmail: r.user_email, userName: r.user_name })),
      total: parseInt(count.rows[0]?.count ?? '0', 10),
    };
  }

  async adminSync(subscriptionId: string) {
    return this.syncRow(await this.requireRow(subscriptionId));
  }

  async cancelForUser(userId: string, subscriptionId: string, reason?: string) {
    const row = await this.requireRow(subscriptionId);
    if (row.user_id !== userId) throw new NotFoundError('Subscription');
    return this.cancelRow(row, reason?.trim() || 'Cancelled by the client in the portal', 'client');
  }

  async cancelByAdmin(subscriptionId: string, adminId: string, reason?: string) {
    const row = await this.requireRow(subscriptionId);
    return this.cancelRow(row, reason?.trim() || 'Cancelled by Omni', `admin:${adminId}`);
  }

  private async requireRow(id: string): Promise<RecurringSubscriptionRow> {
    if (!UUID_RE.test(id)) throw new NotFoundError('Subscription');
    const { rows } = await this.repo.getById(id);
    if (!rows[0]) throw new NotFoundError('Subscription');
    return rows[0];
  }

  /**
   * Stops renewals at PayPal. The paid period stays usable; the plan's lapse hook runs after it ends (+ grace).
   */
  private async cancelRow(row: RecurringSubscriptionRow, reason: string, actor: string) {
    if (TERMINAL.has(row.status)) return recurringSubscriptionView(row);
    if (row.provider_subscription_id && row.status !== 'approval_pending') {
      try {
        await getPayPalClient().cancelSubscription(row.provider_subscription_id, reason);
      } catch (err) {
        if (err instanceof PayPalApiError && err.issue === 'SUBSCRIPTION_STATUS_INVALID') {
          return this.syncRow(row);
        }
        throw this.deps.checkoutError(err);
      }
    }
    const now = new Date();
    const { rows } = await this.repo.updateState(row.id, {
      status: 'cancelled',
      cancel_requested_at: now,
      cancelled_at: now,
      status_reason: `${reason} (${actor})`.slice(0, 500),
    });
    const updated = rows[0] ?? row;
    logger.info('PayPal subscription cancelled', { subscriptionId: row.id, actor });
    await this.emit('cancelled', updated);
    return recurringSubscriptionView(updated);
  }

  /** Authoritative refresh from PayPal: status, next billing, and every completed renewal not recorded yet. */
  private async syncRow(row: RecurringSubscriptionRow) {
    if (!row.provider_subscription_id) return { subscription: recurringSubscriptionView(row), recordedPayments: 0 };
    const client = getPayPalClient();
    let current = row;
    try {
      const remote = await client.getSubscription(row.provider_subscription_id);
      current = await this.applySnapshot(row, remote);
    } catch (err) {
      throw this.deps.checkoutError(err);
    }
    let recorded = 0;
    if (current.status !== 'approval_pending') {
      const since = new Date((toDate(row.created_at) ?? new Date()).getTime() - 86_400_000);
      const transactions = await client
        .listSubscriptionTransactions(row.provider_subscription_id, since, new Date())
        .catch((err: unknown) => {
          logger.warn('PayPal subscription transactions unavailable', {
            subscriptionId: row.id,
            error: err instanceof Error ? err.message : String(err),
          });
          return [];
        });
      for (const tx of transactions) {
        if (String(tx.status).toUpperCase() !== 'COMPLETED' || !tx.id) continue;
        const gross = tx.amount_with_breakdown?.gross_amount;
        const done = await this.recordSale(current, {
          saleId: tx.id,
          amount: Number(gross?.value ?? current.amount),
          currency: String(gross?.currency_code ?? current.currency).toUpperCase(),
          paidAt: toDate(tx.time) ?? new Date(),
        });
        if (done) recorded += 1;
      }
      if (recorded) current = (await this.repo.getById(row.id)).rows[0] ?? current;
    }
    return { subscription: recurringSubscriptionView(current), recordedPayments: recorded };
  }

  // ========================
  // WEBHOOKS
  // ========================

  /** Returns false for events that are not about a PayPal subscription (the caller handles or ignores them). */
  async handleWebhook(eventType: string, resource: Record<string, unknown>): Promise<boolean> {
    switch (eventType) {
      case 'BILLING.SUBSCRIPTION.ACTIVATED':
      case 'BILLING.SUBSCRIPTION.CANCELLED':
      case 'BILLING.SUBSCRIPTION.SUSPENDED':
      case 'BILLING.SUBSCRIPTION.EXPIRED':
      case 'BILLING.SUBSCRIPTION.UPDATED':
        await this.onSubscriptionEvent(resource as unknown as PayPalSubscription, false);
        return true;
      case 'BILLING.SUBSCRIPTION.PAYMENT.FAILED':
        await this.onSubscriptionEvent(resource as unknown as PayPalSubscription, true);
        return true;
      case 'PAYMENT.SALE.COMPLETED':
        return this.onSaleCompleted(resource);
      case 'PAYMENT.SALE.REFUNDED':
      case 'PAYMENT.SALE.REVERSED':
        return this.onSaleRefunded(resource);
      default:
        return false;
    }
  }

  private async findRow(paypalSubscriptionId?: string | null, customId?: string | null): Promise<RecurringSubscriptionRow | null> {
    if (paypalSubscriptionId) {
      const { rows } = await this.repo.getByProviderId(paypalSubscriptionId);
      if (rows[0]) return rows[0];
    }
    if (customId && UUID_RE.test(customId)) {
      const { rows } = await this.repo.getById(customId);
      if (rows[0] && (!rows[0].provider_subscription_id || rows[0].provider_subscription_id === paypalSubscriptionId)) {
        if (paypalSubscriptionId && !rows[0].provider_subscription_id) {
          await this.repo.setProviderIds(rows[0].id, paypalSubscriptionId, rows[0].provider_plan_id ?? '');
          rows[0].provider_subscription_id = paypalSubscriptionId;
        }
        return rows[0];
      }
    }
    return null;
  }

  /**
   * Webhooks can arrive late or out of order, so the event only says which subscription changed; the state
   * applied is PayPal's current one (GET), which also makes a repeated delivery a no-op.
   */
  private async onSubscriptionEvent(event: PayPalSubscription, paymentFailed: boolean): Promise<void> {
    const row = await this.findRow(event.id, event.custom_id);
    if (!row) {
      logger.info('PayPal subscription event has no local subscription', { paypalSubscriptionId: event.id });
      return;
    }
    const remote = await getPayPalClient().getSubscription(row.provider_subscription_id ?? event.id);
    const updated = await this.applySnapshot(row, remote);
    if (paymentFailed) {
      const failedAt = toDate(remote.billing_info?.last_failed_payment?.time) ?? new Date();
      const { rows } = await this.repo.updateState(updated.id, {
        failed_payments: Math.max(remote.billing_info?.failed_payments_count ?? 0, updated.failed_payments + 1),
        last_payment_failed_at: failedAt,
      });
      await this.emit('payment_failed', rows[0] ?? updated);
    }
  }

  private async applySnapshot(row: RecurringSubscriptionRow, remote: PayPalSubscription): Promise<RecurringSubscriptionRow> {
    const next = PAYPAL_STATUS[String(remote.status ?? '').toUpperCase()];
    if (!next) {
      logger.warn('PayPal subscription in unknown state', { subscriptionId: row.id, status: remote.status });
      return row;
    }
    // A cancelled/expired subscription never renews again, whatever a stale snapshot says.
    const status: RecurringSubscriptionStatus = TERMINAL.has(row.status) ? row.status : next;
    const now = new Date();
    const patch: RecurringStatePatch = {
      status,
      next_billing_at: toDate(remote.billing_info?.next_billing_time),
    };
    if (typeof remote.billing_info?.failed_payments_count === 'number') {
      patch.failed_payments = remote.billing_info.failed_payments_count;
    }
    const events: RecurringLifecycleEventType[] = [];
    if (status !== row.status) {
      if (status === 'active') {
        if (row.status === 'suspended') {
          events.push('reactivated');
          patch.suspended_at = null;
          patch.lapsed_at = null;
        } else {
          events.push('activated');
        }
      } else if (status === 'suspended') {
        events.push('suspended');
        patch.suspended_at = toDate(remote.status_update_time) ?? now;
        patch.status_reason = 'PayPal suspended the subscription after failed payments';
      } else if (status === 'cancelled') {
        events.push('cancelled');
        patch.cancelled_at = toDate(remote.status_update_time) ?? now;
        patch.status_reason = row.status_reason ?? 'Cancelled in PayPal';
      } else if (status === 'expired') {
        events.push('expired');
        patch.status_reason = 'PayPal subscription expired';
      }
    }
    const { rows } = await this.repo.updateState(row.id, patch);
    const updated = rows[0] ?? row;
    for (const type of events) await this.emit(type, updated);
    return updated;
  }

  private async onSaleCompleted(resource: Record<string, unknown>): Promise<boolean> {
    const sale = resource as {
      id?: string;
      state?: string;
      billing_agreement_id?: string;
      custom?: string;
      custom_id?: string;
      amount?: { total?: string; currency?: string };
      create_time?: string;
      update_time?: string;
    };
    if (!sale.billing_agreement_id || !sale.id) return false;
    const row = await this.findRow(sale.billing_agreement_id, sale.custom_id ?? sale.custom ?? null);
    if (!row) {
      logger.info('PayPal subscription sale has no local subscription', {
        saleId: sale.id,
        paypalSubscriptionId: sale.billing_agreement_id,
      });
      return true;
    }
    if (String(sale.state ?? 'completed').toLowerCase() !== 'completed') {
      logger.info('PayPal subscription sale not completed', { saleId: sale.id, state: sale.state });
      return true;
    }
    await this.recordSale(row, {
      saleId: sale.id,
      amount: Number(sale.amount?.total ?? row.amount),
      currency: String(sale.amount?.currency ?? row.currency).toUpperCase(),
      paidAt: toDate(sale.update_time) ?? toDate(sale.create_time) ?? new Date(),
    });
    return true;
  }

  /**
   * One paid period: a `payments` row per PayPal sale, confirmed like any other payment (invoice + delivery),
   * then the subscription's paid-through date moves forward. Every step is idempotent per sale id.
   * Returns true when this call recorded the period.
   */
  private async recordSale(row: RecurringSubscriptionRow, sale: SaleInput): Promise<boolean> {
    const meta = metadataOf(row);
    let { rows: existing } = await this.repo.getPeriodPaymentBySaleId(sale.saleId);
    if (!existing[0]) {
      const expected = `${cents(row.amount)} ${String(row.currency).toUpperCase()}`;
      const received = `${cents(sale.amount)} ${sale.currency}`;
      const mismatch = expected !== received;
      const periodMeta = (meta.periodPaymentMetadata as Record<string, unknown>) ?? {};
      const buyerMeta = (meta.buyerMeta as Record<string, unknown>) ?? {};
      const deliver = await this.shouldDeliverPeriod(row, sale.saleId, meta);
      const { rows: inserted } = await this.repo.insertPeriodPayment({
        userId: row.user_id,
        saleId: sale.saleId,
        amount: sale.amount,
        currency: sale.currency,
        description: `PayPal subscription — ${typeof meta.priceName === 'string' ? meta.priceName : row.plan_key}`,
        metadata: {
          ...periodMeta,
          ...buyerMeta,
          reference: this.deps.newReference(row.user_id),
          recurringSubscriptionId: row.id,
          recurringPlanKey: row.plan_key,
          recurringVariant: row.variant,
          paypalSubscriptionId: row.provider_subscription_id,
          paypalSaleId: sale.saleId,
          paypalCaptureId: sale.saleId,
          paypalPaidAt: sale.paidAt.toISOString(),
          paypalMode: payPalMode(),
          ...(mismatch ? { paypalAmountMismatch: { expected, received } } : {}),
          ...(deliver ? {} : { recurringSkipDelivery: true }),
        },
      });
      if (mismatch) {
        logger.warn('PayPal subscription sale amount differs from the plan', { subscriptionId: row.id, saleId: sale.saleId, expected, received });
        this.notifyAdmin([`Iznos PayPal pretplate se razlikuje: očekivano ${expected}, naplaćeno ${received}`, `Sale: ${sale.saleId}`], row);
      }
      if (!inserted[0]) existing = (await this.repo.getPeriodPaymentBySaleId(sale.saleId)).rows;
      else existing = [{ id: inserted[0].id, status: 'pending', user_id: row.user_id, amount: sale.amount, metadata: {} }];
    }
    const payment = existing[0];
    if (!payment) throw new PaymentError(`PayPal sale ${sale.saleId} could not be recorded`);
    if (payment.status === 'pending' || payment.status === 'processing') {
      try {
        await this.deps.confirmPayment(payment.id);
      } catch (err) {
        if (!(err instanceof PaymentError && err.message.includes('already confirmed'))) throw err;
      }
    } else if (payment.status !== 'completed') {
      logger.warn('PayPal subscription sale maps to a settled payment', { paymentId: payment.id, status: payment.status });
      return false;
    }

    const { rows: paid } = await this.repo.recordPeriodPaid(
      row.id,
      payment.id,
      sale.paidAt,
      addInterval(sale.paidAt, row.interval_unit),
    );
    const updated = paid[0];
    if (!updated) return false;
    logger.info('PayPal subscription period paid', { subscriptionId: row.id, paymentId: payment.id, saleId: sale.saleId });
    if (updated.prev_status === 'suspended' || (updated.prev_lapsed_at && updated.status === 'active')) {
      await this.emit('reactivated', updated);
    } else if (updated.prev_status === 'approval_pending') {
      await this.emit('activated', updated);
    }
    await this.emit('payment_completed', updated, payment.id);
    return true;
  }

  private async shouldDeliverPeriod(row: RecurringSubscriptionRow, saleId: string, meta: Record<string, unknown>): Promise<boolean> {
    const plan = getRecurringPlan(row.plan_key);
    if (!plan?.deliverPeriod) return true;
    const firstPeriod = !(await this.repo.hasEarlierPeriodPayment(row.id, saleId));
    return plan.deliverPeriod({ userId: row.user_id, subscriptionId: row.id, firstPeriod, metadata: meta });
  }

  private async onSaleRefunded(resource: Record<string, unknown>): Promise<boolean> {
    const refund = resource as {
      id?: string;
      sale_id?: string;
      amount?: { total?: string };
      total_refunded_amount?: { value?: string };
      parent_payment?: string;
    };
    const saleId = refund.sale_id ?? null;
    if (!saleId) return false;
    const { rows } = await this.repo.getPeriodPaymentBySaleId(saleId);
    const payment = rows[0];
    if (!payment) return false;
    const total = Number(refund.total_refunded_amount?.value ?? refund.amount?.total ?? 0);
    const refundedAmount = Number.isFinite(total) ? Math.abs(total) : 0;
    const fully = Math.round(refundedAmount * 100) >= cents(payment.amount);
    await this.deps.markRefunded(payment.id, refundedAmount, fully);
    logger.info('PayPal subscription sale refunded', { paymentId: payment.id, saleId, fully, refundedAmount });
    return true;
  }

  // ========================
  // LAPSE
  // ========================

  /** Runs each plan's lapse hook once the paid period plus `PAYPAL_SUBSCRIPTION_GRACE_DAYS` is over. */
  async sweepLapses(now: Date = new Date()): Promise<{ lapsed: number }> {
    const { rows } = await this.repo.listLapseDue(Math.floor(config.paypal.subscriptionGraceDays), now);
    let lapsed = 0;
    for (const candidate of rows) {
      const { rows: claimed } = await this.repo.claimLapse(candidate.id);
      if (!claimed[0]) continue;
      lapsed += 1;
      logger.info('PayPal subscription lapsed', { subscriptionId: candidate.id, planKey: candidate.plan_key });
      await this.emit('lapsed', claimed[0]);
    }
    return { lapsed };
  }

  // ========================
  // LIFECYCLE
  // ========================

  private async emit(type: RecurringLifecycleEventType, row: RecurringSubscriptionRow, paymentId?: string): Promise<void> {
    const plan = getRecurringPlan(row.plan_key);
    const event: RecurringLifecycleEvent = {
      type,
      subscriptionId: row.id,
      userId: row.user_id,
      planKey: row.plan_key,
      variant: row.variant,
      ...(paymentId ? { paymentId } : {}),
      paidThrough: iso(row.current_period_end),
      metadata: metadataOf(row),
    };
    try {
      await this.builtInReaction(plan, row, type);
    } catch (err) {
      logger.warn('Subscription state sync failed', { subscriptionId: row.id, type, error: err instanceof Error ? err.message : String(err) });
    }
    this.notify(plan, row, type);
    if (!plan?.onLifecycle) return;
    try {
      await plan.onLifecycle(event);
    } catch (err) {
      logger.error('Recurring plan lifecycle hook failed', {
        subscriptionId: row.id,
        planKey: row.plan_key,
        type,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /** SaaS plans: the `subscriptions` row the portal and plan limits read follows the PayPal subscription. */
  private async builtInReaction(plan: RecurringPlanDefinition | null, row: RecurringSubscriptionRow, type: RecurringLifecycleEventType) {
    if (plan?.purchaseType !== 'platform_plan' || !row.local_subscription_id) return;
    if (type === 'suspended') await this.repo.setLocalSubscriptionStatus(row.local_subscription_id, 'past_due');
    else if (type === 'reactivated') await this.repo.setLocalSubscriptionStatus(row.local_subscription_id, 'active');
    else if (type === 'lapsed') await this.repo.setLocalSubscriptionStatus(row.local_subscription_id, 'canceled');
  }

  private notify(plan: RecurringPlanDefinition | null, row: RecurringSubscriptionRow, type: RecurringLifecycleEventType): void {
    const label = plan?.label ?? row.plan_key;
    const paidThrough = toDate(row.current_period_end)?.toISOString().slice(0, 10) ?? null;
    const client: Partial<Record<RecurringLifecycleEventType, { title: string; message: string }>> = {
      payment_failed: {
        title: 'PayPal payment failed',
        message: `PayPal could not collect the ${label} renewal. PayPal retries automatically; update the card or balance in your PayPal account to avoid suspension.`,
      },
      suspended: {
        title: 'Subscription suspended',
        message: `PayPal suspended your ${label} subscription after failed payments. Pay this period from Billing (PayPal or bank transfer) to keep the service running.`,
      },
      cancelled: {
        title: 'Subscription cancelled',
        message: `Your ${label} subscription will not renew.${paidThrough ? ` The service stays active until ${paidThrough}.` : ''}`,
      },
      lapsed: {
        title: 'Subscription ended',
        message: `Your ${label} subscription has ended. Start it again from Billing at any time.`,
      },
    };
    const note = client[type];
    if (note) {
      void this.notifications
        .createInAppPaymentNotification(row.user_id, 'payment_pending', note.title, note.message, {
          recurringSubscriptionId: row.id,
          planKey: row.plan_key,
          event: type,
        })
        .catch(() => undefined);
    }
    if (type === 'payment_failed' || type === 'suspended' || type === 'cancelled' || type === 'lapsed') {
      this.notifyAdmin([`Događaj: ${type}`, `Plan: ${label} (${row.variant})`, paidThrough ? `Plaćeno do: ${paidThrough}` : ''], row);
    }
  }

  private notifyAdmin(lines: string[], row: RecurringSubscriptionRow): void {
    void adminOpsNotifier
      .notify('subscription_alert', [...lines, `Pretplata: ${row.id}`, `Korisnik: ${row.user_id}`])
      .catch(() => undefined);
  }
}
