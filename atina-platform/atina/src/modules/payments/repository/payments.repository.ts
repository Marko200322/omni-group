import { query, transaction } from '../../../database/connection';
import type { PoolClient } from 'pg';

export type PayPalPaymentRow = {
  id: string;
  user_id: string;
  status: string;
  amount: number | string;
  currency: string;
  metadata: Record<string, unknown> | string | null;
  provider_payment_id: string | null;
  provider_charge_id: string | null;
};

/** All SQL for payments module — service has no direct DB import. */
export class PaymentsRepository {
  runInTransaction<T>(fn: (client: PoolClient) => Promise<T>) {
    return transaction(fn);
  }

  claimStripeWebhookEvent(eventId: string, eventType: string) {
    return query<{ event_id: string }>(
      `INSERT INTO stripe_webhook_events (event_id, event_type)
       VALUES ($1, $2)
       ON CONFLICT (event_id) DO UPDATE SET
         status = 'processing',
         attempts = stripe_webhook_events.attempts + 1,
         last_error = NULL,
         updated_at = NOW()
       WHERE stripe_webhook_events.status = 'failed'
          OR stripe_webhook_events.updated_at < NOW() - INTERVAL '10 minutes'
       RETURNING event_id`,
      [eventId, eventType],
    );
  }

  completeStripeWebhookEvent(eventId: string) {
    return query(
      `UPDATE stripe_webhook_events
       SET status = 'completed', processed_at = NOW(), updated_at = NOW()
       WHERE event_id = $1`,
      [eventId],
    );
  }

  failStripeWebhookEvent(eventId: string, error: string) {
    return query(
      `UPDATE stripe_webhook_events
       SET status = 'failed', last_error = $2, updated_at = NOW()
       WHERE event_id = $1`,
      [eventId, error.slice(0, 2000)],
    );
  }

  getUserById(userId: string) {
    return query<{ email: string; name: string; company: string | null }>(
      'SELECT email, name, company FROM users WHERE id = $1',
      [userId]
    );
  }

  getUserBuyerProfile(userId: string) {
    return query<{
      company: string | null;
      buyer_country: string | null;
      buyer_region: string | null;
      buyer_vat_id: string | null;
      b2b_terms_accepted_at: Date | null;
      b2b_terms_version: string | null;
    }>(
      'SELECT company, buyer_country, buyer_region, buyer_vat_id, b2b_terms_accepted_at, b2b_terms_version FROM users WHERE id = $1',
      [userId]
    );
  }

  /** `termsVersion` null keeps the earlier acceptance; a version records a fresh one. */
  saveUserBuyerProfile(
    userId: string,
    profile: {
      company: string | null;
      country: string;
      region: string | null;
      vatId: string | null;
      termsVersion: string | null;
    },
  ) {
    return query(
      `UPDATE users
       SET company = COALESCE($2, company),
           buyer_country = $3,
           buyer_vat_id = $4,
           b2b_terms_accepted_at = CASE WHEN $5::text IS NULL THEN b2b_terms_accepted_at ELSE NOW() END,
           b2b_terms_version = COALESCE($5::text, b2b_terms_version),
           buyer_region = $6,
           updated_at = NOW()
       WHERE id = $1`,
      [userId, profile.company, profile.country, profile.vatId, profile.termsVersion, profile.region]
    );
  }

  getUserWithStripeCustomer(userId: string) {
    return query<{ email: string; name: string; stripe_customer_id?: string }>(
      `SELECT u.email, u.name, s.stripe_customer_id
       FROM users u
       LEFT JOIN subscriptions s ON s.user_id = u.id
       WHERE u.id = $1
       ORDER BY s.created_at DESC LIMIT 1`,
      [userId]
    );
  }

  getPaymentByIdForUser(paymentId: string, userId: string, provider: string) {
    return query<{
      id: string;
      user_id: string;
      amount: number;
      currency: string;
      status: string;
      metadata: Record<string, unknown> | string;
    }>(
      `SELECT id, user_id, amount, currency, status, metadata
       FROM payments WHERE id = $1 AND user_id = $2 AND provider = $3`,
      [paymentId, userId, provider]
    );
  }

