/**
 * Refresh-token rotation against a real Postgres (migration 053).
 * Requires the DB from .env / env-aggregator (DB_NAME can point at a scratch database).
 */
import http from 'http';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import express from 'express';
import 'express-async-errors';
import { AuthModule } from '../../modules/auth/auth.module';
import { closePool, query } from '../../database/connection';
import { config } from '../../config';
import { sendError } from '../../utils/response';
import { AppError } from '../../utils/errors';

function buildTestApp() {
  const app = express();
  app.use(express.json());
  const authModule = new AuthModule();
  app.use('/api/v1/auth', authModule.router);
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof AppError) {
      return sendError(res, err.message, err.statusCode, err.code, err.details);
    }
    return sendError(res, err.message || 'Error', 500);
  });
  return { app, authModule };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Auth refresh rotation (Postgres)', () => {
  let server: http.Server;
  const email = `rotation-${crypto.randomUUID()}@example.test`;
  const password = 'Rotation@12345';
  const originalGrace = config.jwt.refreshReuseGraceSeconds;

  beforeAll(async () => {
    const { app, authModule } = buildTestApp();
    await authModule.initialize();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const hash = await bcrypt.hash(password, 4);
    await query(
      `INSERT INTO users (email, password_hash, name, is_email_verified) VALUES ($1, $2, 'Rotation Test', true)`,
      [email, hash],
    );
  });

  afterAll(async () => {
    config.jwt.refreshReuseGraceSeconds = originalGrace;
    await query('UPDATE users SET active_organization_id = NULL WHERE email = $1', [email]);
    await query('DELETE FROM organizations WHERE owner_user_id = (SELECT id FROM users WHERE email = $1)', [email]);
    await query('DELETE FROM users WHERE email = $1', [email]);
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await closePool();
  });

  async function login(rememberMe = false): Promise<{ accessToken: string; refreshToken: string }> {
    const res = await request(server).post('/api/v1/auth/login').send({ email, password, rememberMe });
    expect(res.status).toBe(200);
    return res.body.data;
  }

  const refresh = (refreshToken: string) =>
    request(server).post('/api/v1/auth/refresh').send({ refreshToken });

  const sessionActive = async (refreshToken: string) => {
    const res = await request(server).post('/api/v1/auth/session-active').send({ refreshToken });
    return res.body.data?.active as boolean;
  };

  it('rotates, keeps the family and the remember-me lifetime', async () => {
    config.jwt.refreshReuseGraceSeconds = 30;
    const first = await login(true);
    const res = await refresh(first.refreshToken);
    expect(res.status).toBe(200);
    expect(res.body.data.refreshToken).not.toBe(first.refreshToken);

    const { rows } = await query<{ family_id: string; remember_me: boolean; expires_at: Date; is_revoked: boolean }>(
      `SELECT family_id, remember_me, expires_at, is_revoked FROM refresh_tokens
       WHERE user_id = (SELECT id FROM users WHERE email = $1)
       ORDER BY created_at DESC, is_revoked ASC LIMIT 2`,
      [email],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].family_id).toBe(rows[1].family_id);
    expect(rows.every((r) => r.remember_me)).toBe(true);
    const active = rows.find((r) => !r.is_revoked)!;
    expect((new Date(active.expires_at).getTime() - Date.now()) / 86_400_000).toBeGreaterThan(89);
  });

  it('lets exactly one of two concurrent refreshes win, and keeps the session', async () => {
    config.jwt.refreshReuseGraceSeconds = 30;
    const s = await login();
    const [a, b] = await Promise.all([refresh(s.refreshToken), refresh(s.refreshToken)]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 401]);
    const loser = a.status === 401 ? a : b;
    const winner = a.status === 200 ? a : b;
    expect(loser.body.error.code).toBe('REFRESH_TOKEN_SUPERSEDED');

    // The old cookie is still "active" during the grace window so a parallel request is not logged out.
    expect(await sessionActive(s.refreshToken)).toBe(true);
    const next = await refresh(winner.body.data.refreshToken);
    expect(next.status).toBe(200);
  });

  it('revokes the whole session when a rotated token is replayed after the grace window', async () => {
    config.jwt.refreshReuseGraceSeconds = 1;
    const s = await login();
    const rotated = await refresh(s.refreshToken);
    expect(rotated.status).toBe(200);
    const current = rotated.body.data.refreshToken as string;

    await sleep(1500);
    const replay = await refresh(s.refreshToken);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('AUTHENTICATION_ERROR');

    // The legitimate holder's newer token is now dead too.
    expect(await sessionActive(current)).toBe(false);
    expect((await refresh(current)).status).toBe(401);

    const audit = await query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM audit_events
       WHERE event_type = 'auth_refresh_token_reuse'
         AND actor_user_id = (SELECT id FROM users WHERE email = $1)`,
      [email],
    );
    expect(Number(audit.rows[0].c)).toBeGreaterThanOrEqual(1);
  });

  it('logout ends every rotation of that login but not other logins', async () => {
    config.jwt.refreshReuseGraceSeconds = 30;
    const s1 = await login();
    const s2 = await login();
    const r1 = await refresh(s1.refreshToken);
    const latest = r1.body.data.refreshToken as string;

    const out = await request(server).post('/api/v1/auth/logout').send({ refreshToken: latest });
    expect(out.status).toBe(200);
    expect(await sessionActive(latest)).toBe(false);
    // The rotated-away token is not "active within grace" once its session is gone.
    expect(await sessionActive(s1.refreshToken)).toBe(false);
    expect(await sessionActive(s2.refreshToken)).toBe(true);
  });

  it('rejects unknown tokens', async () => {
    const res = await refresh('not-a-real-token');
    expect(res.status).toBe(401);
  });
});
