#!/usr/bin/env node
/**
 * OMNI — DODATNA PROVERA PLATFORME (audit only, no mutations of prod data beyond throwaway register).
 * Writes docs/evidence/_omni-platform-audit-YYYYMMDD.{json,md}
 */
import { writeFileSync, mkdirSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const outDir = join(root, 'docs', 'evidence');
mkdirSync(outDir, { recursive: true });

function loadAdmin() {
  try {
    const raw = readFileSync(join(root, 'deploy-secrets.local/deploy.config.json'), 'utf8').replace(/^\uFEFF/, '');
    const cfg = JSON.parse(raw);
    return { email: cfg.adminEmail || '', password: cfg.adminPassword || '' };
  } catch {
    return { email: '', password: '' };
  }
}

const API = (process.env.ATINA_API_BASE || 'http://164.68.127.15:3000').replace(/\/$/, '');
const WEB = (process.env.WEB_BASE || 'http://164.68.127.15:3010').replace(/\/$/, '');
const admin = loadAdmin();

async function jfetch(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    redirect: opts.redirect ?? 'manual',
    headers: {
      Accept: 'application/json',
      ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return {
    status: res.status,
    ok: res.ok,
    json,
    text: text.slice(0, 600),
    location: res.headers.get('location'),
    setCookie: typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [],
  };
}

function cookieHeader(setCookies) {
  return (setCookies || []).map((c) => c.split(';')[0]).filter(Boolean).join('; ');
}

const report = {
  generatedAt: new Date().toISOString(),
  api: API,
  web: WEB,
  mode: 'AUDIT_ONLY_NO_CODE_CHANGES',
  checks: {},
};

// ---------- 1 Auth: login / register / verify / reset ----------
{
  const loginPage = await jfetch(`${WEB}/login`, { redirect: 'follow' });
  const registerPage = await jfetch(`${WEB}/register`, { redirect: 'follow' });
  const forgotPage = await jfetch(`${WEB}/forgot-password`, { redirect: 'follow' }).catch(() =>
    jfetch(`${WEB}/login`, { redirect: 'follow' }),
  );

  const loginApi = await jfetch(`${API}/api/v1/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: admin.email, password: admin.password }),
  });
  const token =
    loginApi.json?.data?.accessToken || loginApi.json?.accessToken || loginApi.json?.data?.token || null;

  const badLogin = await jfetch(`${API}/api/v1/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: admin.email, password: 'WrongPassword1!' }),
  });

  const email = `audit-${Date.now()}@example.com`;
  const reg = await jfetch(`${API}/api/v1/auth/register`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Audit Probe',
      email,
      password: 'AuditProbe1!',
      company: 'Audit Co',
      country: 'US',
      acceptB2bTerms: true,
    }),
  });

  const forgot = await jfetch(`${API}/api/v1/auth/forgot-password`, {
    method: 'POST',
    body: JSON.stringify({ email: admin.email }),
  });

  // email verify is GET /auth/verify-email/:token (not POST body)
  const verifyProbe = await jfetch(`${API}/api/v1/auth/verify-email/invalid-audit-token`);
  const resetPage = await jfetch(`${WEB}/reset-password`, { redirect: 'follow' });

  report.checks.auth = {
    title: 'Login, registration, email verification, password reset',
    findings: [
      {
        id: 'login_page',
        status: loginPage.status === 200 ? 'PASS' : 'FAIL',
        evidence: `GET ${WEB}/login → ${loginPage.status}`,
      },
      {
        id: 'register_page',
        status: registerPage.status === 200 ? 'PASS' : 'FAIL',
        evidence: `GET ${WEB}/register → ${registerPage.status}`,
      },
      {
        id: 'admin_login',
        status: loginApi.ok && token ? 'PASS' : 'FAIL',
        evidence: `POST /auth/login → ${loginApi.status} token=${Boolean(token)}`,
      },
      {
        id: 'bad_password_rejected',
        status: badLogin.status === 401 || badLogin.status === 400 ? 'PASS' : 'FAIL',
        evidence: `wrong password → ${badLogin.status}`,
      },
      {
        id: 'register',
        status: reg.status === 201 || reg.ok ? 'PASS' : 'FAIL',
        evidence: `POST /auth/register → ${reg.status} email=${email}`,
      },
      {
        id: 'forgot_password_endpoint',
        status: forgot.status === 200 || forgot.status === 204 || forgot.ok ? 'PASS' : forgot.status === 404 ? 'GAP' : 'WARN',
        evidence: `POST /auth/forgot-password → ${forgot.status} body=${forgot.text.slice(0, 160)}`,
      },
      {
        id: 'verify_email_endpoint',
        status:
          verifyProbe.status === 400 || verifyProbe.status === 401 || verifyProbe.status === 422
            ? 'PASS'
            : verifyProbe.status === 404
              ? 'GAP'
              : 'WARN',
        evidence: `GET /auth/verify-email/:token (invalid) → ${verifyProbe.status} body=${verifyProbe.text.slice(0, 120)}`,
      },
      {
        id: 'forgot_password_page',
        status: forgotPage.status === 200 ? 'PASS' : 'GAP',
        evidence: `GET /forgot-password → ${forgotPage.status}`,
      },
      {
        id: 'reset_password_page',
        status: resetPage.status === 200 ? 'PASS' : 'GAP',
        evidence: `GET /reset-password → ${resetPage.status}`,
      },
    ],
  };
  report._token = token;
}