  findStripePaymentBySessionId(sessionId: string) {
    return query<{ id: string; user_id: string; status: string }>(
      `SELECT id, user_id, status FROM payments
       WHERE provider = 'stripe' AND provider_payment_id = $1
       LIMIT 1`,
      [sessionId],
    );
  }

  upsertStripeCheckoutSubscription(
    client: PoolClient,
    params: {
      userId: string;
      planId: string;
      billingCycle: string;
      stripeSubscriptionId: string;
      stripeCustomerId: string;
      periodStart: Date;
      periodEnd: Date;
    }
  ) {
    return client.query(
      `INSERT INTO subscriptions
         (user_id, plan_id, status, billing_cycle, stripe_subscription_id,
          stripe_customer_id, current_period_start, current_period_end)
       VALUES ($1, $2, 'active', $3, $4, $5, $6, $7)
       ON CONFLICT (stripe_subscription_id) DO UPDATE SET
         status = 'active',
         current_period_start = EXCLUDED.current_period_start,
         current_period_end = EXCLUDED.current_period_end,
         updated_at = NOW()`,
      [
        params.userId,
        params.planId,
        params.billingCycle,
        params.stripeSubscriptionId,
        params.stripeCustomerId,
        params.periodStart,
        params.periodEnd,
      ]
    );
  }

  updateUserPlanId(userId: string, planId: string, client?: PoolClient) {
    const sql = 'UPDATE users SET plan_id = $2 WHERE id = $1';
    const params = [userId, planId];
    return client ? client.query(sql, params) : query(sql, params);
  }

  updateSubscriptionFromStripeEvent(subscription: {
    id: string;
    status: string;
    current_period_start: number;
    current_period_end: number;
    cancel_at_period_end: boolean;
  }) {
    return query(
      `UPDATE subscriptions
       SET status = $2, current_period_start = $3, current_period_end = $4,
           cancel_at_period_end = $5, updated_at = NOW()
       WHERE stripe_subscription_id = $1`,
      [
        subscription.id,
        subscription.status,
        new Date(subscription.current_period_start * 1000),
        new Date(subscription.current_period_end * 1000),
        subscription.cancel_at_period_end,
      ]
    );
  }

  cancelSubscriptionByStripeId(stripeSubscriptionId: string) {
    return query(
      `UPDATE subscriptions
       SET status = 'canceled', canceled_at = NOW(), updated_at = NOW()
       WHERE stripe_subscription_id = $1`,
      [stripeSubscriptionId]
    );
  }

  getSubscriptionUserIdByStripeId(stripeSubscriptionId: string) {
    return query<{ user_id: string }>(
      'SELECT user_id FROM subscriptions WHERE stripe_subscription_id = $1',
      [stripeSubscriptionId]
    );
  }

  getPlanIdBySlug(slug: string) {
    return query<{ id: string }>('SELECT id FROM plans WHERE slug = $1', [slug]);
  }

  getSubscriptionByStripeId(stripeSubscriptionId: string) {
    return query<{ user_id: string; plan_id: string; id: string }>(
      'SELECT * FROM subscriptions WHERE stripe_subscription_id = $1',
      [stripeSubscriptionId]
    );
  }

  findPaymentByProviderPaymentId(provider: string, providerPaymentId: string) {
    return query<{ id: string; status: string }>(
      `SELECT id, status FROM payments
       WHERE provider = $1 AND provider_payment_id = $2
       LIMIT 1`,
      [provider, providerPaymentId],
    );
  }

  insertStripeCompletedPayment(params: {
    userId: string;
    subscriptionId: string;
    amount: number;
    currency: string;
    stripeInvoiceId: string;
  }) {
    return query<{ id: string }>(
      `INSERT INTO payments
         (user_id, subscription_id, amount, currency, status, provider, provider_payment_id, description)
       VALUES ($1, $2, $3, $4, 'completed', 'stripe', $5, 'Subscription payment')
       RETURNING id`,
      [
        params.userId,
        params.subscriptionId,
        params.amount,
        params.currency,
        params.stripeInvoiceId,
      ]
    );
  }

