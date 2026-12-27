import http from 'http';
import express from 'express';
import request from 'supertest';
import 'express-async-errors';

type Call = { text: string; params?: unknown[] };

// eslint-disable-next-line no-var
var db: {
  calls: Call[];
  txCalls: Call[];
  handler: (text: string, params?: unknown[]) => { rows: Array<Record<string, unknown>>; rowCount?: number };
};

jest.mock('../../database/connection', () => {
  db = { calls: [], txCalls: [], handler: () => ({ rows: [] }) };
  const run = (log: Call[]) => async (text: string, params?: unknown[]) => {
    log.push({ text, params });
    const res = db.handler(text, params);
    return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
  };
  return {
    query: jest.fn((text: string, params?: unknown[]) => run(db.calls)(text, params)),
    transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn({ query: run(db.txCalls) })),
  };
});

let userRole: 'user' | 'admin' = 'admin';
jest.mock('../../api/middleware/auth.middleware', () => ({
  authenticate: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user?: unknown }).user = { userId: 'admin-1', role: userRole, email: 'admin@x.io' };
    next();
  },
  requireAdmin: (_req: express.Request, _res: express.Response, next: express.NextFunction) => {
    if (userRole !== 'admin') return next(new (jest.requireActual('../../utils/errors').AppError)('Forbidden', 403));
    return next();
  },
}));

import { GdprDataSubjectService, RETAINED_TABLES, EXPORT_ROW_LIMIT } from '../../modules/gdpr/service/gdpr-data-subject.service';
import { GdprModule } from '../../modules/gdpr/gdpr.module';
import { AppError } from '../../utils/errors';
import { sendError } from '../../utils/response';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const customer = { id: USER_ID, email: 'Buyer@Example.com', role: 'user', password_hash: '$2a$hash', name: 'Ana' };

function defaultHandler(overrides: { user?: Record<string, unknown> | null; blockers?: Record<string, string> } = {}) {
  return (text: string): { rows: Array<Record<string, unknown>>; rowCount?: number } => {
    if (text.startsWith('SELECT * FROM users')) return { rows: overrides.user === null ? [] : [overrides.user ?? customer] };
    if (text.startsWith('SELECT email, role FROM users')) return { rows: overrides.user === null ? [] : [overrides.user ?? customer] };
    if (text.includes("'active subscription' AS kind")) {
      const b = overrides.blockers ?? {};
      return {
        rows: ['active subscription', 'PayPal automatic renewal', 'payment in progress', 'published client site', 'workspace with other members'].map(
          (kind) => ({ kind, n: b[kind] ?? '0' })
        ),
      };
    }
    if (text.startsWith('SELECT to_regclass')) return { rows: [{ t: 'x', c: true }] };
    if (text.includes('information_schema.columns')) {
      return {
        rows: [
          { table_name: 'invoices', column_name: 'user_id' },
          { table_name: 'refresh_tokens', column_name: 'user_id' },
          { table_name: 'crm_contacts', column_name: 'user_id' },
        ],
      };
    }
    if (text.startsWith('SELECT * FROM "invoices"')) return { rows: [{ id: 'inv-1', invoice_number: 'INV-1' }] };
    if (text.startsWith('SELECT * FROM "refresh_tokens"')) return { rows: [{ id: 'rt-1', token_hash: 'abc' }] };
    if (text.startsWith('SELECT * FROM "crm_contacts"')) {
      return { rows: Array.from({ length: EXPORT_ROW_LIMIT + 1 }, (_, i) => ({ id: `c${i}` })) };
    }
    if (text.startsWith('DELETE FROM "crm_contacts"')) return { rows: [], rowCount: 3 };
    return { rows: [], rowCount: 0 };
  };
}

beforeEach(() => {
  db.calls = [];
  db.txCalls = [];
  db.handler = defaultHandler();
  userRole = 'admin';
});

describe('GdprDataSubjectService.exportUser', () => {
  it('exports every table that references the person, with secrets redacted and large tables capped', async () => {
    const out = await new GdprDataSubjectService().exportUser(USER_ID);
    expect(out.subject.password_hash).toBe('[redacted]');
    expect(out.subject.email).toBe('Buyer@Example.com');
    expect(Object.keys(out.records)).toEqual(['invoices.user_id', 'refresh_tokens.user_id', 'crm_contacts.user_id']);
    expect(out.records['refresh_tokens.user_id'].rows[0].token_hash).toBe('[redacted]');
    expect(out.records['crm_contacts.user_id']).toMatchObject({ truncated: true });
    expect(out.records['crm_contacts.user_id'].rows).toHaveLength(EXPORT_ROW_LIMIT);
    expect(out.retainedOnErasure).toEqual(RETAINED_TABLES);
  });

  it('404s for an unknown user', async () => {
    db.handler = defaultHandler({ user: null });
    await expect(new GdprDataSubjectService().exportUser(USER_ID)).rejects.toThrow('User not found');
  });
});