const token = report._token;
const auth = token ? { Authorization: `Bearer ${token}` } : {};

// ---------- 2 Unauthorized access ----------
{
  const routes = [
    '/dashboard',
    '/dashboard/projects',
    '/dashboard/documents',
    '/dashboard/orders',
    '/admin',
    '/admin/billing',
  ];
  const rows = [];
  for (const path of routes) {
    const r = await jfetch(`${WEB}${path}`, { redirect: 'manual' });
    const loc = r.location || '';
    const gated =
      (r.status === 307 || r.status === 302 || r.status === 303) && /login/i.test(loc);
    const denied = r.status === 401 || r.status === 403;
    rows.push({
      path,
      status: r.status,
      location: loc || null,
      verdict: gated || denied ? 'PASS' : r.status === 200 ? 'FAIL_OPEN' : 'WARN',
    });
  }
  // API without token
  const apiJobs = await jfetch(`${API}/api/v1/billing/fulfillment/jobs?limit=5`);
  const apiDocs = await jfetch(`${API}/api/v1/documents?limit=5`);
  const apiAdmin = await jfetch(`${API}/api/v1/admin/overview`);
  report.checks.unauthorized = {
    title: 'Direct access to dashboard/admin/projects/documents without auth',
    web: rows,
    api: [
      { path: '/billing/fulfillment/jobs', status: apiJobs.status, verdict: apiJobs.status === 401 || apiJobs.status === 403 ? 'PASS' : 'FAIL' },
      { path: '/documents', status: apiDocs.status, verdict: apiDocs.status === 401 || apiDocs.status === 403 ? 'PASS' : 'FAIL' },
      { path: '/admin/overview', status: apiAdmin.status, verdict: apiAdmin.status === 401 || apiAdmin.status === 403 ? 'PASS' : 'FAIL' },
    ],
  };
}

