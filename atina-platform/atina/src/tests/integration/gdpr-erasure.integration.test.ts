/**
 * GDPR export + erasure against a real Postgres (migrated dev/test database from DB_* env).
 * Invoices, payments and contracts must survive erasure unchanged; account data must not.
 */
import { closePool, query } from '../../database/connection';
import {
  ERASED_ROWS,
  GdprDataSubjectService,
  RETAINED_TABLES,
  SUBJECT_COLUMNS,
  UNLINKED_ROWS,
} from '../../modules/gdpr/service/gdpr-data-subject.service';

const USER_ID = '7a1d0e3c-5b2f-4c8e-9d41-2f6b8c0e9a11';
const ADMIN_ID = '7a1d0e3c-5b2f-4c8e-9d41-2f6b8c0e9a12';
const EMAIL = 'gdpr.erasure.it@example.com';
const BILLING = { clientName: 'Ana Buyer', clientEmail: EMAIL, buyerCompany: 'Buyer GmbH', buyerVatId: 'DE123456789' };

async function cleanup(): Promise<void> {
  await query('DELETE FROM audit_events WHERE entity_id = $1', [USER_ID]);
  await query('DELETE FROM organizations WHERE owner_user_id = ANY($1)', [[USER_ID, ADMIN_ID]]);
  await query('DELETE FROM users WHERE id = ANY($1)', [[USER_ID, ADMIN_ID]]);
}

describe('GDPR erasure (real Postgres)', () => {
  const service = new GdprDataSubjectService();

  beforeAll(async () => {
    await cleanup();
    await query(
      `INSERT INTO users (id, email, password_hash, name, role, phone, company, buyer_country, buyer_vat_id, last_login_ip)
       VALUES ($1, $2, 'x', 'Ana Buyer', 'user', '+49 1', 'Buyer GmbH', 'DE', 'DE123456789', '203.0.113.7'),
              ($3, 'gdpr.admin.it@example.com', 'x', 'Admin', 'admin', NULL, NULL, NULL, NULL, NULL)`,
      [USER_ID, EMAIL, ADMIN_ID]
    );
    await query(`INSERT INTO organizations (name, slug, owner_user_id) VALUES ('Buyer GmbH', $1, $2)`, [
      `workspace-${USER_ID.replace(/-/g, '')}`,
      USER_ID,
    ]);
    const { rows: pay } = await query<{ id: string }>(
      `INSERT INTO payments (user_id, amount, currency, provider, status) VALUES ($1, 490, 'EUR', 'manual', 'completed') RETURNING id`,
      [USER_ID]
    );
    await query(
      `INSERT INTO invoices (invoice_number, user_id, payment_id, amount, total_amount, currency, status, billing_details)
       VALUES ('IT-GDPR-1', $1, $2, 490, 490, 'EUR', 'paid', $3)`,
      [USER_ID, pay[0].id, JSON.stringify(BILLING)]
    );
    await query(
      `INSERT INTO order_documents (user_id, payment_id, kind, number, pdf_path, pdf_sha256, status, accepted_ip)
       VALUES ($1, $2, 'order_form', 'OF-IT-1', '/tmp/of.pdf', $3, 'accepted', '203.0.113.7')`,
      [USER_ID, pay[0].id, 'a'.repeat(64)]
    );
    await query(`INSERT INTO crm_contacts (user_id, first_name, email) VALUES ($1, 'Lead', 'lead@example.com')`, [USER_ID]);
    await query(`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, 'h', NOW() + interval '1 day')`, [
      USER_ID,
    ]);
    await query(`INSERT INTO notifications (user_id, type, title, message) VALUES ($1, 'info', 't', 'm')`, [USER_ID]);
    await query(`INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id) VALUES ($1, 'login', 'user', 'x')`, [
      USER_ID,
    ]);
  });

  afterAll(async () => {
    await cleanup();
    await closePool();
  });

  it('exports the account with its invoices and redacted secrets', async () => {
    const out = await service.exportUser(USER_ID);
    expect(out.subject).toMatchObject({ email: EMAIL, password_hash: '[redacted]' });
    expect(out.records['invoices.user_id'].rows[0]).toMatchObject({ invoice_number: 'IT-GDPR-1' });
    expect(out.records['refresh_tokens.user_id'].rows[0]).toMatchObject({ token_hash: '[redacted]' });
    expect(out.records['crm_contacts.user_id'].rows).toHaveLength(1);
  });

  it('anonymizes the account and keeps invoices, payments and contracts unchanged', async () => {
    const result = await service.eraseUser(USER_ID, { confirmEmail: EMAIL, actorUserId: ADMIN_ID, reason: 'it' });
    expect(result.deleted).toMatchObject({ crm_contacts: 1, refresh_tokens: 1, notifications: 1 });

    const { rows: users } = await query(`SELECT * FROM users WHERE id = $1`, [USER_ID]);
    expect(users[0]).toMatchObject({
      email: `erased+${USER_ID}@erased.invalid`,
      name: 'Erased user',
      phone: null,
      company: null,
      buyer_vat_id: null,
      last_login_ip: null,
      is_active: false,
    });

    const { rows: inv } = await query(`SELECT billing_details, total_amount FROM invoices WHERE invoice_number = 'IT-GDPR-1'`);
    expect(inv[0].billing_details).toEqual(BILLING);
    expect((await query(`SELECT 1 FROM payments WHERE user_id = $1 AND status = 'completed'`, [USER_ID])).rows).toHaveLength(1);
    expect((await query(`SELECT 1 FROM order_documents WHERE number = 'OF-IT-1'`)).rows).toHaveLength(1);
    expect((await query(`SELECT name, status FROM organizations WHERE owner_user_id = $1`, [USER_ID])).rows[0]).toEqual({
      name: 'Erased workspace',
      status: 'closed',
    });
    expect((await query(`SELECT 1 FROM audit_events WHERE actor_user_id = $1`, [USER_ID])).rows).toHaveLength(0);
    expect((await query(`SELECT 1 FROM audit_events WHERE event_type = 'gdpr_erasure' AND entity_id = $1`, [USER_ID])).rows).toHaveLength(1);
  });

  it('classifies every column that points at a user (new tables must pick erase, unlink or retain)', async () => {
    const { rows } = await query<{ ref: string }>(
      `SELECT DISTINCT c.table_name || '.' || c.column_name AS ref
         FROM information_schema.columns c
         JOIN information_schema.tables t USING (table_schema, table_name)
        WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.data_type = 'uuid'
          AND c.column_name = ANY($1) AND c.table_name <> 'users'
       UNION
       SELECT DISTINCT kcu.table_name || '.' || kcu.column_name
         FROM information_schema.referential_constraints rc
         JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = rc.constraint_name
         JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = rc.constraint_name
        WHERE ccu.table_name = 'users' AND kcu.table_schema = 'public'`,
      [[...SUBJECT_COLUMNS]]
    );
    const classified = new Set([
      ...ERASED_ROWS.map(([t, c]) => `${t}.${c}`),
      ...UNLINKED_ROWS.map(([t, c]) => `${t}.${c}`),
      'organizations.owner_user_id',
    ]);
    const retained = new Set<string>(RETAINED_TABLES);
    const unclassified = rows.map((r) => r.ref).filter((ref) => !classified.has(ref) && !retained.has(ref.split('.')[0]));
    expect(unclassified).toEqual([]);
  });

  it('refuses a second erasure because the confirmation email no longer matches', async () => {
    await expect(service.eraseUser(USER_ID, { confirmEmail: EMAIL, actorUserId: ADMIN_ID })).rejects.toThrow('does not match');
  });
});
