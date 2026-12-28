import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { PoolClient } from 'pg';
import { query, transaction } from '../../../database/connection';
import { ConflictError, NotFoundError, ValidationError } from '../../../utils/errors';

/** Columns that point at the person a row is about (or who acted). */
export const SUBJECT_COLUMNS = [
  'user_id',
  'owner_user_id',
  'actor_user_id',
  'assigned_user_id',
  'invited_by',
  'requested_by',
  'created_by',
  'approved_by',
  'decided_by',
] as const;

export const EXPORT_ROW_LIMIT = 1000;

const SECRET_COLUMN = /(password|secret|token|totp|key_hash)/i;
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/**
 * Kept on erasure. Invoices and payments: Serbian accounting and tax law (up to 10 years after the financial year).
 * Contracts, terms acceptances and delivery records: evidence for legal claims. The DSR log itself: accountability.
 * Invoices and contracts carry their own buyer snapshot (billing_details / render_input), so they stay unchanged.
 * reinvestment_audit_logs is append-only at the database level (044) and records admin actions only.
 */
export const RETAINED_TABLES = [
  'invoices',
  'payments',
  'subscriptions',
  'recurring_subscriptions',
  'revenue_allocations',
  'order_documents',
  'order_document_events',
  'b2b_terms_acceptances',
  'deliverable_fulfillment_jobs',
  'gdpr_requests',
  'reinvestment_audit_logs',
] as const;

/** Deleted on erasure: account and workspace data without a retention duty. */
export const ERASED_ROWS: ReadonlyArray<readonly [table: string, column: string]> = [
  ['refresh_tokens', 'user_id'],
  ['api_keys', 'user_id'],
  ['push_subscriptions', 'user_id'],
  ['notifications', 'user_id'],
  ['user_modules', 'user_id'],
  ['ai_rag_chunks', 'user_id'],
  ['avatar_conversation_sessions', 'user_id'],
  ['live_call_sessions', 'user_id'],
  ['video_meeting_requests', 'user_id'],
  ['integration_connections', 'user_id'],
  ['system_alerts', 'user_id'],
  ['contracts', 'user_id'],
  ['hot_clients', 'user_id'],
  ['crm_contacts', 'user_id'],
  ['problem_hunter_signals', 'user_id'],
  ['problem_hunter_companies', 'user_id'],
  ['problem_hunter_search_runs', 'user_id'],
  ['workflow_chains', 'user_id'],
  ['tasks', 'user_id'],
  ['ecosystem_systems', 'user_id'],
  ['leads', 'user_id'],
  ['resource_procurement_orders', 'user_id'],
  ['client_site_orders', 'owner_user_id'],
  ['client_public_sites', 'owner_user_id'],
  ['product_factory_projects', 'owner_user_id'],
  ['analytics_events', 'user_id'],
  ['organization_memberships', 'user_id'],
];

/** Unlinked on erasure: operational logs keep the event, not the person. */
export const UNLINKED_ROWS: ReadonlyArray<readonly [table: string, column: string]> = [
  ['logs', 'user_id'],
  ['audit_events', 'actor_user_id'],
  ['outbound_messages', 'user_id'],
  ['compliance_records', 'user_id'],
  ['organization_memberships', 'invited_by'],
  ['autonomy_cycles', 'user_id'],
  ['autonomy_rollout_jobs', 'user_id'],
  ['cursor_agent_runs', 'user_id'],
  ['backup_snapshots', 'created_by'],
  ['updater_jobs', 'requested_by'],
  ['marketing_audit_logs', 'actor_user_id'],
  ['monitoring_audit_logs', 'actor_user_id'],
  ['monitoring_incident_events', 'actor_user_id'],
  ['monitoring_incidents', 'assigned_user_id'],
  ['reinvestment_approvals', 'decided_by'],
  ['reinvestment_investments', 'created_by'],
  ['reinvestment_policies', 'created_by'],
  ['reinvestment_transactions', 'approved_by'],
  ['reinvestment_transactions', 'created_by'],
];

export interface DataSubjectExport {
  generatedAt: string;
  subject: Record<string, unknown>;
  records: Record<string, { rows: Array<Record<string, unknown>>; truncated: boolean }>;
  retainedOnErasure: readonly string[];
}

export interface ErasureResult {
  userId: string;
  erasedAt: string;
  deleted: Record<string, number>;
  unlinked: Record<string, number>;
  retained: readonly string[];
}

function quoteIdent(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`Unsafe identifier: ${name}`);
  return `"${name}"`;
}

function redact(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, SECRET_COLUMN.test(k) && v !== null ? '[redacted]' : v])
  );
}

/** Older or partial schemas may lack a table or column; erasure skips it instead of failing. */
async function columnExists(client: PoolClient, table: string, column: string): Promise<boolean> {
  const { rows } = await client.query(
    `SELECT to_regclass($1) AS t,
            EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = $2 AND column_name = $3) AS c`,
    [`public.${table}`, table, column]
  );
  return rows[0]?.t !== null && rows[0]?.c !== false;
}