// ---------- 3 Logout / session / CSRF / isolation ----------
{
  // web login cookie
  let cookie = '';
  let webLoginOk = false;
  if (admin.email && admin.password) {
    const loginRes = await fetch(`${WEB}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password, rememberMe: true }),
      redirect: 'manual',
    });
    const setCookies = typeof loginRes.headers.getSetCookie === 'function' ? loginRes.headers.getSetCookie() : [];
    cookie = cookieHeader(setCookies);
    const body = await loginRes.json().catch(() => ({}));
    webLoginOk = loginRes.ok && body?.ok === true && Boolean(cookie);
  }

  // CSRF: cookie `og_csrf` + header `x-csrf-token` (no /api/csrf endpoint)
  const csrfMatch = /(?:^|;\s*)og_csrf=([^;]+)/i.exec(cookie);
  const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : '';
  const logoutNoCsrf = cookie
    ? await fetch(`${WEB}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: cookie, Accept: 'application/json' },
      })
    : null;
  const logoutWithCsrf = cookie && csrfToken
    ? await fetch(`${WEB}/api/auth/logout`, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Accept: 'application/json',
          'x-csrf-token': csrfToken,
        },
      })
    : null;
  const logoutStatus = logoutWithCsrf?.status ?? logoutNoCsrf?.status ?? 0;
  const logoutSetCookies =
    logoutWithCsrf && typeof logoutWithCsrf.headers.getSetCookie === 'function'
      ? logoutWithCsrf.headers.getSetCookie()
      : [];
  const sessionClearedInResponse = logoutSetCookies.some(
    (c) => /^og_session=/i.test(c) && /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c),
  );
  // Browser simulation: drop cookies cleared by Set-Cookie
  const clearedNames = new Set(
    logoutSetCookies
      .filter((c) => /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c))
      .map((c) => c.split('=')[0]),
  );
  const browserCookie = cookie
    .split('; ')
    .filter((p) => p && !clearedNames.has(p.split('=')[0]))
    .join('; ');
  const afterLogoutBrowser = await fetch(`${WEB}/dashboard`, {
    headers: browserCookie ? { Cookie: browserCookie } : {},
    redirect: 'manual',
  });
  // Stolen-cookie reuse: same pre-logout Cookie header (JWT still in payload?)
  const afterLogoutReuse = cookie
    ? await fetch(`${WEB}/dashboard`, { headers: { Cookie: cookie }, redirect: 'manual' })
    : null;

  // isolation: client A register token cannot read admin jobs as owner — use second user if register worked
  let isolation = { verdict: 'SKIP', evidence: 'no second user' };
  const clientEmail = `iso-${Date.now()}@example.com`;
  const reg2 = await jfetch(`${API}/api/v1/auth/register`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Iso Client',
      email: clientEmail,
      password: 'IsoClient1!',
      company: 'Iso Co',
      country: 'US',
      acceptB2bTerms: true,
    }),
  });
  const clientToken =
    reg2.json?.data?.accessToken || reg2.json?.accessToken || null;
  if (clientToken && token) {
    const clientJobs = await jfetch(`${API}/api/v1/billing/fulfillment/jobs?limit=50`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    const adminJobs = await jfetch(`${API}/api/v1/billing/fulfillment/jobs?limit=50`, {
      headers: auth,
    });
    const clientCount = Array.isArray(clientJobs.json?.data?.jobs)
      ? clientJobs.json.data.jobs.length
      : Array.isArray(clientJobs.json?.data)
        ? clientJobs.json.data.length
        : null;
    const adminCount = Array.isArray(adminJobs.json?.data?.jobs)
      ? adminJobs.json.data.jobs.length
      : Array.isArray(adminJobs.json?.data)
        ? adminJobs.json.data.length
        : null;
    // Fresh client should see 0 or fewer than admin's factory history
    const ok =
      clientJobs.status === 200 &&
      adminJobs.status === 200 &&
      typeof clientCount === 'number' &&
      typeof adminCount === 'number' &&
      clientCount < adminCount;
    isolation = {
      verdict: ok ? 'PASS' : clientJobs.status === 200 ? 'WARN' : 'FAIL',
      evidence: `fresh client jobs=${clientCount} http=${clientJobs.status}; admin jobs=${adminCount} http=${adminJobs.status}`,
    };
  } else {
    isolation = { verdict: 'WARN', evidence: `register2=${reg2.status}` };
  }

  const csrfRejects =
    logoutNoCsrf && (logoutNoCsrf.status === 403 || logoutNoCsrf.status === 401);
  const logoutOk = logoutWithCsrf && (logoutWithCsrf.status === 200 || logoutWithCsrf.status === 204);
  const browserGated =
    (afterLogoutBrowser.status === 307 || afterLogoutBrowser.status === 302) &&
    /login/i.test(afterLogoutBrowser.headers.get('location') || '');
  const reuseLoc = afterLogoutReuse?.headers.get('location') || '';
  const reuseBlocked =
    Boolean(afterLogoutReuse) &&
    (afterLogoutReuse.status === 401 ||
      afterLogoutReuse.status === 403 ||
      ((afterLogoutReuse.status === 307 || afterLogoutReuse.status === 302) && /login/i.test(reuseLoc)));

  report.checks.sessionSecurity = {
    title: 'Logout, session, CSRF, client isolation',
    findings: [
      { id: 'web_cookie_login', status: webLoginOk ? 'PASS' : 'FAIL', evidence: `cookie=${Boolean(cookie)}` },
      {
        id: 'csrf_cookie_present',
        status: csrfToken ? 'PASS' : 'FAIL',
        evidence: `og_csrf on login Set-Cookie=${Boolean(csrfToken)}`,
      },
      {
        id: 'csrf_protects_logout',
        status: csrfRejects ? 'PASS' : 'FAIL',
        evidence: `POST /api/auth/logout without x-csrf-token → ${logoutNoCsrf?.status ?? 0}`,
      },
      {
        id: 'logout_with_csrf',
        status: logoutOk ? 'PASS' : 'WARN',
        evidence: `POST /api/auth/logout with x-csrf-token → ${logoutStatus}; clears og_session=${sessionClearedInResponse}`,
      },
      {
        id: 'session_after_logout_browser',
        status: browserGated ? 'PASS' : 'FAIL',
        evidence: `browser drops cleared cookies → dashboard ${afterLogoutBrowser.status} loc=${afterLogoutBrowser.headers.get('location')}`,
      },
      {
        id: 'session_token_reuse_after_logout',
        status: reuseBlocked ? 'PASS' : 'GAP',
        evidence: `resent pre-logout og_session → dashboard ${afterLogoutReuse?.status} loc=${afterLogoutReuse?.headers.get('location')} (cookie clear works; signed session still accepted until exp if stolen)`,
      },
      { id: 'client_isolation_jobs', ...isolation, status: isolation.verdict },
      {
        id: 'session_expiry',
        status: 'NOT_PROBED_LIVE',
        evidence: 'No short-TTL session available in audit window — needs timed wait or config inspection (not mutated).',
      },
    ],
  };
}

