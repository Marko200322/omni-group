import { query, transaction } from '../../../database/connection';

export type PlanRow = {
  id: string;
  name: string;
  slug: string;
  description: string;
  price_monthly: number;
  price_yearly: number;
  currency: string;
  features: Record<string, unknown>;
  limits: Record<string, unknown>;
  is_active: boolean;
  is_popular: boolean;
  sort_order: number;
  stripe_price_id_monthly?: string | null;
  stripe_price_id_yearly?: string | null;
};

export class BillingRepository {
  listActivePlans() {
    return query<PlanRow>('SELECT * FROM plans WHERE is_active = true ORDER BY sort_order');
  }

  getPlanBySlug(slug: string) {
    return query<PlanRow>('SELECT * FROM plans WHERE slug = $1 AND is_active = true', [slug]);
  }

  getPlanById(id: string) {
    return query<PlanRow>('SELECT * FROM plans WHERE id = $1', [id]);
  }

  getUserCurrentSubscription(userId: string) {
    return query(
      `SELECT s.*, p.name AS plan_name, p.slug AS plan_slug,
              p.price_monthly, p.price_yearly, p.features, p.limits
       FROM subscriptions s
       JOIN plans p ON s.plan_id = p.id
       WHERE s.user_id = $1
       ORDER BY
         CASE
           WHEN s.status = 'active'
            AND (s.current_period_end IS NULL OR s.current_period_end > NOW())
           THEN 0
           ELSE 1
         END,
         s.created_at DESC
       LIMIT 1`,
      [userId]
    );
  }

  countUserInvoices(userId: string) {
    return query<{ count: string }>(
      `SELECT COUNT(*) FROM invoices
       WHERE user_id = $1
         AND (
           subscription_id IS NOT NULL
           OR stripe_invoice_id IS NOT NULL
           OR payment_id IS NOT NULL
         )`,
      [userId]
    );
  }

  listUserInvoices(userId: string, limit: number, offset: number) {
    return query(
      `SELECT * FROM invoices
       WHERE user_id = $1
         AND (
           subscription_id IS NOT NULL
           OR stripe_invoice_id IS NOT NULL
           OR payment_id IS NOT NULL
         )
       ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );
  }

  getInvoiceById(invoiceId: string, userId: string) {
    return query('SELECT * FROM invoices WHERE id = $1 AND user_id = $2', [invoiceId, userId]);
  }

  getInvoiceByPaymentId(paymentId: string) {
    return query(
      `SELECT * FROM invoices
       WHERE payment_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [paymentId],
    );
  }

  getUserPlanLimits(userId: string) {
    return query(
      `SELECT p.limits FROM users u
       JOIN plans p ON u.plan_id = p.id
       WHERE u.id = $1`,
      [userId]
    );
  }

  countUserTasksThisMonth(userId: string) {
    return query<{ count: string }>(
      `SELECT COUNT(*) FROM tasks
       WHERE user_id = $1 AND created_at >= date_trunc('month', NOW())`,
      [userId]
    );
  }

  countInvoicesThisMonth() {
    return query<{ count: string }>(
      `SELECT COUNT(*) FROM invoices
       WHERE created_at >= date_trunc('month', NOW())`
    );
  }

  countInvoicesByNumberPrefix(prefix: string) {
    return query<{ count: string }>(
      `SELECT COUNT(*) FROM invoices WHERE invoice_number LIKE $1`,
      [`${prefix}-%`]
    );
  }

  /**
   * Allocates the next `${prefix}-NNNN` and inserts it under a per-prefix advisory lock so concurrent
   * confirms cannot collide on invoices_invoice_number_key. MAX (not COUNT) stays correct if a row
   * in the month is ever removed.
   */
  insertInvoiceWithNextNumber(
    prefix: string,
    params: {
      userId: string;
      subscriptionId: string | null;
      paymentId: string | null;
      amount: number;
      taxAmount: number;
      total: number;
      currency: string;
      lineItemsJson: string;
      billingDetailsJson: string;
      stripeInvoiceId: string | null;
    }
  ) {
    return transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`invoice_number:${prefix}`]);
      const { rows: seqRows } = await client.query<{ seq: number }>(
        `SELECT COALESCE(MAX(substring(invoice_number FROM '-([0-9]+)$')::int), 0) + 1 AS seq
         FROM invoices WHERE invoice_number LIKE $1`,
        [`${prefix}-%`]
      );
      const invoiceNumber = `${prefix}-${String(seqRows[0]?.seq ?? 1).padStart(4, '0')}`;
      return client.query(
        `INSERT INTO invoices
           (invoice_number, user_id, subscription_id, payment_id, amount,
            tax_amount, total_amount, currency, status, line_items, billing_details, stripe_invoice_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'paid', $9, $10, $11)
         RETURNING *`,
        [
          invoiceNumber,
          params.userId,
          params.subscriptionId,
          params.paymentId,
          params.amount,
          params.taxAmount,
          params.total,
          params.currency,
          params.lineItemsJson,
          params.billingDetailsJson,
          params.stripeInvoiceId,
        ]
      );
    });
  }

}
