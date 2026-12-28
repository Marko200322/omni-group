#!/usr/bin/env node
/**
 * PayPal checkout browser E2E: SEO audit package (URL intake, industry), Serbian buyer without PayPal, declined
 * funding source on a bundle, custom combo, Pro plan in USD, invoices with payment method PayPal, webhooks.
 *
 * Needs: Atina on :3000 with PAYPAL_* set (PAYPAL_API_BASE_URL=http://127.0.0.1:4599 for the mock in
 * atina-platform/atina/scripts/paypal-mock-server.mjs), web on :3010 (WEB_APP_URL=http://localhost:3010), and
 * `npm i playwright` somewhere on the module path. Env: PAYPAL_E2E_BASE, PAYPAL_E2E_MOCK, PAYPAL_E2E_MEDIA,
 * PAYPAL_E2E_VIDEO_DIR, CHROME_PATH.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.PAYPAL_E2E_BASE || 'http://localhost:3010';
const MOCK = process.env.PAYPAL_E2E_MOCK || 'http://127.0.0.1:4599';
const MEDIA = process.env.PAYPAL_E2E_MEDIA || path.resolve('paypal-e2e-media');
const VIDEO_DIR = process.env.PAYPAL_E2E_VIDEO_DIR || path.join(MEDIA, 'video');
const SIZE = { width: 1280, height: 900 };
fs.mkdirSync(MEDIA, { recursive: true });

const results = [];
const log = (step, ok, detail = '') => {
  results.push({ step, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${step}${detail ? ` — ${detail}` : ''}`);
  if (!ok) throw new Error(`${step}: ${detail}`);
};

const overlay = () => {
  const install = () => {
    if (document.getElementById('__e2e_cursor')) return;
    const c = document.createElement('div');
    c.id = '__e2e_cursor';
    Object.assign(c.style, {
      position: 'fixed', left: '0px', top: '0px', width: '18px', height: '18px', borderRadius: '50%',
      background: 'rgba(255,200,0,.85)', border: '2px solid #222', zIndex: 2147483647, pointerEvents: 'none',
      transform: 'translate(-50%,-50%)', transition: 'width .1s,height .1s',
    });
    document.documentElement.appendChild(c);
    window.addEventListener('mousemove', (e) => { c.style.left = `${e.clientX}px`; c.style.top = `${e.clientY}px`; }, true);
    window.addEventListener('mousedown', () => { c.style.width = '26px'; c.style.height = '26px'; }, true);
    window.addEventListener('mouseup', () => { c.style.width = '18px'; c.style.height = '18px'; }, true);
    window.addEventListener('keydown', (e) => {
      const special = ['Enter', 'Escape', 'Tab', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      if (!special.includes(e.key) && !e.metaKey && !e.ctrlKey) return;
      if (e.target instanceof HTMLInputElement && e.target.type === 'password') return;
      const names = { Enter: '↵ Enter', Escape: 'Esc', Tab: '⇥ Tab', Backspace: '⌫' };
      const l = document.createElement('div');
      l.textContent = `${e.metaKey ? '⌘ ' : ''}${e.ctrlKey ? 'Ctrl ' : ''}${names[e.key] ?? e.key}`;
      Object.assign(l.style, {
        position: 'fixed', right: '24px', bottom: '24px', padding: '6px 12px', borderRadius: '8px',
        background: 'rgba(0,0,0,.8)', color: '#fff', font: '600 16px system-ui', zIndex: 2147483647, pointerEvents: 'none',
      });
      document.documentElement.appendChild(l);
      setTimeout(() => l.remove(), 1000);
    }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
};

const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: VIDEO_DIR, size: SIZE } });
await context.addInitScript(overlay);
const page = await context.newPage();
page.setDefaultTimeout(60000);
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(String(e)));

async function shot(name) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(MEDIA, `${name}.png`) });
}
async function moveTo(locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
  await page.waitForTimeout(150);
}
async function click(locator) {
  await moveTo(locator);
  await locator.click();
}
async function fill(locator, value) {
  await click(locator);
  await locator.fill(value);
}
async function select(locator, value) {
  await moveTo(locator);
  await locator.selectOption(value);
}
async function dismissCookies() {
  const btn = page.getByRole('button', { name: 'Essential only' });
  if (await btn.isVisible().catch(() => false)) await click(btn);
}
const field = (label) =>
  page
    .locator('label')
    .filter({ has: page.locator(':scope > span', { hasText: new RegExp(`^${label}`) }) })
    .locator('input, select, textarea')
    .first();

async function fillBuyer(country = 'DE') {
  await fill(field('Company name'), 'Acme Digital GmbH');
  await select(field('Country of registration'), country);
  if (country === 'DE') await fill(field('VAT'), 'DE123456789');
  await fill(field('Billing address'), 'Hauptstraße 1, 10115 Berlin');
  const terms = page.locator('[data-b2b-buyer-fields] input[type="checkbox"]');
  if (!(await terms.isChecked())) await click(terms);
}

async function chooseIndustry(label = 'Your industry') {
  const sel = field(label);
  const value = await sel.locator('option').nth(1).getAttribute('value');
  await select(sel, value);
  return value;
}

async function payOnMock({ decline = false, shotName } = {}) {
  await page.waitForURL(/127\.0\.0\.1:4599\/checkoutnow/, { timeout: 60000 });
  const total = (await page.getByTestId('mock-total').textContent()).trim();
  const invoice = (await page.locator('.row', { hasText: 'Invoice' }).locator('span').nth(1).textContent()).trim();
  if (shotName) await shot(shotName);
  await click(page.getByTestId(decline ? 'mock-pay-declined' : 'mock-pay-now'));
  await page.waitForURL(/\/dashboard\/billing\/paypal\/success/, { timeout: 60000 });
  const ret = page.getByTestId('paypal-return');
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="paypal-return"]');
    return el && el.getAttribute('data-state') !== 'loading';
  }, null, { timeout: 90000 });
  return { total, invoice, state: await ret.getAttribute('data-state') };
}

const email = `paypal-e2e-${Date.now()}@example.com`;
const password = 'PayPalE2e!2027';
try {
  // Register a foreign B2B client
  await page.goto(`${BASE}/register`, { waitUntil: 'networkidle', timeout: 120000 });
  await dismissCookies();
  await fill(page.locator('input[name="name"]'), 'Anna Becker');
  await fill(page.locator('input[name="email"]'), email);
  await fill(page.locator('input[name="company"]'), 'Acme Digital GmbH');
  await select(page.locator('select[name="country"]'), 'DE');
  await fill(page.locator('input[name="vatId"]'), 'DE123456789');
  await fill(page.locator('input[name="password"]'), password);
  await click(page.locator('form input[type="checkbox"]').last());
  await click(page.getByRole('button', { name: /Create account/i }));
  await page.waitForURL(/dashboard|login|pricing/, { timeout: 60000 });
  if (page.url().includes('/login')) {
    await fill(page.locator('input[name="email"]'), email);
    await fill(page.locator('input[name="password"]'), password);
    await click(page.getByRole('button', { name: /Sign in/i }));
    await page.waitForURL(/dashboard/, { timeout: 60000 });
  }
  log('Register + sign in foreign B2B client', true, email);

  // 1. SEO audit package (URL intake, required industry) via PayPal
  await page.goto(`${BASE}/dashboard/order?service=seo-audit`, { waitUntil: 'networkidle', timeout: 120000 });
  await dismissCookies();
  await page.getByTestId('seo-site-url').waitFor();
  await chooseIndustry();
  await fill(page.getByTestId('seo-site-url'), 'https://acme-digital.de');
  await fill(page.getByTestId('seo-competitor-urls'), 'https://competitor-one.de');
  await fillBuyer('DE');
  await page.getByTestId('payment-method-paypal').waitFor();
  log('PayPal offered next to IBAN for a German company', await page.getByTestId('payment-method-manual').isVisible());
  await moveTo(page.getByTestId('package-payment-method'));
  await shot('01-seo-audit-paypal-offered');

  await select(field('Country of registration'), 'RS');
  await page.getByTestId('paypal-country-note').waitFor();
  log('Serbian buyer: PayPal hidden, IBAN only', !(await page.getByTestId('payment-method-paypal').isVisible().catch(() => false)));
  await moveTo(page.getByTestId('package-payment-method'));
  await shot('02-serbian-buyer-iban-only');
  await select(field('Country of registration'), 'DE');
  const vat = field('VAT');
  if (!(await vat.inputValue())) await fill(vat, 'DE123456789');

  await click(page.getByTestId('payment-method-paypal'));
  const priceText = (await page.locator('p', { hasText: /You pay now|Regular list price/ }).first().textContent()).replace(/\s+/g, ' ');
  await shot('03-seo-audit-paypal-selected');
  await click(page.getByRole('button', { name: 'Pay with PayPal' }));
  const seo = await payOnMock({ shotName: '04-paypal-approval-seo-audit' });
  log('SEO audit approval page shows OMNI- reference', /^OMNI-/.test(seo.invoice), `${seo.total} · ${seo.invoice}`);
  const shownEur = priceText.match(/€\s?([\d,.]+)|([\d,.]+)\s?€/);
  log('Charged amount = price shown in checkout', Boolean(shownEur) && seo.total.startsWith(Number((shownEur[1] ?? shownEur[2]).replace(/,/g, '')).toFixed(2)), `${priceText.trim().slice(0, 80)} → ${seo.total}`);
  log('SEO audit return page: completed', seo.state === 'completed', seo.state);
  await shot('05-return-payment-successful');

  // 2. Bundle, declined funding source
  await page.goto(`${BASE}/dashboard/order?service=bundle-sales-launch`, { waitUntil: 'networkidle', timeout: 120000 });
  await chooseIndustry();
  await fillBuyer('DE');
  await click(page.getByTestId('payment-method-paypal'));
  await click(page.getByRole('button', { name: 'Pay with PayPal' }));
  const declined = await payOnMock({ decline: true, shotName: '06-paypal-approval-bundle' });
  log('Declined card on bundle: buyer told to retry, nothing confirmed', declined.state === 'error', declined.state);
  await shot('07-return-declined');

  // 3. Custom combo via PayPal
  await page.goto(`${BASE}/dashboard/order?service=custom-combo`, { waitUntil: 'networkidle', timeout: 120000 });
  await chooseIndustry();
  const parts = page.locator('fieldset input[type="checkbox"]');
  await click(parts.nth(0));
  await click(parts.nth(1));
  await fillBuyer('DE');
  await click(page.getByTestId('payment-method-paypal'));
  await shot('08-custom-combo-paypal');
  await click(page.getByRole('button', { name: 'Pay with PayPal' }));
  const combo = await payOnMock({ shotName: '09-paypal-approval-custom-combo' });
  log('Custom combo paid via PayPal', combo.state === 'completed', `${combo.total} · ${combo.invoice}`);

  // 4. SaaS plan in USD via PayPal
  await page.goto(`${BASE}/dashboard/billing`, { waitUntil: 'networkidle', timeout: 120000 });
  await page.getByTestId('plan-pay-paypal').waitFor();
  await fillBuyer('DE');
  await select(field('Plan'), 'pro');
  await select(field('Billing currency'), 'USD');
  await moveTo(page.getByTestId('plan-pay-paypal'));
  await shot('10-plan-checkout-usd');
  await click(page.getByTestId('plan-pay-paypal'));
  const plan = await payOnMock({ shotName: '11-paypal-approval-plan-usd' });
  log('Pro plan (USD) paid via PayPal', plan.state === 'completed' && plan.total.endsWith('USD'), `${plan.total} · ${plan.invoice}`);
  await shot('12-plan-return-successful');

  // 5. Let the delayed webhooks arrive, then invoices
  await page.waitForTimeout(5000);
  await page.goto(`${BASE}/dashboard/billing`, { waitUntil: 'networkidle', timeout: 120000 });
  const invoiceLinks = page.locator('a[href*="/api/atina/billing/invoices/"]');
  await invoiceLinks.first().waitFor({ timeout: 30000 });
  const count = await invoiceLinks.count();
  log('Three paid invoices (SEO audit, combo, plan); none for the declined bundle', count === 3, `${count} invoices`);
  await moveTo(invoiceLinks.first());
  await shot('13-invoice-history');
  const hrefs = [];
  for (let i = 0; i < count; i += 1) hrefs.push(await invoiceLinks.nth(i).getAttribute('href'));
  let seoInvoiceHref = null;
  for (const href of hrefs) {
    const html = await (await page.request.get(`${BASE}${href}`)).text();
    if (html.includes(seo.invoice) || /SEO/i.test(html)) { seoInvoiceHref = href; break; }
  }
  await page.goto(`${BASE}${seoInvoiceHref ?? hrefs[hrefs.length - 1]}`, { waitUntil: 'networkidle' });
  const body = await page.content();
  log('Printable invoice: payment method PayPal, payment date, capture id',
    body.includes('Payment method') && body.includes('PayPal') && body.includes('Date of payment') && body.includes('Transaction ID'));
  await shot('14-printable-invoice-paypal');
  await page.mouse.wheel(0, 700);
  await shot('15-printable-invoice-paypal-lower');

  const events = await (await page.request.get(`${MOCK}/mock/events`)).json();
  fs.writeFileSync(path.join(MEDIA, 'webhook-events.json'), JSON.stringify(events, null, 2));
  const bad = events.filter((e) => e.status !== 200);
  log('All PayPal webhooks accepted (200) by Atina', events.length >= 6 && bad.length === 0, `${events.length} events, ${bad.length} not 200`);
  await page.goto(`${MOCK}/mock/events`);
  await shot('16-mock-webhook-deliveries');

  fs.writeFileSync(path.join(MEDIA, 'e2e-context.json'), JSON.stringify({ email, seo, combo, plan, declined, hrefs }, null, 2));
} catch (err) {
  console.error(err);
  await page.screenshot({ path: path.join(MEDIA, 'failure.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  const video = page.video();
  await context.close();
  await browser.close();
  if (video) console.log('VIDEO', await video.path());
  if (consoleErrors.length) console.log('page errors:', consoleErrors.slice(0, 5));
  fs.writeFileSync(path.join(MEDIA, 'results.json'), JSON.stringify(results, null, 2));
}