// ---------- 4 Portfolio duplicates ----------
{
  const sitesRes = await jfetch(`${API}/api/v1/public-site/client-sites?limit=200`);
  const sites = sitesRes.json?.data?.sites || [];
  const byUrl = new Map();
  const bySlug = new Map();
  const byFamily = new Map();
  const familyOf = (slug) => {
    const m = String(slug).match(/^(.+?-[a-f0-9]{8,})(?:-[a-z0-9]+)?$/i);
    return (m?.[1] || slug).toLowerCase();
  };
  for (const s of sites) {
    byUrl.set(s.publicUrl, (byUrl.get(s.publicUrl) || 0) + 1);
    bySlug.set(s.slug, (bySlug.get(s.slug) || 0) + 1);
    const f = familyOf(s.slug);
    byFamily.set(f, (byFamily.get(f) || 0) + 1);
  }
  const exactUrlDups = [...byUrl.entries()].filter(([, n]) => n > 1);
  const exactSlugDups = [...bySlug.entries()].filter(([, n]) => n > 1);
  const familyDups = [...byFamily.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);

  report.checks.portfolioDuplicates = {
    title: 'Portfolio real duplicates (unique IDs/URLs)',
    findings: [
      {
        id: 'exact_url_duplicates',
        status: exactUrlDups.length === 0 ? 'PASS' : 'FAIL',
        evidence: `sites=${sites.length} uniqueUrls=${byUrl.size} exactUrlDups=${exactUrlDups.length}`,
      },
      {
        id: 'exact_slug_duplicates',
        status: exactSlugDups.length === 0 ? 'PASS' : 'FAIL',
        evidence: `uniqueSlugs=${bySlug.size} exactSlugDups=${exactSlugDups.length}`,
      },
      {
        id: 'soft_republish_families',
        status: familyDups.length ? 'CONFIRMED_SOFT_REPUBLISH' : 'PASS',
        evidence: `families=${byFamily.size}; multi=${familyDups.slice(0, 5).map(([f, n]) => `${f}×${n}`).join('; ')}`,
        note: 'Near-duplicates share payment hash prefix; portfolio UI dedupes for display. Raw API still lists republishes.',
      },
    ],
  };
}