export class GdprDataSubjectService {
  async exportUser(userId: string): Promise<DataSubjectExport> {
    const { rows: users } = await query('SELECT * FROM users WHERE id = $1', [userId]);
    if (!users[0]) throw new NotFoundError('User');

    const { rows: refs } = await query<{ table_name: string; column_name: string }>(
      `SELECT c.table_name, c.column_name
       FROM information_schema.columns c
       JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
       WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.data_type = 'uuid'
         AND c.column_name = ANY($1) AND c.table_name <> 'users'
       ORDER BY c.table_name, c.column_name`,
      [SUBJECT_COLUMNS as unknown as string[]]
    );

    const records: DataSubjectExport['records'] = {};
    for (const { table_name: table, column_name: column } of refs) {
      const { rows } = await query(
        `SELECT * FROM ${quoteIdent(table)} WHERE ${quoteIdent(column)} = $1 LIMIT ${EXPORT_ROW_LIMIT + 1}`,
        [userId]
      );
      if (rows.length === 0) continue;
      records[`${table}.${column}`] = {
        rows: rows.slice(0, EXPORT_ROW_LIMIT).map(redact),
        truncated: rows.length > EXPORT_ROW_LIMIT,
      };
    }

    return {
      generatedAt: new Date().toISOString(),
      subject: redact(users[0]),
      records,
      retainedOnErasure: RETAINED_TABLES,
    };
  }

  /** Reasons the account cannot be erased yet; empty when it can. */
  async erasureBlockers(userId: string): Promise<string[]> {
    const { rows } = await query<{ n: string; kind: string }>(
      `SELECT 'active subscription' AS kind, COUNT(*)::text AS n FROM subscriptions
         WHERE user_id = $1 AND status IN ('trialing', 'active', 'past_due', 'unpaid', 'paused')
       UNION ALL
       SELECT 'PayPal automatic renewal', COUNT(*)::text FROM recurring_subscriptions
         WHERE user_id = $1 AND status IN ('approval_pending', 'active', 'suspended')
       UNION ALL
       SELECT 'payment in progress', COUNT(*)::text FROM payments
         WHERE user_id = $1 AND status IN ('pending', 'processing')
       UNION ALL
       SELECT 'published client site', COUNT(*)::text FROM client_public_sites
         WHERE owner_user_id = $1 AND status = 'published'
       UNION ALL
       SELECT 'workspace with other members', COUNT(*)::text FROM organizations o
         WHERE o.owner_user_id = $1 AND EXISTS (
           SELECT 1 FROM organization_memberships m
           WHERE m.organization_id = o.id AND m.user_id <> $1 AND m.status <> 'suspended')`,
      [userId]
    );
    return rows.filter((r) => Number(r.n) > 0).map((r) => `${r.kind} (${r.n})`);
  }

  /**
   * Erasure by anonymization: deleting the user row would cascade into invoices and payments, which must be kept.
   * The account becomes an unusable placeholder; retained records keep pointing at it.
   */
  async eraseUser(
    userId: string,
    opts: { confirmEmail: string; actorUserId: string; requestId?: string; reason?: string }
  ): Promise<ErasureResult> {
    const { rows } = await query<{ email: string; role: string }>('SELECT email, role FROM users WHERE id = $1', [
      userId,
    ]);
    const user = rows[0];
    if (!user) throw new NotFoundError('User');
    if (user.role === 'admin') throw new ValidationError('Admin accounts cannot be erased through this endpoint');
    if (user.email.trim().toLowerCase() !== opts.confirmEmail.trim().toLowerCase()) {
      throw new ValidationError('confirmEmail does not match the account email');
    }
    if (userId === opts.actorUserId) throw new ValidationError('You cannot erase your own account');

    const blockers = await this.erasureBlockers(userId);
    if (blockers.length > 0) {
      throw new ConflictError(`Resolve before erasure: ${blockers.join(', ')}`);
    }

    const unusableHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    const erasedAt = new Date().toISOString();

    return transaction(async (client) => {
      const deleted: Record<string, number> = {};
      for (const [table, column] of ERASED_ROWS) {
        if (!(await columnExists(client, table, column))) continue;
        const res = await client.query(`DELETE FROM ${quoteIdent(table)} WHERE ${quoteIdent(column)} = $1`, [userId]);
        if (res.rowCount) deleted[table] = (deleted[table] ?? 0) + res.rowCount;
      }

      const unlinked: Record<string, number> = {};
      for (const [table, column] of UNLINKED_ROWS) {
        if (!(await columnExists(client, table, column))) continue;
        const res = await client.query(
          `UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = NULL WHERE ${quoteIdent(column)} = $1`,
          [userId]
        );
        if (res.rowCount) unlinked[table] = (unlinked[table] ?? 0) + res.rowCount;
      }

      await client.query(
        `UPDATE organizations SET name = 'Erased workspace', status = 'closed', settings = '{}', updated_at = NOW()
         WHERE owner_user_id = $1`,
        [userId]
      );

      await client.query(
        `UPDATE users SET
           email = $2, name = 'Erased user', password_hash = $3, is_active = false, is_email_verified = false,
           avatar_url = NULL, phone = NULL, company = NULL, buyer_vat_id = NULL, buyer_region = NULL,
           email_verification_token = NULL, password_reset_token = NULL, password_reset_expires = NULL,
           last_login_ip = NULL, metadata = jsonb_build_object('gdprErasedAt', $4::text), updated_at = NOW()
         WHERE id = $1`,
        [userId, `erased+${userId}@erased.invalid`, unusableHash, erasedAt]
      );

      const result: ErasureResult = { userId, erasedAt, deleted, unlinked, retained: RETAINED_TABLES };

      if (opts.requestId) {
        await client.query(
          `UPDATE gdpr_requests SET status = 'completed', response_payload = $3, processed_at = NOW()
           WHERE id = $1 AND user_id = $2`,
          [opts.requestId, userId, JSON.stringify({ erasure: result })]
        );
      }

      await client.query(
        `INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, severity, payload)
         VALUES ($1, 'gdpr_erasure', 'user', $2, 'warning', $3)`,
        [opts.actorUserId, userId, JSON.stringify({ reason: opts.reason ?? null, requestId: opts.requestId ?? null, deleted, unlinked })]
      );

      return result;
    });
  }
}