  countCompletedPaymentsForSubscription(subscriptionId: string) {
    return query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM payments
       WHERE subscription_id = $1 AND status = 'completed' AND amount > 0`,
      [subscriptionId]
    );
  }

  /**
   * Distinct paying clients for deliverable packages (not matrix flood / admin).
   * Optional startIso limits the window so first-50 intro can reset at commercial launch.
   */
  countCompletedDeliverableCustomers(startIso?: string | null) {
    const start = typeof startIso === 'string' && startIso.trim() ? startIso.trim() : null;
    if (start) {
      return query<{ n: string }>(
        `SELECT COUNT(DISTINCT p.user_id)::text AS n
         FROM payments p
         JOIN users u ON u.id = p.user_id
         WHERE p.status = 'completed'
           AND p.amount > 0
           AND p.metadata->>'purchaseType' = 'deliverable'
           AND p.created_at >= $1::timestamptz
           AND u.email NOT ILIKE 'admin@%'
           AND COALESCE(u.role, '') <> 'admin'`,
        [start],
      );
    }
    return query<{ n: string }>(
      `SELECT COUNT(DISTINCT p.user_id)::text AS n
       FROM payments p
       JOIN users u ON u.id = p.user_id
       WHERE p.status = 'completed'
         AND p.amount > 0
         AND p.metadata->>'purchaseType' = 'deliverable'
         AND u.email NOT ILIKE 'admin@%'
         AND COALESCE(u.role, '') <> 'admin'`,
    );
  }

  updateProviderPaymentId(paymentId: string, providerPaymentId: string) {
    return query(
      `UPDATE payments SET provider_payment_id = $2, updated_at = NOW() WHERE id = $1`,
      [paymentId, providerPaymentId]
    );
  }

  markSubscriptionPastDue(stripeSubscriptionId: string) {
    return query(
      `UPDATE subscriptions SET status = 'past_due', updated_at = NOW()
       WHERE stripe_subscription_id = $1`,
      [stripeSubscriptionId]
    );
  }

  insertStripeFailedPayment(params: {
    stripeSubscriptionId: string;
    stripeInvoiceId: string;
    amount: number;
    currency: string;
  }) {
    return query(
      `INSERT INTO payments
         (user_id, subscription_id, amount, currency, status, provider, provider_payment_id, description)
       SELECT s.user_id, s.id, $3, $4, 'failed', 'stripe', $2, 'Failed payment'
       FROM subscriptions s WHERE s.stripe_subscription_id = $1`,
      [params.stripeSubscriptionId, params.stripeInvoiceId, params.amount, params.currency]
    );
  }

  getActiveStripeSubscriptionId(userId: string) {
    return query<{ stripe_subscription_id: string }>(
      `SELECT stripe_subscription_id FROM subscriptions
       WHERE user_id = $1 AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
  }

  setSubscriptionCancelAtPeriodEnd(stripeSubscriptionId: string) {
    return query(
      `UPDATE subscriptions SET cancel_at_period_end = true, updated_at = NOW()
       WHERE stripe_subscription_id = $1`,
      [stripeSubscriptionId]
    );
  }