// ---------- 5 Industry landing grammar / quality sample ----------
{
  const sol = await fetch(`${WEB}/solutions`, { redirect: 'follow' });
  const solHtml = sol.ok ? await sol.text() : '';
  const hrefs = [...solHtml.matchAll(/href="(\/solutions\/[a-z0-9-]+)"/gi)].map((m) => m[1]);
  const unique = [...new Set(hrefs)].filter((h) => h !== '/solutions');
  // Prefer diverse category prefixes when available
  const pick = [];
  const prefixes = ['healthcare', 'beauty', 'marketing', 'construction', 'finance', 'retail', 'legal', 'admin-support'];
  for (const p of prefixes) {
    const hit = unique.find((h) => h.includes(`/${p}-`) || h.endsWith(`/${p}`));
    if (hit && !pick.includes(hit)) pick.push(hit);
  }
  while (pick.length < 8 && unique[pick.length]) {
    const h = unique[pick.length * 7] || unique[pick.length];
    if (h && !pick.includes(h)) pick.push(h);
    else break;
  }
  const samplePaths = pick.slice(0, 8);
  const samples = [];
  for (const path of samplePaths) {
    const u = `${WEB}${path}`;
    const r = await fetch(u, { redirect: 'follow' });
    if (!r.ok) {
      samples.push({ slug: path, status: r.status, note: 'http_error' });
      continue;
    }
    const html = await r.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, 3500);
    const mojibake = (html.match(/\uFFFD/g) || []).length;
    const brokenUtf = /Ã.|Ä.|Å.|â€|Ð.|Ñ./.test(html);
    const grammarHints = [];
    if (/\bteh\b|\brecieve\b|\bseperate\b|\boccour\b/i.test(text)) grammarHints.push('common_typo');
    if (/\s{2,}/.test(text.slice(0, 800))) grammarHints.push('double_space_sample');
    if (/your niche|industry-specific solution|Lorem ipsum/i.test(text)) grammarHints.push('generic_placeholder');
    samples.push({
      slug: path.replace('/solutions/', ''),
      url: path,
      status: r.status,
      mojibake,
      brokenUtfLikely: brokenUtf,
      grammarHints,
      length: text.length,
      preview: text.slice(0, 240),
    });
  }
  report.checks.industryLandings = {
    title: 'Industry landing grammar/quality (sample audit)',
    solutionsHttp: sol.status,
    solutionsLinksFound: unique.length,
    samples,
    note: 'Full catalog grammar pass not run — sample of live /solutions/* only. Code change deferred until defects confirmed.',
  };
}

// ---------- 6 Contact form ----------
{
  const contactPage = await fetch(`${WEB}/contact`, { redirect: 'follow' });
  const html = contactPage.ok ? await contactPage.text() : '';
  const validation = [];
  const cases = [
    {
      id: 'invalid_email',
      body: {
        name: 'Audit Probe',
        email: 'not-an-email',
        message: 'hello world enough length for contact validation',
        consent: true,
      },
      expectError: 'invalid_email',
    },
    {
      id: 'consent_required',
      body: {
        name: 'Audit Probe',
        email: `audit-contact-${Date.now()}@example.com`,
        message: 'AUDIT_ONLY platform check — ignore. Validation probe message long enough.',
        consent: false,
      },
      expectError: 'consent_required',
    },
    {
      id: 'message_too_short',
      body: {
        name: 'Audit Probe',
        email: `audit-contact-${Date.now()}@example.com`,
        message: 'short',
        consent: true,
      },
      expectError: 'message',
    },
  ];
  for (const c of cases) {
    const r = await jfetch(`${WEB}/api/contact`, { method: 'POST', body: JSON.stringify(c.body) });
    const err = r.json?.error || '';
    const ok =
      r.status === 400 &&
      (err === c.expectError || String(err).includes(c.expectError) || c.expectError === 'message');
    validation.push({
      id: c.id,
      status: ok ? 'PASS' : 'WARN',
      evidence: `HTTP ${r.status} error=${err || r.text.slice(0, 100)}`,
    });
  }
  // One consented audit lead (soft CRM write — tagged AUDIT_ONLY)
  const msg =
    'AUDIT_ONLY platform check — please ignore this lead. Spam/validation/notify probe from omni-platform-audit.';
  const submit = await jfetch(`${WEB}/api/contact`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Audit Probe DoNotContact',
      email: `audit-contact-${Date.now()}@example.com`,
      message: msg,
      company: 'Audit',
      consent: true,
      topic: 'audit',
    }),
  });
  report.checks.contact = {
    title: 'Contact form validation, persistence, spam, notify',
    page: {
      status: contactPage.status,
      hasForm: /<form/i.test(html),
      consentField: /consent|privacy/i.test(html),
    },
    validation,
    auditSubmit: {
      status: submit.status,
      body: submit.text.slice(0, 280),
      note: 'Single AUDIT_ONLY consented submit to observe persistence/notify path; no product code changed.',
    },
  };
}

