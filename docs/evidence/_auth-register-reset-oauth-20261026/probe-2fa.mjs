/** Soft 2FA setup/status probe after register+login. */
const WEB = process.env.PROBE_WEB || 'https://omnigrouptech.com';
const stamp = Date.now();
const email = `tfaprobe+${stamp}@example.com`;
const password = `TfaProbe1!${String(stamp).slice(-4)}`;
const out = { ok: true, steps: [] };

function step(name, data) {
  out.steps.push({ name, ...data });
  console.log(JSON.stringify({ name, ...data }));
}

function cookieJar(res, jar) {
  const raw = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of raw) {
    const [pair] = c.split(';');
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  const single = res.headers.get('set-cookie');
  if (single && raw.length === 0) {
    for (const part of single.split(/,(?=[^;]+?=)/)) {
      const [pair] = part.trim().split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  }
}

function cookieHeader(jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function main() {
  const jar = new Map();
  const reg = await fetch(`${WEB}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ name: 'TFA Probe', email, password }),
  });
  cookieJar(reg, jar);
  const regBody = await reg.json();
  step('register', { status: reg.status, ok: regBody.ok === true });
  if (!regBody.ok) out.ok = false;

  const statusRes = await fetch(`${WEB}/api/auth/2fa/status`, {
    headers: { Accept: 'application/json', Cookie: cookieHeader(jar) },
    cache: 'no-store',
  });
  const statusBody = await statusRes.json();
  step('2fa_status', {
    status: statusRes.status,
    ok: statusBody.ok !== false,
    enabled: statusBody.enabled,
    pending: statusBody.pending,
    error: statusBody.error || null,
  });
  if (statusRes.status !== 200) out.ok = false;

  // CSRF for setup
  const csrf = jar.get('og_csrf');
  const setupRes = await fetch(`${WEB}/api/auth/2fa/setup`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Cookie: cookieHeader(jar),
      ...(csrf ? { 'x-csrf-token': csrf } : {}),
    },
  });
  cookieJar(setupRes, jar);
  const setupBody = await setupRes.json();
  step('2fa_setup', {
    status: setupRes.status,
    ok: setupBody.ok === true,
    hasSecret: Boolean(setupBody.secret),
    hasOtpauth: Boolean(setupBody.otpauthUrl),
    error: setupBody.error || null,
  });
  if (setupBody.ok !== true || !setupBody.secret) out.ok = false;

  const fs = await import('fs');
  fs.writeFileSync(new URL('./SUMMARY-2FA.json', import.meta.url), JSON.stringify(out, null, 2));
  process.exit(out.ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
