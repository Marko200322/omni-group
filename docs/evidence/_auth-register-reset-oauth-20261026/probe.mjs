/**
 * Soft auth probe: register, forgot/reset, oauth providers gate, 2FA status route.
 * Usage: node docs/evidence/_auth-register-reset-oauth-20261026/probe.mjs
 */
const WEB = process.env.PROBE_WEB || 'https://omnigrouptech.com';
const stamp = Date.now();
const email = `authprobe+${stamp}@example.com`;
const password = `AuthProbe1!${String(stamp).slice(-4)}`;
const out = { ok: true, web: WEB, stamp, steps: [] };

function step(name, data) {
  out.steps.push({ name, ...data, at: new Date().toISOString() });
  console.log(JSON.stringify({ name, ...data }));
}

async function json(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers || {}) },
    redirect: 'manual',
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body, headers: res.headers };
}

async function main() {
  const providers = await json(`${WEB}/api/auth/oauth/providers`);
  step('oauth_providers', {
    status: providers.status,
    providers: providers.body?.providers ?? null,
    note: 'empty providers = honest gate until GOOGLE_/GITHUB_OAUTH_* set',
  });

  const reg = await json(`${WEB}/api/auth/register`, {
    method: 'POST',
    body: JSON.stringify({ name: 'Auth Probe', email, password, company: 'Probe Co' }),
  });
  step('register', {
    status: reg.status,
    ok: reg.body?.ok === true,
    error: reg.body?.error || null,
    hasRedirect: Boolean(reg.body?.redirectTo),
  });
  if (reg.body?.ok !== true) out.ok = false;

  const forgot = await json(`${WEB}/api/auth/forgot-password`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
  const devToken = forgot.body?.devToken || null;
  step('forgot_password', {
    status: forgot.status,
    ok: forgot.body?.ok === true,
    hasDevToken: Boolean(devToken),
    message: forgot.body?.message || null,
  });
  if (forgot.body?.ok !== true) out.ok = false;

  if (devToken) {
    const newPass = `AuthProbe2!${String(stamp).slice(-4)}`;
    const reset = await json(`${WEB}/api/auth/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ token: devToken, password: newPass }),
    });
    step('reset_password', {
      status: reset.status,
      ok: reset.body?.ok === true,
      error: reset.body?.error || null,
    });
    if (reset.body?.ok !== true) out.ok = false;

    const login = await json(`${WEB}/api/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ email, password: newPass }),
    });
    step('login_after_reset', {
      status: login.status,
      ok: login.body?.ok === true,
      requiresTwoFactor: login.body?.requiresTwoFactor === true,
      error: login.body?.error || null,
    });
    if (login.body?.ok !== true) out.ok = false;
  } else {
    step('reset_password', {
      skipped: true,
      reason: 'no_devToken_email_likely_sent_or_expose_off',
    });
    const login = await json(`${WEB}/api/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    step('login_after_register', {
      status: login.status,
      ok: login.body?.ok === true,
      requiresTwoFactor: login.body?.requiresTwoFactor === true,
      error: login.body?.error || null,
    });
    if (login.body?.ok !== true) out.ok = false;
  }

  const oauthStart = await fetch(`${WEB}/api/auth/oauth/google`, { redirect: 'manual' });
  step('oauth_google_start', {
    status: oauthStart.status,
    location: oauthStart.headers.get('location') || null,
    note: '302 to accounts.google.com when configured; else redirect login?oauth=not_configured',
  });

  const fs = await import('fs');
  const path = new URL('./SUMMARY.json', import.meta.url);
  fs.writeFileSync(path, JSON.stringify(out, null, 2));
  console.log('WROTE', path.pathname);
  process.exit(out.ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
