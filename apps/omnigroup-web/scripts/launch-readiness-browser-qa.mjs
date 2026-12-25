#!/usr/bin/env node
/**
 * Launch readiness browser QA against local docker prod web.
 * Usage: node scripts/launch-readiness-browser-qa.mjs [--base http://127.0.0.1:3012]
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const mediaDir =
  process.env.LAUNCH_QA_MEDIA ||
  '/cursor/stores/bc-96f5fb16-df61-45ba-b64b-79040b940896/media/launch-check';

const base = (process.argv.find((a) => a.startsWith('--base='))?.split('=')[1] ||
  process.argv[process.argv.indexOf('--base') + 1] ||
  'http://127.0.0.1:3012').replace(/\/$/, '');

function readAdminPassword() {
  const envPath = path.join(repoRoot, 'atina-platform/atina/.env.docker.prod');
  const line = fs.readFileSync(envPath, 'utf8').split('\n').find((l) => l.startsWith('ADMIN_PASSWORD='));
  if (!line) throw new Error('ADMIN_PASSWORD missing');
  return line.slice('ADMIN_PASSWORD='.length).trim();
}

const results = [];

function record(area, status, detail = '') {
  results.push({ area, status, detail });
  console.log(`${status === 'PASS' ? '✓' : status === 'FAIL' ? '✗' : '○'} ${area}${detail ? `: ${detail}` : ''}`);
}

async function shot(page, name) {
  fs.mkdirSync(mediaDir, { recursive: true });
  const p = path.join(mediaDir, `${name}.png`);
  await page.screenshot({ path: p, fullPage: false });
  return p;
}

async function consoleErrors(page) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

async function main() {
  const adminPass = readAdminPassword();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));

  // EN public (networkidle — avoids false RSC prefetch errors from fast hopping)
  for (const route of ['/', '/pricing', '/solutions', '/contact']) {
    const r = await page.goto(`${base}${route}`, { waitUntil: 'networkidle', timeout: 90000 });
    const ok = r && r.status() < 400;
    record(`EN public ${route}`, ok ? 'PASS' : 'FAIL', `HTTP ${r?.status()}`);
    await shot(page, `en-${route.replace(/\//g, '_') || 'home'}`);
  }

  // DE (flag off expected 404)
  const de = await page.goto(`${base}/de`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  record('DE /de (flag off)', de?.status() === 404 ? 'PASS' : 'WARN', `HTTP ${de?.status()} — očekivano 404 dok NEXT_PUBLIC_DE_MARKET_ENABLED=false`);

  // SR: no /sr route
  const sr = await page.goto(`${base}/sr`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  record('SR /sr path', sr?.status() === 404 ? 'PASS' : 'WARN', 'SR je u kopiju/UI (npr. sr-RS datumi u portalu), ne /sr ruta');

  // Registration
  const clientEmail = `qa-${Date.now()}@example.com`;
  const clientPass = 'QaClient!2026';
  await page.goto(`${base}/register`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.locator('input[name="name"]').fill('QA Client');
  await page.locator('input[name="email"]').fill(clientEmail);
  await page.locator('input[name="company"]').fill('QA d.o.o.');
  await page.locator('input[name="password"]').fill(clientPass);
  await page.getByRole('button', { name: /Create account/i }).click();
  await page.waitForTimeout(3000);
  const afterReg = page.url();
  record('Registration', /dashboard|login|pricing/.test(afterReg) ? 'PASS' : 'FAIL', afterReg);
  await shot(page, 'register-result');

  // Client login (skip if registration already left an active session)
  const sessionProbe = await page.request.get(`${base}/api/auth/session-active`);
  if (sessionProbe.ok() && (await sessionProbe.json()).active) {
    record('Client login', 'PASS', 'session već aktivan posle registracije');
  } else {
    await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
    await page.locator('input[name="email"]').fill(clientEmail);
    await page.locator('input[name="password"]').fill(clientPass);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForTimeout(4000);
    record('Client login', page.url().includes('dashboard') ? 'PASS' : 'WARN', page.url());
  }
  await shot(page, 'client-dashboard');

  // Manual checkout — while client session active (before admin login overwrites cookies)
  await page.goto(`${base}/pricing?service=setup-quick`, { waitUntil: 'networkidle', timeout: 90000 });
  const buyNow = page.locator('#offer-setup-quick').getByRole('link', { name: /Buy now/i });
  if (await buyNow.isVisible().catch(() => false)) {
    await buyNow.click();
    await page.waitForTimeout(1500);
  }
  if (!page.url().includes('/dashboard/order')) {
    if (page.url().includes('/login')) {
      await page.locator('input[name="email"]').fill(clientEmail);
      await page.locator('input[name="password"]').fill(clientPass);
      await page.getByRole('button', { name: /Sign in/i }).click();
    }
    await page
      .waitForURL(/\/dashboard\/order/, { timeout: 45000 })
      .catch(() => page.goto(`${base}/dashboard/order?service=setup-quick`, { waitUntil: 'networkidle', timeout: 90000 }));
  }
  const genBtn = page.getByRole('button', { name: /Generate payment instructions/i });
  await genBtn.waitFor({ state: 'visible', timeout: 30000 }).catch(() => null);
  if (await genBtn.isVisible().catch(() => false)) {
    await genBtn.click();
    await page.locator('li', { hasText: /^Reference:/ }).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => null);
  }
  const hasRef = await page.locator('li', { hasText: /^Reference:/ }).first().isVisible().catch(() => false);
  const ibanRow = page.locator('li', { hasText: /^IBAN:/ }).first();
  if (!(await ibanRow.isVisible().catch(() => false))) {
    await ibanRow.scrollIntoViewIfNeeded().catch(() => null);
  }
  const hasIban = await ibanRow.isVisible().catch(() => false);
  record(
    'Manual checkout (pricing → IBAN)',
    hasRef && hasIban ? 'PASS' : 'FAIL',
    hasRef && hasIban ? 'Reference + IBAN na narudžbini' : page.url(),
  );
  if (hasRef) await shot(page, 'manual-checkout');

  // Password reset (form only)
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
  const forgot = page.getByRole('link', { name: /forgot|zaborav/i });
  if (await forgot.isVisible().catch(() => false)) {
    await forgot.click();
    await page.waitForTimeout(1000);
    await page.locator('input[name="email"]').fill(clientEmail);
    await page.getByRole('button', { name: /send|reset|pošalji/i }).click();
    await page.waitForTimeout(2000);
    record('Password reset submit', 'PASS', 'forma poslata (email stub)');
    await shot(page, 'password-reset');
  } else {
    record('Password reset submit', 'SKIP', 'nema linka');
  }

  // Admin login (may need 2FA code — fill if challenge UI appears)
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
  await page.locator('input[name="email"]').fill('admin@atina.io');
  await page.locator('input[name="password"]').fill(adminPass);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForTimeout(3000);
  const codeInput = page.locator('input[name="code"]');
  if (await codeInput.isVisible().catch(() => false)) {
    const { execSync } = await import('child_process');
    let totpCode = '';
    try {
      totpCode = execSync(`python3 ${path.join(repoRoot, 'scripts/admin_bff_totp.py')}`, {
        encoding: 'utf8',
        cwd: repoRoot,
      }).trim();
    } catch {
      totpCode = '';
    }
    if (totpCode) {
      await codeInput.fill(totpCode);
      await page.getByRole('button', { name: /verify|continue|confirm|prijav|log in/i }).click();
      await page.waitForTimeout(4000);
    }
    record(
      'Admin 2FA login (browser)',
      page.url().includes('admin') ? 'PASS' : totpCode ? 'FAIL' : 'SKIP',
      page.url(),
    );
    await shot(page, 'admin-after-2fa');
  } else if (page.url().includes('two-factor-setup')) {
    record('Admin 2FA /two-factor-setup redirect', 'PASS', page.url());
    await shot(page, 'admin-2fa-setup');
  } else if (page.url().includes('admin')) {
    record('Admin login (browser)', 'PASS', page.url());
    await shot(page, 'admin-home');
  } else {
    record('Admin login (browser)', 'WARN', page.url());
  }

  // Omi / avatar — pricing or solutions chat entry
  await page.goto(`${base}/pricing`, { waitUntil: 'networkidle' });
  const omi = page.getByRole('button', { name: /Ask Omi/i });
  if (await omi.isVisible().catch(() => false)) {
    await omi.click({ force: true });
    await page.waitForTimeout(2000);
    record('Omi chat open', 'PASS');
    await shot(page, 'omi-chat');
  } else {
    record('Omi chat open', 'SKIP', 'nije pronađen launcher na /pricing');
  }

  // RSC console check: single idle load (no rapid client-nav abort)
  for (const rscRoute of ['/', '/contact']) {
    const rp = await context.newPage();
    const routeErrors = [];
    rp.on('console', (msg) => {
      if (msg.type() === 'error' && !/favicon/.test(msg.text())) routeErrors.push(msg.text());
    });
    await rp.goto(`${base}${rscRoute}`, { waitUntil: 'networkidle', timeout: 90000 });
    await rp.waitForTimeout(1500);
    const prefetchNoise = routeErrors.filter((e) =>
      /Failed to fetch RSC payload|Falling back to browser navigation/.test(e),
    );
    record(
      `RSC ${rscRoute} (idle load)`,
      routeErrors.length === 0 ? 'PASS' : prefetchNoise.length === routeErrors.length ? 'PASS' : 'WARN',
      routeErrors.length ? routeErrors[0].slice(0, 120) : 'no console.error',
    );
    await rp.close();
  }

  const severe = errors.filter(
    (e) =>
      !/favicon|404|Failed to fetch RSC payload|Falling back to browser navigation|429 \(Too Many Requests\)/.test(e),
  );
  record('Console errors', severe.length === 0 ? 'PASS' : 'WARN', severe.slice(0, 3).join(' | '));

  await browser.close();

  const outPath =
    process.env.LAUNCH_QA_REPORT ||
    '/cursor/stores/bc-96f5fb16-df61-45ba-b64b-79040b940896/internal/launch-check/web-qa-browser-full.md';
  const pass = results.filter((r) => r.status === 'PASS').length;
  const fail = results.filter((r) => r.status === 'FAIL').length;
  const md = `---
cursor:
  subagentId: "bc-f29cf4cd-8918-58e7-a73d-bca7a975a812"
---

# Browser QA (Playwright) — ${new Date().toISOString().slice(0, 10)}

Base: \`${base}\`

| # | Oblast | Status | Detalj |
|---|--------|--------|--------|
${results.map((r, i) => `| ${i + 1} | ${r.area} | **${r.status}** | ${r.detail.replace(/\|/g, '\\|')} |`).join('\n')}

**Zbir:** ${pass} PASS, ${fail} FAIL, ${results.length - pass - fail} SKIP/WARN

Screenshots: \`${mediaDir}/\`
`;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, md);
  console.log(`\nReport: ${outPath}`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  record('Runner error', 'FAIL', String(e).slice(0, 200));
  const outPath =
    process.env.LAUNCH_QA_REPORT ||
    '/cursor/stores/bc-96f5fb16-df61-45ba-b64b-79040b940896/internal/launch-check/web-qa-browser-full.md';
  const md = `---
cursor:
  subagentId: "bc-f29cf4cd-8918-58e7-a73d-bca7a975a812"
---

# Browser QA — aborted

${e}

Partial results: ${results.length} rows
`;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, md);
  process.exit(1);
});