import type { PoolClient } from 'pg';
import { query } from '../../../database/connection';

export type RecurringSubscriptionStatus =
  | 'approval_pending'
  | 'active'
  | 'suspended'
  | 'cancelled'
  | 'expired'
  | 'failed';

export type RecurringSubscriptionRow = {
  id: string;
  user_id: string;
  plan_key: string;
  variant: string;
  provider: 'paypal';
  provider_subscription_id: string | null;
  provider_plan_id: string | null;
  status: RecurringSubscriptionStatus;
  interval_unit: 'MONTH' | 'YEAR';
  amount: string | number;
  currency: string;
  local_subscription_id: string | null;
  current_period_start: Date | string | null;
  current_period_end: Date | string | null;
  next_billing_at: Date | string | null;
  last_payment_at: Date | string | null;
  paid_periods: number;
  failed_payments: number;
  last_payment_failed_at: Date | string | null;
  cancel_requested_at: Date | string | null;
  cancelled_at: Date | string | null;
  suspended_at: Date | string | null;
  lapsed_at: Date | string | null;
  status_reason: string | null;
  metadata: Record<string, unknown>;
  created_at: Date | string;
  updated_at: Date | string;
};

export type AdminRecurringSubscriptionRow = RecurringSubscriptionRow & { user_email: string | null; user_name: string | null };

export type PayPalBillingPlanRow = {
  id: string;
  paypal_mode: string;
  plan_key: string;
  variant: string;
  interval_unit: 'MONTH' | 'YEAR';
  currency: string;
  amount: string | number;
  paypal_product_id: string;
  paypal_plan_id: string;
  created_at: Date | string;
};

export type BillingPlanKey = {
  mode: string;
  planKey: string;
  variant: string;
  interval: 'MONTH' | 'YEAR';
  currency: string;
  amount: number;
};

/** Columns a PayPal event or a cancel may change (whitelist for `updateState`). */
export type RecurringStatePatch = Partial<{
  status: RecurringSubscriptionStatus;
  status_reason: string | null;
  next_billing_at: Date | null;
  failed_payments: number;
  last_payment_failed_at: Date | null;
  cancel_requested_at: Date | null;
  cancelled_at: Date | null;
  suspended_at: Date | null;
  lapsed_at: Date | null;
}>;

const STATE_COLUMNS: ReadonlyArray<keyof RecurringStatePatch> = [
  'status',
  'status_reason',
  'next_billing_at',
  'failed_payments',
  'last_payment_failed_at',
  'cancel_requested_at',
  'cancelled_at',
  'suspended_at',
  'lapsed_at',
];

export class RecurringSubscriptionsRepository {
  findBillingPlan(key: BillingPlanKey) {
    return query<PayPalBillingPlanRow>(
      `SELECT * FROM paypal_billing_plans
       WHERE paypal_mode = $1 AND plan_key = $2 AND variant = $3 AND interval_unit = $4 AND currency = $5 AND amount = $6
       LIMIT 1`,
      [key.mode, key.planKey, key.variant, key.interval, key.currency, key.amount],
    );
  }

  /** Concurrent checkouts may create the same price point; the loser keeps the stored row. */
  insertBillingPlan(key: BillingPlanKey & { productId: string; planId: string }) {
    return query<PayPalBillingPlanRow>(
      `INSERT INTO paypal_billing_plans
         (paypal_mode, plan_key, variant, interval_unit, currency, amount, paypal_product_id, paypal_plan_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT DO NOTHING
       RETURNING *`,
      [key.mode, key.planKey, key.variant, key.interval, key.currency, key.amount, key.productId, key.planId],
    );
  }

  listBillingPlans(mode: string) {
    return query<PayPalBillingPlanRow>(
      `SELECT * FROM paypal_billing_plans WHERE paypal_mode = $1 ORDER BY plan_key, variant, interval_unit, currency, amount`,
      [mode],
    );
  }

  insertSubscription(params: {
    userId: string;
    planKey: string;
    variant: string;
    interval: 'MONTH' | 'YEAR';
    amount: number;
    currency: string;
    metadata: Record<string, unknown>;
  }) {
    return query<RecurringSubscriptionRow>(
      `INSERT INTO recurring_subscriptions (user_id, plan_key, variant, interval_unit, amount, currency, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING *`,
      [
        params.userId,
        params.planKey,
        params.variant,
        params.interval,
        params.amount,
        params.currency,
        JSON.stringify(params.metadata),
      ],
    );
  }

  setProviderIds(id: string, providerSubscriptionId: string, providerPlanId: string) {
    return query(
      `UPDATE recurring_subscriptions
       SET provider_subscription_id = $2, provider_plan_id = $3, updated_at = NOW()
       WHERE id = $1`,
      [id, providerSubscriptionId, providerPlanId],
    );
  }

