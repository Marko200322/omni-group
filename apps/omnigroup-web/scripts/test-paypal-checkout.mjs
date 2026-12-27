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
/** Transpile src/lib modules into one folder; relative imports point at the sibling `.mjs`. */
for (const name of ['payment-methods', 'recurring-billing', 'checkout-bff-input', 'b2b-buyer']) {
  const { outputText } = ts.transpileModule(read(`src/lib/${name}.ts`), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  writeFileSync(join(outDir, `${name}.mjs`), outputText.replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'"));
}
const pm = await import(pathToFileURL(join(outDir, 'payment-methods.mjs')).href);
const rb = await import(pathToFileURL(join(outDir, 'recurring-billing.mjs')).href);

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

const carePlan = {
  key: 'care-plan',
  label: 'Care plan',
  purchaseType: 'deliverable',
  variants: ['essential', 'professional', 'premium'],
  defaultVariant: 'professional',
  intervals: ['MONTH'],
  currencies: ['EUR'],
  deliverableIds: ['support-priority'],
  options: [{ variant: 'professional', name: 'Care plan — Care Plus (monthly)', amount: 59, currency: 'EUR', interval: 'MONTH' }],
};
const saasPlan = { ...carePlan, key: 'saas-plan', purchaseType: 'platform_plan', deliverableIds: [], options: [] };
const paypalRecurring = { ...paypalLive, subscriptions: true, recurringPlans: [carePlan, saasPlan] };

test('automatic renewal is offered only when Atina turns PayPal Subscriptions on, and never to Serbian buyers', () => {
  const on = pm.checkoutMethodsFrom([paypalRecurring, manual]);
  assert.deepEqual(on.paypalRecurringPlans.map((p) => p.key), ['care-plan', 'saas-plan']);
  assert.equal(pm.recurringPlanOffered(on, 'DE', 'saas-plan')?.key, 'saas-plan');
  assert.equal(pm.recurringPlanOffered(on, 'RS', 'care-plan'), null);
  assert.equal(pm.recurringPlanOffered(on, 'DE', 'unknown'), null);
  const off = pm.checkoutMethodsFrom([{ ...paypalRecurring, subscriptions: false }, manual]);
  assert.deepEqual(off.paypalRecurringPlans, []);
  assert.deepEqual(pm.checkoutMethodsFrom([paypalLive, manual]).paypalRecurringPlans, []);
  assert.deepEqual(pm.NO_CHECKOUT_METHODS.paypalRecurringPlans, []);
});

test('package checkout finds the plan that renews a package, also for its industry SKU', () => {
  assert.equal(rb.recurringPlanForDeliverable([carePlan], 'support-priority')?.key, 'care-plan');
  assert.equal(rb.recurringPlanForDeliverable([carePlan], 'support-priority__retail')?.key, 'care-plan');
  assert.equal(rb.recurringPlanForDeliverable([carePlan], 'landing'), null);
  assert.equal(rb.recurringPlanForDeliverable([], 'support-priority'), null);
});

test('subscription BFF body carries a plan or package and buyer details, never a price', () => {
  assert.deepEqual(
    rb.parseRecurringSubscriptionInput({ planKey: 'saas-plan', variant: 'pro', interval: 'YEAR', currency: 'usd', amount: 1, buyerCountry: 'de' }),
    { planKey: 'saas-plan', variant: 'pro', interval: 'YEAR', currency: 'USD', buyerCountry: 'DE' },
  );
  assert.deepEqual(rb.parseRecurringSubscriptionInput({ deliverableId: 'support-priority' }), { deliverableId: 'support-priority' });
  assert.throws(() => rb.parseRecurringSubscriptionInput({}), /invalid_plan/);
  assert.throws(() => rb.parseRecurringSubscriptionInput({ planKey: 'Care Plan!' }), /invalid_plan/);
  assert.throws(() => rb.parseRecurringSubscriptionInput({ planKey: 'care-plan', interval: 'WEEK' }), /invalid_plan/);
  const orderId = '00000000-0000-4000-8000-000000000901';
  assert.deepEqual(rb.parseRecurringSubscriptionInput({ planKey: 'care-plan', sourcePaymentId: orderId }), { planKey: 'care-plan', sourcePaymentId: orderId });
  assert.throws(() => rb.parseRecurringSubscriptionInput({ planKey: 'care-plan', sourcePaymentId: 'order-1' }), /invalid_plan/);
  assert.throws(() => rb.parseRecurringSubscriptionInput({ planKey: 'care-plan', currency: 'GBP' }), /invalid_currency/);
  assert.ok(rb.isPayPalSubscriptionId('I-BW452GLLEP1G'));
  assert.ok(!rb.isPayPalSubscriptionId('../admin'));
  assert.ok(rb.isUuid('00000000-0000-4000-8000-000000000001'));
  assert.ok(!rb.isUuid('1 OR 1=1'));
});

test('subscription BFF routes: billing.manage for changes, validated ids, admin-only admin routes', () => {
  const create = read('src/app/api/atina/payments/paypal/subscriptions/route.ts');
  assert.match(create, /denyUnlessBillingManage\(session\)/);
  assert.match(create, /parseRecurringSubscriptionInput\(body\)/);
  assert.match(create, /checkoutUpstreamError\('paypal_subscription_failed', r\)/);
  const confirm = read('src/app/api/atina/payments/paypal/subscriptions/confirm/[subscriptionId]/route.ts');
  assert.match(confirm, /isPayPalSubscriptionId\(subscriptionId\)/);
  const cancel = read('src/app/api/atina/payments/subscriptions/[id]/cancel/route.ts');
  assert.match(cancel, /denyUnlessBillingManage\(session\)/);
  assert.match(cancel, /isUuid\(params\.id\)/);
  for (const rel of [
    'src/app/api/atina/admin/recurring-subscriptions/route.ts',
    'src/app/api/atina/admin/recurring-subscriptions/[id]/[action]/route.ts',
    'src/app/api/atina/admin/paypal-plans/route.ts',
  ]) {
    assert.match(read(rel), /isAdminRole\(session\.user\.role\)/, rel);
  }
  const upstream = read('src/lib/checkout-upstream-error.ts');
  for (const code of ['PAYPAL_SUBSCRIPTIONS_DISABLED', 'SUBSCRIPTION_ALREADY_ACTIVE']) assert.ok(upstream.includes(`'${code}'`), code);
  const errors = read('src/lib/atina-errors.ts');
  for (const code of ['paypal_subscription_failed', 'paypal_subscriptions_disabled', 'subscription_already_active']) {
    assert.ok(errors.includes(`${code}:`), code);
  }
});

test('portal: plan, package and Care checkouts start automatic renewal; the portal lists and cancels it', () => {
  const plan = read('src/components/platform/BillingCheckoutPanel.tsx');
  assert.match(plan, /recurringPlanOffered\(paypalMethods, b2bBuyer\.buyer\.country, 'saas-plan'\)/);
  assert.match(plan, /data-testid="plan-subscribe-paypal"/);
  assert.match(plan, /<RecurringSubscriptionsPanel/);
  const pkg = read('src/components/platform/DeliverableQuotePanel.tsx');
  assert.match(pkg, /recurringPlanForDeliverable\(methods\.paypalRecurringPlans, deliverableId\)/);
  assert.match(pkg, /'\/api\/atina\/payments\/paypal\/subscriptions'/);
  const panel = read('src/components/platform/RecurringSubscriptionsPanel.tsx');
  assert.match(panel, /\/api\/atina\/payments\/subscriptions\/\$\{encodeURIComponent\(id\)\}\/cancel/);
  assert.match(panel, /recurringPlanOffered\(methods, buyerCountry, 'care-plan'\)/);
  const page = read('src/app/dashboard/billing/paypal/subscription/page.tsx');
  assert.match(page, /params\.get\('subscription_id'\)/);
  assert.match(page, /started\.current/);
  assert.match(page, /<Suspense/);
});

console.log(`\n${passed} passed`);
