import { query } from '../../../database/connection';

export type OutboundStatus =
  | 'draft'
  | 'queued'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'dead_letter'
  | 'blocked_warmup'
  /** Permanently refused by a compliance gate (suppressed, policy, verification) — never retried. */
  | 'blocked';

export type OutboundMessageRow = {
  id: string;
  user_id: string | null;
  vertical_slug: string | null;
  category: string | null;
  lead_email: string | null;
  lead_name: string | null;
  lead_company: string | null;
  subject: string;
  body_html: string;
  body_text: string | null;
  status: OutboundStatus;
  source: string;
  metadata: Record<string, unknown>;
  scheduled_at: Date | null;
  sent_at: Date | null;
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: Date | null;
  last_error: string | null;
  lawful_basis: string | null;
  source_url: string | null;
  created_at: Date;
  updated_at: Date;
};

export class OutboundQueueRepository {
  insert(input: {
    userId?: string | null;
    verticalSlug?: string | null;
    category?: string | null;
    leadEmail?: string | null;
    leadName?: string | null;
    leadCompany?: string | null;
    subject: string;
    bodyHtml: string;
    bodyText?: string | null;
    status?: OutboundStatus;
    source?: string;
    metadata?: Record<string, unknown>;
    lawfulBasis?: string | null;
    sourceUrl?: string | null;
  }) {
    return query<OutboundMessageRow>(
      `INSERT INTO outbound_messages (
         user_id, vertical_slug, category, lead_email, lead_name, lead_company,
         subject, body_html, body_text, status, source, metadata, lawful_basis, source_url
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING *`,
      [
        input.userId ?? null,
        input.verticalSlug ?? null,
        input.category ?? null,
        input.leadEmail ?? null,
        input.leadName ?? null,
        input.leadCompany ?? null,
        input.subject,
        input.bodyHtml,
        input.bodyText ?? null,
        input.status ?? 'draft',
        input.source ?? 'autonomy_generate',
        JSON.stringify(input.metadata ?? {}),
        input.lawfulBasis ?? null,
        input.sourceUrl ?? null,
      ]
    );
  }

  countSentTodayToDomain(domain: string) {
    return query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM outbound_messages
       WHERE status = 'sent' AND sent_at >= date_trunc('day', NOW())
         AND LOWER(SPLIT_PART(lead_email, '@', 2)) = $1`,
      [domain.trim().toLowerCase()],
    );
  }

  countSentToday() {
    return query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM outbound_messages
       WHERE status = 'sent' AND sent_at >= date_trunc('day', NOW())`
    );
  }

  countByStatus(status?: OutboundStatus) {
    if (status) {
      return query<{ count: string }>(
        `SELECT COUNT(*) AS count FROM outbound_messages WHERE status = $1`,
        [status]
      );
    }
    return query<{ status: string; count: string }>(
      `SELECT status, COUNT(*) AS count FROM outbound_messages GROUP BY status`
    );
  }

  listQueued(limit: number) {
    return query<OutboundMessageRow>(
      `SELECT * FROM outbound_messages
       WHERE status = 'queued'
         AND (next_attempt_at IS NULL OR next_attempt_at <= NOW())
       ORDER BY created_at ASC
       LIMIT $1`,
      [limit]
    );
  }

  /**
   * Claim due queued rows so two workers cannot send the same message.
   * Rows stuck in `sending` for 15 minutes return to `queued`.
   */
  async claimQueued(limit: number) {
    await query(
      `UPDATE outbound_messages
       SET status = 'queued', updated_at = NOW()
       WHERE status = 'sending' AND updated_at < NOW() - INTERVAL '15 minutes'`,
    );
    return query<OutboundMessageRow>(
      `UPDATE outbound_messages
       SET status = 'sending', updated_at = NOW()
       WHERE id IN (
         SELECT id FROM outbound_messages
         WHERE status = 'queued'
           AND (next_attempt_at IS NULL OR next_attempt_at <= NOW())
         ORDER BY created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
      [limit],
    );
  }

  listDrafts(limit: number) {
    return query<OutboundMessageRow>(
      `SELECT * FROM outbound_messages
       WHERE status = 'draft'
       ORDER BY created_at ASC
       LIMIT $1`,
      [limit]
    );
  }

  /** Dev-fallback path claims drafts the same way production claims queued rows. */
  async claimDrafts(limit: number) {
    await query(
      `UPDATE outbound_messages
       SET status = 'draft', updated_at = NOW()
       WHERE status = 'sending' AND updated_at < NOW() - INTERVAL '15 minutes'`,
    );
    return query<OutboundMessageRow>(
      `UPDATE outbound_messages
       SET status = 'sending', updated_at = NOW()
       WHERE id IN (
         SELECT id FROM outbound_messages
         WHERE status = 'draft'
         ORDER BY created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
      [limit],
    );
  }

  updateStatus(id: string, status: OutboundStatus, patch?: { sentAt?: Date; metadata?: Record<string, unknown> }) {
    if (patch?.metadata) {
      return query<OutboundMessageRow>(
        `UPDATE outbound_messages
         SET status = $2,
             sent_at = COALESCE($3, sent_at),
             metadata = metadata || $4::jsonb,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id, status, patch.sentAt ?? null, JSON.stringify(patch.metadata)]
      );
    }
    return query<OutboundMessageRow>(
      `UPDATE outbound_messages
       SET status = $2, sent_at = COALESCE($3, sent_at), updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, status, patch?.sentAt ?? null]
    );
  }

  recordTransientFailure(id: string, error: string) {
    return query<OutboundMessageRow>(
      `UPDATE outbound_messages
       SET attempt_count = attempt_count + 1,
           status = CASE
             WHEN attempt_count + 1 >= max_attempts THEN 'dead_letter'
             ELSE 'queued'
           END,
           next_attempt_at = CASE
             WHEN attempt_count + 1 >= max_attempts THEN NULL
             ELSE NOW() + LEAST(
               POWER(2, attempt_count + 1)::int * INTERVAL '5 minutes',
               INTERVAL '6 hours'
             )
           END,
           last_error = $2,
           metadata = metadata || jsonb_build_object(
             'last_error', $2,
             'last_failed_at', NOW()
           ),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, error.slice(0, 2000)],
    );
  }

  listByVertical(verticalSlug: string, limit = 20) {
    return query<OutboundMessageRow>(
      `SELECT * FROM outbound_messages WHERE vertical_slug = $1
       ORDER BY created_at DESC LIMIT $2`,
      [verticalSlug, limit]
    );
  }

  promoteDraftsToQueued(limit = 100) {
    return query<{ id: string }>(
      `UPDATE outbound_messages
       SET status = 'queued', updated_at = NOW()
       WHERE id IN (
         SELECT id FROM outbound_messages
         WHERE status = 'draft'
         ORDER BY created_at ASC
         LIMIT $1
       )
       RETURNING id`,
      [limit]
    );
  }
}
