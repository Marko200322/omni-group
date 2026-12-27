/**
 * Down scripts against a real Postgres: apply every migration to a scratch database, roll back to 059,
 * check the schema matches the 059 schema, then re-apply. Needs a DB role with CREATEDB (DB_* env / defaults).
 */
import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import { config } from '../../config';
import { MIGRATIONS_DIR, listUpVersions, rollbackMigrations } from '../../database/migration-rollback';

const SCRATCH_DB = `atina_rollback_it_${process.pid}`;

function connect(database: string): Client {
  return new Client({
    host: config.database.host,
    port: config.database.port,
    user: config.database.user,
    password: config.database.password,
    database,
  });
}

async function applyUp(client: Client, until?: string): Promise<void> {
  await client.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(50) PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())'
  );
  for (const version of listUpVersions()) {
    if (until && version > until) break;
    const { rows } = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version]);
    if (rows.length) continue;
    await client.query(fs.readFileSync(path.join(MIGRATIONS_DIR, `${version}.sql`), 'utf-8'));
    await client.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [version]);
  }
}

async function schemaSnapshot(client: Client): Promise<string[]> {
  const { rows: cols } = await client.query(
    `SELECT table_name || '.' || column_name || ':' || data_type AS k
     FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1`
  );
  const { rows: idx } = await client.query(
    `SELECT 'index ' || indexname AS k FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1`
  );
  return [...cols, ...idx].map((r) => String(r.k));
}

async function planPrices(client: Client): Promise<Record<string, string>> {
  const { rows } = await client.query(
    `SELECT p.slug || '/' || pp.currency || '/' || pp.billing_cycle AS k, pp.amount::text AS amount
     FROM plan_prices pp JOIN plans p ON p.id = pp.plan_id ORDER BY 1`
  );
  return Object.fromEntries(rows.map((r) => [r.k, r.amount]));
}

describe('migration rollback (real Postgres)', () => {
  let admin: Client;
  let db: Client;

  beforeAll(async () => {
    admin = connect('postgres');
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);
    db = connect(SCRATCH_DB);
    await db.connect();
  });

  afterAll(async () => {
    await db?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin?.end();
  });

  it('rolls 060+ back to the 059 schema and data, then re-applies cleanly', async () => {
    await applyUp(db, '059_order_documents');
    await db.query(
      `INSERT INTO plans (name, slug, price_monthly, price_yearly) VALUES ('Launch', 'starter', 79, 790), ('Growth', 'pro', 249, 2490)`
    );
    await db.query(
      `INSERT INTO plan_prices (plan_id, currency, billing_cycle, amount)
       SELECT p.id, c.currency, c.cycle, c.amount
       FROM plans p JOIN (VALUES
         ('starter', 'EUR', 'monthly', 79), ('starter', 'EUR', 'yearly', 790),
         ('starter', 'USD', 'monthly', 89), ('starter', 'USD', 'yearly', 890),
         ('pro', 'EUR', 'monthly', 249), ('pro', 'EUR', 'yearly', 2490),
         ('pro', 'USD', 'monthly', 279), ('pro', 'USD', 'yearly', 2790)
       ) AS c(slug, currency, cycle, amount) ON c.slug = p.slug`
    );
    const schema059 = await schemaSnapshot(db);
    const prices059 = await planPrices(db);

    await applyUp(db);
    const schemaLatest = await schemaSnapshot(db);
    expect(schemaLatest).not.toEqual(schema059);
    expect((await planPrices(db))['starter/EUR/monthly']).toBe('39.00');

    const { rolledBack } = await rollbackMigrations(db, { target: { to: '059_order_documents' } });
    expect(rolledBack[rolledBack.length - 1]).toBe('060_paypal_webhook_events');
    expect(await schemaSnapshot(db)).toEqual(schema059);
    expect(await planPrices(db)).toEqual(prices059);
    const { rows } = await db.query('SELECT max(version) AS v FROM schema_migrations');
    expect(rows[0].v).toBe('059_order_documents');

    await applyUp(db);
    expect(await schemaSnapshot(db)).toEqual(schemaLatest);
  });

  it('063 down refuses while PayPal subscriptions exist and leaves the database untouched', async () => {
    const { rows: users } = await db.query(
      `INSERT INTO users (email, password_hash, name) VALUES ('renewal@example.com', 'x', 'Renewal') RETURNING id`
    );
    await db.query(
      `INSERT INTO recurring_subscriptions (user_id, plan_key, variant, amount, currency, status)
       VALUES ($1, 'care-plan', 'basic', 49, 'EUR', 'active')`,
      [users[0].id]
    );
    await expect(rollbackMigrations(db, { target: { to: '062_client_site_custom_domains' } })).rejects.toThrow(
      /Rollback of 063_paypal_subscriptions failed and was undone: recurring_subscriptions is not empty/
    );
    const versions = async () => (await db.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version);
    expect(await versions()).toContain('063_paypal_subscriptions');
    expect((await db.query('SELECT COUNT(*)::int AS n FROM recurring_subscriptions')).rows[0].n).toBe(1);

    await db.query('DELETE FROM recurring_subscriptions');
    await rollbackMigrations(db, { target: { to: '062_client_site_custom_domains' } });
    expect(await versions()).not.toContain('063_paypal_subscriptions');
    const { rows } = await db.query(`SELECT to_regclass('public.recurring_subscriptions') AS t`);
    expect(rows[0].t).toBeNull();
  });
});