  /** PayPal refused the subscription before the buyer approved it. */
  markCreateFailed(id: string, reason: string) {
    return query(
      `UPDATE recurring_subscriptions
       SET status = 'failed', status_reason = $2, updated_at = NOW()
       WHERE id = $1 AND status = 'approval_pending'`,
      [id, reason.slice(0, 500)],
    );
  }

  getById(id: string) {
    return query<RecurringSubscriptionRow>(`SELECT * FROM recurring_subscriptions WHERE id = $1`, [id]);
  }

  getByProviderId(providerSubscriptionId: string) {
    return query<RecurringSubscriptionRow>(
      `SELECT * FROM recurring_subscriptions WHERE provider = 'paypal' AND provider_subscription_id = $1`,
      [providerSubscriptionId],
    );
  }

  /** Subscriptions that still bill or may bill again (cancel or let lapse before a second one of the same plan). */
  listLiveForUserPlan(userId: string, planKey: string) {
    return query<RecurringSubscriptionRow>(
      `SELECT * FROM recurring_subscriptions
       WHERE user_id = $1 AND plan_key = $2 AND status IN ('active', 'suspended')
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId, planKey],
    );
  }

  listForUser(userId: string) {
    return query<RecurringSubscriptionRow>(
      `SELECT * FROM recurring_subscriptions
       WHERE user_id = $1 AND (status <> 'approval_pending' OR created_at > NOW() - INTERVAL '1 day')
         AND status <> 'failed'
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId],
    );
  }

  adminList(filters: { status?: string; planKey?: string; limit: number; offset: number }) {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filters.status) {
      params.push(filters.status);
      where.push(`rs.status = $${params.length}`);
    }
    if (filters.planKey) {
      params.push(filters.planKey);
      where.push(`rs.plan_key = $${params.length}`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    params.push(filters.limit, filters.offset);
    return Promise.all([
      query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM recurring_subscriptions rs ${clause}`,
        params.slice(0, params.length - 2),
      ),
      query<AdminRecurringSubscriptionRow>(
        `SELECT rs.*, u.email AS user_email, u.name AS user_name
         FROM recurring_subscriptions rs
         LEFT JOIN users u ON u.id = rs.user_id
         ${clause}
         ORDER BY rs.updated_at DESC
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      ),
    ]);
  }

  updateState(id: string, patch: RecurringStatePatch) {
    const sets: string[] = [];
    const params: unknown[] = [id];
    for (const col of STATE_COLUMNS) {
      if (!(col in patch)) continue;
      params.push(patch[col] ?? null);
      sets.push(`${col} = $${params.length}`);
    }
    if (!sets.length) return Promise.resolve({ rows: [], rowCount: 0 });
    return query<RecurringSubscriptionRow>(
      `UPDATE recurring_subscriptions SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING *`,
      params,
    );
  }

  /**
   * A period was paid: active again (unless cancelled/expired, which PayPal will not bill), failure counter reset,
   * paid-through moved forward. Returns the row before the update so callers can detect a reactivation.
   * One statement with the payment claim (`recurringPeriodRecorded`), so a period is counted exactly once per payment.
   */
  recordPeriodPaid(id: string, paymentId: string, paidAt: Date, periodEnd: Date) {
    return query<{ prev_status: RecurringSubscriptionStatus; prev_lapsed_at: Date | string | null } & RecurringSubscriptionRow>(
      `WITH claim AS (
         UPDATE payments
         SET metadata = COALESCE(metadata, '{}'::jsonb) || '{"recurringPeriodRecorded": true}'::jsonb, updated_at = NOW()
         WHERE id = $4 AND status = 'completed' AND NOT (COALESCE(metadata, '{}'::jsonb) ? 'recurringPeriodRecorded')
         RETURNING id
       ),
       prev AS (
         SELECT id, status AS prev_status, lapsed_at AS prev_lapsed_at
         FROM recurring_subscriptions WHERE id = $1 AND EXISTS (SELECT 1 FROM claim) FOR UPDATE
       )
       UPDATE recurring_subscriptions rs
       SET status = CASE WHEN rs.status IN ('cancelled', 'expired') THEN rs.status ELSE 'active' END,
           suspended_at = CASE WHEN rs.status IN ('cancelled', 'expired') THEN rs.suspended_at ELSE NULL END,
           lapsed_at = CASE WHEN rs.status IN ('cancelled', 'expired') THEN rs.lapsed_at ELSE NULL END,
           last_payment_at = GREATEST(COALESCE(rs.last_payment_at, $2), $2),
           current_period_start = CASE
             WHEN rs.current_period_end IS NULL OR $3 >= rs.current_period_end THEN $2 ELSE rs.current_period_start END,
           current_period_end = GREATEST(COALESCE(rs.current_period_end, $3), $3),
           paid_periods = rs.paid_periods + 1,
           failed_payments = 0,
           updated_at = NOW()
       FROM prev
       WHERE rs.id = prev.id
       RETURNING rs.*, prev.prev_status, prev.prev_lapsed_at`,
      [id, paidAt, periodEnd, paymentId],
    );
  }

  /** Not lapsed yet, no longer renewing, and the paid period plus grace is over. */
  listLapseDue(graceDays: number, now: Date, limit = 100) {
    return query<RecurringSubscriptionRow>(
      `SELECT * FROM recurring_subscriptions
       WHERE lapsed_at IS NULL
         AND status IN ('suspended', 'cancelled', 'expired')
         AND COALESCE(current_period_end, updated_at) + make_interval(days => $1) <= $2
       ORDER BY current_period_end NULLS FIRST
       LIMIT $3`,
      [graceDays, now, limit],
    );
  }

  /** Atomic claim, so two sweeps never run a plan's lapse hook twice. */
  claimLapse(id: string) {
    return query<RecurringSubscriptionRow>(
      `UPDATE recurring_subscriptions SET lapsed_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND lapsed_at IS NULL AND status IN ('suspended', 'cancelled', 'expired')
       RETURNING *`,
      [id],
    );
  }

  /** One `payments` row per PayPal sale: a repeated webhook or a sync finds the existing row. */
  insertPeriodPayment(params: {
    userId: string;
    saleId: string;
    amount: number;
    currency: string;
    description: string;
    metadata: Record<string, unknown>;
  }) {
    return query<{ id: string }>(
      `INSERT INTO payments
         (user_id, amount, currency, status, provider, provider_payment_id, provider_charge_id, description, metadata)
       VALUES ($1, $2, $3, 'pending', 'paypal', $4, $4, $5, $6::jsonb)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [params.userId, params.amount, params.currency, params.saleId, params.description, JSON.stringify(params.metadata)],
    );
  }

  /** True once another PayPal sale of this subscription was recorded (this sale is not its first period). */
  async hasEarlierPeriodPayment(subscriptionId: string, saleId: string): Promise<boolean> {
    const { rows } = await query<{ id: string }>(
      `SELECT id FROM payments
       WHERE provider = 'paypal' AND metadata->>'recurringSubscriptionId' = $1 AND provider_payment_id <> $2
       LIMIT 1`,
      [subscriptionId, saleId],
    );
    return Boolean(rows[0]);
  }

  /** Completed one-time purchases of the user that recorded `metadataKey` (e.g. a Care tier added at checkout). */
  listSourcePayments(userId: string, metadataKey: string, limit = 20) {
    return query<{ id: string; provider: string; metadata: Record<string, unknown>; created_at: Date | string }>(
      `SELECT id, provider, metadata, created_at FROM payments
       WHERE user_id = $1 AND status = 'completed' AND COALESCE(metadata->>$2, '') <> ''
         AND COALESCE(metadata->>'recurringSubscriptionId', '') = ''
       ORDER BY created_at DESC
       LIMIT $3`,
      [userId, metadataKey, limit],
    );
  }

  getUserPayment(userId: string, paymentId: string) {
    return query<{ id: string; status: string; provider: string; metadata: Record<string, unknown> }>(
      `SELECT id, status, provider, metadata FROM payments WHERE id = $1 AND user_id = $2`,
      [paymentId, userId],
    );
  }

  getPeriodPaymentBySaleId(saleId: string) {
    return query<{ id: string; status: string; user_id: string; amount: string | number; metadata: Record<string, unknown> }>(
      `SELECT id, status, user_id, amount, metadata FROM payments
       WHERE provider = 'paypal' AND (provider_payment_id = $1 OR provider_charge_id = $1)
       LIMIT 1`,
      [saleId],
    );
  }

  getLocalSubscriptionId(client: PoolClient, recurringId: string) {
    return client.query<{ local_subscription_id: string | null }>(
      `SELECT local_subscription_id FROM recurring_subscriptions WHERE id = $1 FOR UPDATE`,
      [recurringId],
    );
  }

  /** Next paid period of the SaaS `subscriptions` row this PayPal subscription renews. */
  extendLocalSubscription(client: PoolClient, subscriptionId: string, periodStart: Date, periodEnd: Date) {
    return client.query(
      `UPDATE subscriptions
       SET status = 'active',
           current_period_start = $2,
           current_period_end = GREATEST(COALESCE(current_period_end, $3), $3),
           canceled_at = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [subscriptionId, periodStart, periodEnd],
    );
  }

  linkLocalSubscription(client: PoolClient, recurringId: string, subscriptionId: string) {
    return client.query(
      `UPDATE recurring_subscriptions SET local_subscription_id = $2, updated_at = NOW() WHERE id = $1`,
      [recurringId, subscriptionId],
    );
  }

  setLocalSubscriptionStatus(subscriptionId: string, status: 'active' | 'past_due' | 'canceled') {
    return query(
      `UPDATE subscriptions
       SET status = $2,
           canceled_at = CASE WHEN $2 = 'canceled' THEN COALESCE(canceled_at, NOW()) ELSE NULL END,
           updated_at = NOW()
       WHERE id = $1`,
      [subscriptionId, status],
    );
  }
}