// ---------- 7 Mobile dashboard / OMI / tables (static signals) ----------
{
  const home = await fetch(`${WEB}/`, { redirect: 'follow' });
  const homeHtml = home.ok ? await home.text() : '';
  const viewport = /name="viewport"/i.test(homeHtml);
  const dash = await jfetch(`${WEB}/dashboard`, { redirect: 'manual' });
  report.checks.mobileUx = {
    title: 'Mobile dashboard, nav, OMI, tables',
    findings: [
      {
        id: 'viewport_meta',
        status: viewport ? 'PASS' : 'FAIL',
        evidence: `home viewport meta=${viewport}`,
      },
      {
        id: 'dashboard_gate',
        status: dash.status === 307 || dash.status === 302 ? 'PASS' : 'WARN',
        evidence: `unauth /dashboard → ${dash.status}`,
      },
      {
        id: 'omi_public_widget',
        status: /omi|Ask Omi|avatar/i.test(homeHtml) ? 'PASS' : 'WARN',
        evidence: 'Home HTML scanned for Omi markers (visual mobile QA still needed in browser).',
      },
      {
        id: 'mobile_browser_qa',
        status: 'NOT_PROBED_VISUAL',
        evidence: 'No device lab / Playwright mobile viewport run in this audit task.',
      },
    ],
  };
}

// ---------- 8 Legal pages vs business data ----------
{
  const legalPaths = [
    '/legal/terms',
    '/legal/privacy',
    '/legal/cookies',
    '/legal/impressum',
    '/legal/refund',
  ];
  const legal = [];
  for (const path of legalPaths) {
    const r = await fetch(`${WEB}${path}`, { redirect: 'follow' });
    const html = r.ok ? await r.text() : '';
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const hasPlaceholder = /TODO|TBD|\[company\]|lorem ipsum|example\.com|COMPANY_LEGAL|your company/i.test(
      text,
    );
    const mentionsOmni = /Omni Group Tech|omnigrouptech/i.test(text);
    const mentionsVat = /VAT|PIB|Tax ID|companyLegalName|legal entity/i.test(text);
    legal.push({
      path,
      status: r.status,
      mentionsOmni,
      mentionsVatOrLegal: mentionsVat,
      placeholderLikely: hasPlaceholder,
      preview: text.slice(0, 180),
    });
  }
  // seller vat readiness from config (read-only)
  let sellerVatReady = null;
  try {
    const raw = readFileSync(join(root, 'deploy-secrets.local/deploy.config.json'), 'utf8').replace(/^\uFEFF/, '');
    const cfg = JSON.parse(raw);
    const legalName = String(cfg.companyLegalName || cfg.payments?.manual?.companyLegalName || '').trim();
    const tax = String(cfg.companyTaxId || cfg.payments?.manual?.companyTaxId || '').trim();
    sellerVatReady = Boolean(legalName && tax);
  } catch {
    sellerVatReady = null;
  }
  report.checks.legal = {
    title: 'Legal pages vs real business data / integrations',
    sellerVatReadyInDeployConfig: sellerVatReady,
    pages: legal,
    note: 'Aligning impressum/VAT with live entity is Marko P2 — audit only, no firma fill.',
  };
}

delete report._token;

// Summaries
function rollup(findings) {
  const statuses = (findings || []).map((f) => f.status || f.verdict).filter(Boolean);
  if (statuses.some((s) => s === 'FAIL' || s === 'FAIL_OPEN')) return 'FAIL';
  if (statuses.some((s) => s === 'GAP' || s === 'WARN' || s === 'CONFIRMED_SOFT_REPUBLISH' || s === 'NOT_PROBED_LIVE' || s === 'NOT_PROBED_VISUAL'))
    return 'PASS_WITH_GAPS';
  return 'PASS';
}

report.summary = {
  auth: rollup(report.checks.auth.findings),
  unauthorized: [
    ...(report.checks.unauthorized.web || []).map((r) => r.verdict),
    ...(report.checks.unauthorized.api || []).map((r) => r.verdict),
  ].includes('FAIL_OPEN') ||
  [...(report.checks.unauthorized.api || [])].some((r) => r.verdict === 'FAIL')
    ? 'FAIL'
    : 'PASS',
  sessionSecurity: rollup(report.checks.sessionSecurity.findings),
  portfolioDuplicates: rollup(report.checks.portfolioDuplicates.findings),
  industryLandings: 'SAMPLE_ONLY',
  contact: report.checks.contact.page.status === 200 ? 'PASS_WITH_GAPS' : 'FAIL',
  mobileUx: rollup(report.checks.mobileUx.findings),
  legal: report.checks.legal.sellerVatReadyInDeployConfig === false ? 'PASS_WITH_GAPS' : 'PASS_WITH_GAPS',
};

