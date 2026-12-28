/**
 * Silent refresh (src/lib/session-refresh.ts), loaded from the real TS source.
 * Run: node scripts/test-session-refresh.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src/lib/session-refresh.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const {
  jwtExpiry,
  accessTokenNeedsRefresh,
  refreshSessionOnce,
  resetRefreshCache,
  SESSION_TTL_MS,
  REMEMBER_ME_SESSION_TTL_MS,
} = mod;

let passed = 0;
async function test(name, fn) {
  resetRefreshCache();
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const b64u = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const jwt = (exp) => `${b64u({ alg: 'HS256' })}.${b64u({ userId: 'u1', exp })}.sig`;
const nowSec = () => Math.floor(Date.now() / 1000);
const session = (over = {}) => ({
  demo: false,
  accessToken: jwt(nowSec() + 60),
  refreshToken: 'rt-1',
  exp: Date.now() + 1000,
  ...over,
});

await test('reads exp from a JWT and tolerates junk', () => {
  assert.equal(jwtExpiry(jwt(123)), 123);
  assert.equal(jwtExpiry('not.a.jwt'), null);
  assert.equal(jwtExpiry(''), null);
  assert.equal(jwtExpiry(undefined), null);
});

await test('refreshes ahead of expiry, never for demo or tokenless sessions', () => {
  assert.equal(accessTokenNeedsRefresh(session({ accessToken: jwt(nowSec() + 60) })), true);
  assert.equal(accessTokenNeedsRefresh(session({ accessToken: jwt(nowSec() - 5) })), true);
  assert.equal(accessTokenNeedsRefresh(session({ accessToken: jwt(nowSec() + 900) })), false);
  assert.equal(accessTokenNeedsRefresh(session({ demo: true })), false);
  assert.equal(accessTokenNeedsRefresh(session({ refreshToken: undefined })), false);
  assert.equal(accessTokenNeedsRefresh(session({ accessToken: undefined })), true);
});

await test('caps the refresh-ahead window at a quarter of the token lifetime', () => {
  const now = nowSec();
  const tok = (iat, exp) => `${b64u({ alg: 'HS256' })}.${b64u({ iat, exp })}.sig`;
  // 15 minute token: 2 minute window.
  assert.equal(accessTokenNeedsRefresh(session({ accessToken: tok(now - 800, now + 100) })), true);
  assert.equal(accessTokenNeedsRefresh(session({ accessToken: tok(now - 700, now + 200) })), false);
  // 30 second token: 7 second window, so a fresh one is not refreshed on every request.
  assert.equal(accessTokenNeedsRefresh(session({ accessToken: tok(now, now + 30) })), false);
  assert.equal(accessTokenNeedsRefresh(session({ accessToken: tok(now - 25, now + 5) })), true);
});

await test('parallel callers with one refresh token share a single upstream call', async () => {
  let calls = 0;
  const transport = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return { status: 200, accessToken: 'a2', refreshToken: 'rt-2' };
  };
  const results = await Promise.all([1, 2, 3, 4].map(() => refreshSessionOnce(session(), transport)));
  assert.equal(calls, 1);
  for (const r of results) {
    assert.equal(r.status, 'refreshed');
    assert.equal(r.session.refreshToken, 'rt-2');
    assert.equal(r.session.accessToken, 'a2');
  }
});

await test('a late caller still holding the old token gets the new tokens, not a replay', async () => {
  let calls = 0;
  const transport = async () => {
    calls += 1;
    return { status: 200, accessToken: 'a2', refreshToken: 'rt-2' };
  };
  await refreshSessionOnce(session(), transport);
  const late = await refreshSessionOnce(session({ user: { email: 'tab-2' } }), transport);
  assert.equal(calls, 1);
  assert.equal(late.status, 'refreshed');
  assert.equal(late.session.refreshToken, 'rt-2');
  assert.equal(late.session.user.email, 'tab-2');
});

await test('carries the admin 2FA enrollment flag from Atina, and clears it once satisfied', async () => {
  const required = async () => ({ status: 200, accessToken: 'a2', refreshToken: 'rt-2', twoFactorEnrollmentRequired: true });
  const r1 = await refreshSessionOnce(session({ user: { email: 'admin@x' } }), required);
  assert.equal(r1.session.user.mfaEnrollmentRequired, true);
  const late = await refreshSessionOnce(session({ user: { email: 'admin@x', name: 'late' } }), required);
  assert.equal(late.session.user.mfaEnrollmentRequired, true);
  assert.equal(late.session.user.name, 'late');
  resetRefreshCache();
  const ok = async () => ({ status: 200, accessToken: 'a3', refreshToken: 'rt-3' });
  const r2 = await refreshSessionOnce(session({ user: { email: 'admin@x', mfaEnrollmentRequired: true } }), ok);
  assert.equal('mfaEnrollmentRequired' in r2.session.user, false);
});

await test('slides the cookie lifetime, longer with remember-me', async () => {
  const transport = async () => ({ status: 200, accessToken: 'a2', refreshToken: 'rt-2' });
  const r1 = await refreshSessionOnce(session(), transport);
  assert.ok(Math.abs(r1.session.exp - (Date.now() + SESSION_TTL_MS)) < 5000);
  resetRefreshCache();
  const r2 = await refreshSessionOnce(session({ rememberMe: true }), transport);
  assert.ok(Math.abs(r2.session.exp - (Date.now() + REMEMBER_ME_SESSION_TTL_MS)) < 5000);
});

await test('maps upstream answers: superseded, invalid, unavailable', async () => {
  assert.equal(
    (await refreshSessionOnce(session(), async () => ({ status: 401, code: 'REFRESH_TOKEN_SUPERSEDED' }))).status,
    'superseded',
  );
  resetRefreshCache();
  assert.equal(
    (await refreshSessionOnce(session(), async () => ({ status: 401, code: 'AUTHENTICATION_ERROR' }))).status,
    'invalid',
  );
  resetRefreshCache();
  assert.equal((await refreshSessionOnce(session(), async () => ({ status: 502 }))).status, 'unavailable');
  resetRefreshCache();
  assert.equal(
    (await refreshSessionOnce(session(), async () => {
      throw new Error('ECONNREFUSED');
    })).status,
    'unavailable',
  );
});

await test('an unavailable upstream is retried on the next request instead of being cached', async () => {
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    return calls === 1 ? { status: 503 } : { status: 200, accessToken: 'a2', refreshToken: 'rt-2' };
  };
  assert.equal((await refreshSessionOnce(session(), flaky)).status, 'unavailable');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal((await refreshSessionOnce(session(), flaky)).status, 'refreshed');
  assert.equal(calls, 2);
});

await test('demo sessions are never refreshed', async () => {
  let calls = 0;
  const r = await refreshSessionOnce(session({ demo: true }), async () => {
    calls += 1;
    return { status: 200 };
  });
  assert.equal(r.status, 'invalid');
  assert.equal(calls, 0);
});

console.log(`\n${passed} passed`);