describe('GdprDataSubjectService.eraseUser', () => {
  const opts = { confirmEmail: ' buyer@example.com ', actorUserId: 'admin-1', reason: 'Art. 17 request' };

  it('anonymizes the account, deletes workspace data and never touches invoices or contracts', async () => {
    const result = await new GdprDataSubjectService().eraseUser(USER_ID, { ...opts, requestId: 'req-1' });

    expect(result.deleted).toEqual(expect.objectContaining({ crm_contacts: 3 }));
    const writes = db.txCalls.filter((c) => /^(DELETE|UPDATE|INSERT)/.test(c.text.trim()));
    for (const table of RETAINED_TABLES.filter((t) => t !== 'gdpr_requests')) {
      expect(writes.filter((c) => new RegExp(`\\b"?${table}"?\\b`).test(c.text.split('WHERE')[0]))).toEqual([]);
    }
    const userUpdate = writes.find((c) => c.text.includes('UPDATE users SET'));
    expect(userUpdate?.params?.[1]).toBe(`erased+${USER_ID}@erased.invalid`);
    expect(String(userUpdate?.params?.[2])).toMatch(/^\$2[aby]\$/);
    expect(userUpdate?.text).toContain("name = 'Erased user'");
    expect(userUpdate?.text).toContain('is_active = false');
    expect(writes.some((c) => c.text.startsWith('DELETE FROM "refresh_tokens"'))).toBe(true);
    expect(writes.some((c) => c.text.includes('UPDATE "audit_events" SET "actor_user_id" = NULL'))).toBe(true);
    expect(writes.find((c) => c.text.includes('UPDATE gdpr_requests'))?.params?.slice(0, 2)).toEqual(['req-1', USER_ID]);
    expect(writes.find((c) => c.text.includes('INSERT INTO audit_events'))?.params?.[0]).toBe('admin-1');
  });

  it.each([
    ['an admin account', { user: { ...customer, role: 'admin' } }, opts, 'Admin accounts'],
    ['a mistyped email', {}, { ...opts, confirmEmail: 'other@example.com' }, 'does not match'],
    ['the acting admin', { user: { ...customer, id: 'admin-1' } }, { ...opts, actorUserId: USER_ID }, 'your own account'],
  ])('refuses %s', async (_label, handlerOpts, eraseOpts, message) => {
    db.handler = defaultHandler(handlerOpts as Parameters<typeof defaultHandler>[0]);
    await expect(new GdprDataSubjectService().eraseUser(USER_ID, eraseOpts)).rejects.toThrow(message);
    expect(db.txCalls).toEqual([]);
  });

  it('refuses while a subscription is active or money is in flight', async () => {
    db.handler = defaultHandler({
      blockers: { 'active subscription': '1', 'PayPal automatic renewal': '1', 'payment in progress': '2' },
    });
    await expect(new GdprDataSubjectService().eraseUser(USER_ID, opts)).rejects.toMatchObject({
      statusCode: 409,
      message: 'Resolve before erasure: active subscription (1), PayPal automatic renewal (1), payment in progress (2)',
    });
    expect(db.txCalls).toEqual([]);
  });
});

describe('GDPR admin routes', () => {
  let server: http.Server;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    const m = new GdprModule();
    await m.initialize();
    app.use('/gdpr', m.router);
    app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err instanceof AppError) return sendError(res, err.message, err.statusCode, err.code, err.details);
      return sendError(res, err.message || 'Error', 500);
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('export and erase are admin-only', async () => {
    userRole = 'user';
    expect((await request(server).get(`/gdpr/admin/users/${USER_ID}/export`)).status).toBe(403);
    expect(
      (await request(server).post(`/gdpr/admin/users/${USER_ID}/erase`).send({ confirmEmail: 'buyer@example.com' })).status
    ).toBe(403);
  });

  it('export returns a JSON attachment', async () => {
    const res = await request(server).get(`/gdpr/admin/users/${USER_ID}/export`);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain(`gdpr-export-${USER_ID}.json`);
    expect(res.body.data.records['invoices.user_id'].rows[0].invoice_number).toBe('INV-1');
  });

  it('erase requires the confirmation email and a uuid', async () => {
    expect((await request(server).post(`/gdpr/admin/users/${USER_ID}/erase`).send({})).status).toBe(400);
    expect((await request(server).post('/gdpr/admin/users/not-a-uuid/erase').send({ confirmEmail: 'a@b.co' })).status).toBe(400);
    const ok = await request(server).post(`/gdpr/admin/users/${USER_ID}/erase`).send({ confirmEmail: 'buyer@example.com' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.retained).toContain('invoices');
  });
});