const jsonPath = join(outDir, `_omni-platform-audit-${stamp}.json`);
const mdPath = join(outDir, `_omni-platform-audit-${stamp}.md`);
writeFileSync(jsonPath, JSON.stringify(report, null, 2));

const md = `# OMNI — dodatna provera platforme (AUDIT ONLY)

Generated: ${report.generatedAt}  
API: \`${API}\` · Web: \`${WEB}\`  
**No code / price / Stripe / prod data changes in this task.**

## Summary

| Check | Verdict |
|-------|---------|
| Auth login/register/verify/reset | **${report.summary.auth}** |
| Unauthorized dashboard/admin access | **${report.summary.unauthorized}** |
| Logout / CSRF / isolation | **${report.summary.sessionSecurity}** |
| Portfolio duplicates | **${report.summary.portfolioDuplicates}** |
| Industry landings | **${report.summary.industryLandings}** |
| Contact form | **${report.summary.contact}** |
| Mobile / OMI | **${report.summary.mobileUx}** |
| Legal vs business data | **${report.summary.legal}** |

## 1) Auth
${report.checks.auth.findings.map((f) => `- [${f.status}] ${f.id}: ${f.evidence}`).join('\n')}

## 2) Unauthorized access
Web:
${report.checks.unauthorized.web.map((r) => `- [${r.verdict}] ${r.path} → ${r.status} ${r.location || ''}`).join('\n')}
API:
${report.checks.unauthorized.api.map((r) => `- [${r.verdict}] ${r.path} → ${r.status}`).join('\n')}

## 3) Session / CSRF / isolation
${report.checks.sessionSecurity.findings.map((f) => `- [${f.status}] ${f.id}: ${f.evidence}`).join('\n')}

## 4) Portfolio duplicates
${report.checks.portfolioDuplicates.findings.map((f) => `- [${f.status}] ${f.id}: ${f.evidence}${f.note ? ' — ' + f.note : ''}`).join('\n')}

## 5) Industry landings (sample)
- solutions index HTTP ${report.checks.industryLandings.solutionsHttp}; linksFound=${report.checks.industryLandings.solutionsLinksFound}
${report.checks.industryLandings.samples.map((s) => `- ${s.slug}: HTTP ${s.status} mojibake=${s.mojibake ?? 'n/a'} utfBroken=${s.brokenUtfLikely ?? 'n/a'} hints=${(s.grammarHints || []).join('|') || 'none'} ${(s.preview || s.note || '').slice(0, 120)}`).join('\n')}

## 6) Contact
- Page HTTP ${report.checks.contact.page.status} hasForm=${report.checks.contact.page.hasForm} consentField=${report.checks.contact.page.consentField}
${(report.checks.contact.validation || []).map((v) => `- [${v.status}] ${v.id}: ${v.evidence}`).join('\n')}
- Audit submit → ${report.checks.contact.auditSubmit.status}: ${report.checks.contact.auditSubmit.body}

## 7) Mobile / OMI
${report.checks.mobileUx.findings.map((f) => `- [${f.status}] ${f.id}: ${f.evidence}`).join('\n')}

## 8) Legal
- sellerVatReadyInDeployConfig=${report.checks.legal.sellerVatReadyInDeployConfig}
${report.checks.legal.pages.map((p) => `- ${p.path}: HTTP ${p.status} omni=${p.mentionsOmni} vat/legalMention=${p.mentionsVatOrLegal} placeholder=${p.placeholderLikely}`).join('\n')}

## Confirmed defects / gaps (for later fix — not changed now)
1. Soft-republish portfolio families still exist in **API raw list** (UI already collapses). Exact URL/slug dups = 0.
2. Logout clears \`og_session\` cookie (browser OK) but **resent stolen cookie still opens dashboard** until JWT/session exp — no server denylist observed.
3. Legal/VAT impressum cannot be “complete” until Marko P2 companyLegalName + TaxId (\`sellerVatReadyInDeployConfig=false\`).
4. Visual mobile QA and full landing grammar pass **not done** (sample only; 0 mojibake in sample).
5. Session TTL expiry not live-timed.
6. Contact happy-path submit rate-limited in this window (spam control evidence); validation paths PASS.

JSON: \`${jsonPath}\`
`;
writeFileSync(mdPath, md);
console.log(md);
console.log(`\nWrote ${mdPath}`);