  getStripeCustomerId(userId: string) {
    return query<{ stripe_customer_id: string }>(
      `SELECT stripe_customer_id FROM subscriptions
       WHERE user_id = $1 AND stripe_customer_id IS NOT NULL
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
  }

  /** `orderId` is null until PayPal returns the order (the order's `custom_id` is this row's id). */
  insertPendingPayPalPayment(params: {
    userId: string;
    amount: number;
    currency: string;
    orderId?: string | null;
    description: string;
    metadataJson: string;
  }) {
    return query<{ id: string }>(
      `INSERT INTO payments
         (user_id, amount, currency, status, provider, provider_payment_id, description, metadata)
       VALUES ($1, $2, $3, 'pending', 'paypal', $4, $5, $6)
       RETURNING id`,
      [params.userId, params.amount, params.currency, params.orderId ?? null, params.description, params.metadataJson]
    );
  }

  getPayPalPaymentByOrderId(orderId: string) {
    return query<PayPalPaymentRow>(
      `SELECT id, user_id, status, amount, currency, metadata, provider_payment_id, provider_charge_id
       FROM payments WHERE provider = 'paypal' AND provider_payment_id = $1
       LIMIT 1`,
      [orderId]
    );
  }

  getPayPalPaymentById(paymentId: string) {
    return query<PayPalPaymentRow>(
      `SELECT id, user_id, status, amount, currency, metadata, provider_payment_id, provider_charge_id
       FROM payments WHERE provider = 'paypal' AND id = $1`,
      [paymentId]
    );
  }

  getPayPalPaymentByCaptureId(captureId: string) {
    return query<PayPalPaymentRow>(
      `SELECT id, user_id, status, amount, currency, metadata, provider_payment_id, provider_charge_id
       FROM payments WHERE provider = 'paypal' AND provider_charge_id = $1
       LIMIT 1`,
      [captureId]
    );
  }

  /** Records the PayPal capture on a payment that is not confirmed yet (`status` → `processing` while PayPal holds it). */
  recordPayPalCapture(paymentId: string, captureId: string, metadataPatch: Record<string, unknown>, processing: boolean) {
    return query(
      `UPDATE payments
       SET provider_charge_id = $2,
           metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb,
           status = CASE WHEN $4::boolean THEN 'processing' ELSE status END,
           updated_at = NOW()
       WHERE id = $1 AND provider = 'paypal' AND status IN ('pending', 'processing')`,
      [paymentId, captureId, JSON.stringify(metadataPatch), processing]
    );
  }

  /** PayPal refused or never created the order/capture; only an unconfirmed payment can fail. */
  markPayPalPaymentFailed(paymentId: string, metadataPatch: Record<string, unknown>) {
    return query<{ id: string }>(
      `UPDATE payments
       SET status = 'failed',
           metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
           updated_at = NOW()
       WHERE id = $1 AND provider = 'paypal' AND status IN ('pending', 'processing')
       RETURNING id`,
      [paymentId, JSON.stringify(metadataPatch)]
    );
  }

  claimPayPalWebhookEvent(eventId: string, eventType: string, resourceId: string | null) {
    return query<{ event_id: string }>(
      `INSERT INTO paypal_webhook_events (event_id, event_type, resource_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (event_id) DO UPDATE SET
         status = 'processing',
         attempts = paypal_webhook_events.attempts + 1,
         last_error = NULL,
         updated_at = NOW()
       WHERE paypal_webhook_events.status = 'failed'
          OR (paypal_webhook_events.status = 'processing'
              AND paypal_webhook_events.updated_at < NOW() - INTERVAL '10 minutes')
       RETURNING event_id`,
      [eventId, eventType, resourceId],
    );
  }

  completePayPalWebhookEvent(eventId: string) {
    return query(
      `UPDATE paypal_webhook_events
       SET status = 'completed', processed_at = NOW(), updated_at = NOW()
       WHERE event_id = $1`,
      [eventId],
    );
  }

  failPayPalWebhookEvent(eventId: string, error: string) {
    return query(
      `UPDATE paypal_webhook_events
       SET status = 'failed', last_error = $2, updated_at = NOW()
       WHERE event_id = $1`,
      [eventId, error.slice(0, 2000)],
    );
  }

  insertPendingWisePayment(params: {
    userId: string;
    amount: number;
    currency: string;
    description: string;
    metadataJson: string;
  }) {
    return query<{ id: string }>(
      `INSERT INTO payments
         (user_id, amount, currency, status, provider, description, metadata)
       VALUES ($1, $2, $3, 'pending', 'wise', $4, $5)
       RETURNING id`,
      [params.userId, params.amount, params.currency, params.description, params.metadataJson]
    );
  }

  getPaymentForConfirm(paymentId: string, provider: string) {
    return query<{
      user_id: string;
      metadata: Record<string, unknown> | string;
      amount: number;
      currency: string;
      status: string;
    }>('SELECT user_id, metadata, amount, currency, status FROM payments WHERE id = $1 AND provider = $2', [
      paymentId,
      provider,
    ]);
  }

  /** Returns rowCount 0 when another confirmation already won the transition. */
  markPaymentCompleted(client: PoolClient, paymentId: string) {
    return client.query(
      `UPDATE payments SET status = 'completed', updated_at = NOW()
       WHERE id = $1 AND status IN ('pending', 'processing')
       RETURNING id`,
      [paymentId]
    );
  }

  /** Undo a confirm claim whose follow-up (invoice) failed, so the payment can be confirmed again. */
  revertPaymentCompletion(paymentId: string, previousStatus: string) {
    return query(
      `UPDATE payments SET status = $2, updated_at = NOW()
       WHERE id = $1 AND status = 'completed'
         AND NOT EXISTS (SELECT 1 FROM invoices WHERE payment_id = $1)`,
      [paymentId, previousStatus]
    );
  }

  insertActiveSubscriptionReturningId(
    client: PoolClient,
    params: {
      userId: string;
      planId: string;
      billingCycle: string;
      periodStart: Date;
      periodEnd: Date;
    }
  ) {
    return client.query<{ id: string }>(
      `INSERT INTO subscriptions
         (user_id, plan_id, status, billing_cycle, current_period_start, current_period_end)
       VALUES ($1, $2, 'active', $3, $4, $5)
       RETURNING id`,
      [params.userId, params.planId, params.billingCycle, params.periodStart, params.periodEnd]
    );
  }

  insertManualPendingPayment(params: {
    userId: string;
    amount: number;
    currency: string;
    description: string;
    metadataJson: string;
  }) {
    return query<{ id: string }>(
      `INSERT INTO payments
         (user_id, amount, currency, status, provider, description, metadata)
       VALUES ($1, $2, $3, 'pending', 'manual', $4, $5)
       RETURNING id`,
      [params.userId, params.amount, params.currency, params.description, params.metadataJson]
    );
  }

  insertStripePendingPayment(params: {
    userId: string;
    amount: number;
    currency: string;
    description: string;
    metadataJson: string;
    stripeSessionId?: string;
  }) {
    return query<{ id: string }>(
      `INSERT INTO payments
         (user_id, amount, currency, status, provider, description, metadata, provider_payment_id)
       VALUES ($1, $2, $3, 'pending', 'stripe', $4, $5, $6)
       RETURNING id`,
      [
        params.userId,
        params.amount,
        params.currency,
        params.description,
        params.metadataJson,
        params.stripeSessionId ?? null,
      ]
    );
  }

  getManualPaymentOwnerStatus(paymentId: string) {
    return query<{ user_id: string; status: string }>(
      `SELECT user_id, status FROM payments WHERE id = $1 AND provider = 'manual'`,
      [paymentId]
    );
  }

  markManualPaymentProcessing(paymentId: string) {
    return query(
      `UPDATE payments SET status = 'processing', updated_at = NOW() WHERE id = $1`,
      [paymentId]
    );
  }

  getPaymentForAdminReject(paymentId: string) {
    return query<{
      id: string;
      user_id: string;
      amount: string;
      currency: string;
      status: string;
      provider: string;
      metadata: unknown;
      description: string | null;
      email: string;
      name: string;
    }>(
      `SELECT p.id, p.user_id, p.amount, p.currency, p.status, p.provider, p.metadata, p.description,
              u.email, u.name
       FROM payments p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = $1`,
      [paymentId],
    );
  }

  markPaymentRejected(paymentId: string, metadataPatch: Record<string, unknown>) {
    return query<{ id: string }>(
      `UPDATE payments
       SET status = 'failed', updated_at = NOW(),
           metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb
       WHERE id = $1 AND status IN ('pending', 'processing')
       RETURNING id`,
      [paymentId, JSON.stringify(metadataPatch)],
    );
  }

  insertKriptomanPendingPayment(params: {
    userId: string;
    amount: number;
    currency: string;
    description: string;
    metadataJson: string;
  }) {
    return query<{ id: string }>(
      `INSERT INTO payments
         (user_id, amount, currency, status, provider, description, metadata)
       VALUES ($1, $2, $3, 'pending', 'kriptoman', $4, $5)
       RETURNING id`,
      [params.userId, params.amount, params.currency, params.description, params.metadataJson]
    );
  }

  updateKriptomanPaymentMetadata(paymentId: string, invoiceId: string, metadataPatchJson: string) {
    return query(
      `UPDATE payments
       SET provider_payment_id = $2,
           metadata = metadata || $3::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [paymentId, invoiceId, metadataPatchJson]
    );
  }

  patchPaymentMetadata(paymentId: string, patch: Record<string, unknown>) {
    return query(
      `UPDATE payments
       SET metadata = metadata || $2::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [paymentId, JSON.stringify(patch)]
    );
  }

  getKriptomanPaymentForSync(paymentId: string, userId: string) {
    return query<{ status: string; provider_payment_id: string | null }>(
      `SELECT status, provider_payment_id FROM payments
       WHERE id = $1 AND user_id = $2 AND provider = 'kriptoman'`,
      [paymentId, userId]
    );
  }

  findKriptomanPaymentIdByInvoiceId(invoiceId: string) {
    return query<{ id: string }>(
      `SELECT id FROM payments
       WHERE provider = 'kriptoman' AND provider_payment_id = $1
       LIMIT 1`,
      [invoiceId]
    );
  }

  getKriptomanPaymentStatus(paymentId: string) {
    return query<{ status: string }>(
      `SELECT status FROM payments WHERE id = $1 AND provider = 'kriptoman'`,
      [paymentId]
    );
  }

  findStripePaymentForRefund(refs: { chargeId?: string | null; paymentIntentId?: string | null }) {
    return query<{ id: string; status: string; amount: number }>(
      `SELECT id, status, amount FROM payments
       WHERE provider = 'stripe'
         AND (
           ($1::text IS NOT NULL AND provider_charge_id = $1)
           OR ($2::text IS NOT NULL AND provider_payment_id = $2)
           OR ($2::text IS NOT NULL AND metadata->>'paymentIntentId' = $2)
         )
       ORDER BY updated_at DESC
       LIMIT 1`,
      [refs.chargeId ?? null, refs.paymentIntentId ?? null],
    );
  }

  markPaymentRefunded(paymentId: string, refundedAmount: number, fully: boolean) {
    return query(
      `UPDATE payments
       SET status = $2,
           refunded_amount = $3,
           refunded_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
         AND status IN ('completed', 'processing', 'refunded', 'partially_refunded')`,
      [paymentId, fully ? 'refunded' : 'partially_refunded', refundedAmount],
    );
  }

  noteFulfillmentRefund(paymentId: string, fully: boolean, providerLabel: 'Stripe' | 'PayPal' = 'Stripe') {
    const label = fully ? `${providerLabel} refund recorded` : `${providerLabel} partial refund recorded`;
    return query(
      `UPDATE deliverable_fulfillment_jobs
       SET review_notes = CASE
             WHEN review_notes ILIKE $3::text THEN review_notes
             ELSE TRIM(BOTH FROM CONCAT(COALESCE(review_notes, ''), E'\n', $2::text))
           END,
           updated_at = NOW()
       WHERE payment_id = $1`,
      [paymentId, label, `%${providerLabel} %refund recorded%`],
    );
  }

  countPaymentsByUser(userId: string) {
    return query<{ count: string }>('SELECT COUNT(*) FROM payments WHERE user_id = $1', [userId]);
  }

  listPaymentsByUser(userId: string, limit: number, offset: number) {
    return query(
      `SELECT * FROM payments WHERE user_id = $1
       ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );
  }
}
