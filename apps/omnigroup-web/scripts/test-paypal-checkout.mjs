/**
 * PayPal checkout on the web: which methods the buyer can pick (src/lib/payment-methods.ts, loaded from the
 * real TS source), the PayPal BFF routes, and the return page outcomes.
 * Run: node scripts/test-paypal-checkout.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const outDir = mkdtempSync(join(tmpdir(), 'paypal-checkout-'));
const { outputText } = ts.transpileModule(read('src/lib/payment-methods.ts'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
writeFileSync(join(outDir, 'payment-methods.mjs'), outputText);
const pm = await import(pathToFileURL(join(outDir, 'payment-methods.mjs')).href);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const paypalLive = { id: 'paypal', available: true, mode: 'live', excludedBuyerCountries: ['RS'] };
const manual = { id: 'manual', available: true };
const stripe = { id: 'stripe', available: true };

test('PayPal is hidden when Atina does not list it (env not configured)', () => {
  const methods = pm.checkoutMethodsFrom([manual]);
  assert.equal(methods.paypal, false);
  assert.deepEqual(pm.selectableCheckoutMethods(methods, 'DE'), ['manual']);
});

test('IBAN stays the default and PayPal is offered next to it for foreign companies', () => {
  const methods = pm.checkoutMethodsFrom([paypalLive, manual]);
  assert.deepEqual(pm.selectableCheckoutMethods(methods, 'DE'), ['manual', 'paypal']);
  assert.deepEqual(pm.selectableCheckoutMethods(methods, ''), ['manual', 'paypal']);
  assert.equal(methods.paypalMode, 'live');
});

test('Serbian companies are not offered PayPal (NBS rule), in any letter case', () => {
  const methods = pm.checkoutMethodsFrom([paypalLive, manual]);
  assert.deepEqual(pm.selectableCheckoutMethods(methods, 'RS'), ['manual']);
  assert.deepEqual(pm.selectableCheckoutMethods(methods, 'rs'), ['manual']);
  assert.equal(pm.payPalAllowedForCountry(methods, ' rs '), false);
  assert.match(pm.PAYPAL_COUNTRY_NOTE, /Serbia/);
});

test('card checkout replaces IBAN when Stripe is configured; PayPal is still offered', () => {
  const methods = pm.checkoutMethodsFrom([stripe, paypalLive, manual]);
  assert.deepEqual(pm.selectableCheckoutMethods(methods, 'US'), ['stripe', 'paypal']);
});

test('unavailable entries do not count; with nothing listed the IBAN flow remains', () => {
  const methods = pm.checkoutMethodsFrom([{ ...paypalLive, available: false }]);
  assert.equal(methods.paypal, false);
  assert.equal(methods.manual, true);
  assert.deepEqual(pm.selectableCheckoutMethods(pm.checkoutMethodsFrom(undefined), 'DE'), ['manual']);
});

test('package PayPal BFF route uses the shared validated body (no client price)', () => {
  const route = read('src/app/api/atina/payments/paypal/deliverable-order/route.ts');
  assert.match(route, /atinaPath: '\/api\/v1\/payments\/paypal\/deliverable-order'/);
  assert.match(route, /proxyDeliverableCheckout\(req,/);
  assert.ok(!/amount|price/i.test(route));
});

test('capture BFF route validates the order id and keeps PayPal refusal codes', () => {
  const route = read('src/app/api/atina/payments/paypal/capture/[orderId]/route.ts');
  assert.match(route, /\/\^\[A-Za-z0-9_-\]\{2,120\}\$\/\.test\(orderId\)/);
  assert.match(route, /encodeURIComponent\(orderId\)/);
  assert.match(route, /checkoutUpstreamError\('paypal_capture_failed', r\)/);
  const upstream = read('src/lib/checkout-upstream-error.ts');
  for (const code of ['PAYPAL_BUYER_COUNTRY_NOT_ALLOWED', 'PAYPAL_INSTRUMENT_DECLINED', 'PAYPAL_UNAVAILABLE']) {
    assert.ok(upstream.includes(`'${code}'`), code);
  }
  const errors = read('src/lib/atina-errors.ts');
  for (const code of ['paypal_buyer_country_not_allowed', 'paypal_instrument_declined', 'paypal_unavailable']) {
    assert.ok(errors.includes(`${code}:`), code);
  }
});

test('package panel posts one body to the chosen method and redirects to PayPal approval', () => {
  const panel = read('src/components/platform/DeliverableQuotePanel.tsx');
  assert.match(panel, /paypal: '\/api\/atina\/payments\/paypal\/deliverable-order'/);
  assert.match(panel, /selectableCheckoutMethods\(methods, b2bBuyer\.buyer\.country\)/);
  assert.match(panel, /json\.data\?\.approveUrl/);
  assert.match(panel, /data-testid=\{`payment-method-\$\{id\}`\}/);
});

test('plan panel hides PayPal for Serbian buyers', () => {
  const panel = read('src/components/platform/BillingCheckoutPanel.tsx');
  assert.match(panel, /payPalAllowedForCountry\(paypalMethods, b2bBuyer\.buyer\.country\)/);
});

test('return page handles completed, review hold, not approved and failed captures', () => {
  const page = read('src/app/dashboard/billing/paypal/success/page.tsx');
  for (const state of ['completed:', 'pending:', 'not_approved:', 'failed:']) {
    assert.ok(page.includes(state), state);
  }
  assert.match(page, /started\.current/, 'capture is requested once per page load');
  assert.match(page, /<Suspense/);
});

console.log(`\n${passed} passed`);
