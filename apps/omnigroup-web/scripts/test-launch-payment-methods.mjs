/**
 * Launch checkout = PayPal + IBAN transfer. Stripe, Wise and Kriptoman appear only when Atina lists them in
 * `GET /payments/methods` (each needs STRIPE_ENABLED / WISE_ENABLED / KRIPTOMAN_ENABLED on the API).
 * Run: node scripts/test-launch-payment-methods.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const outDir = mkdtempSync(join(tmpdir(), 'launch-payment-methods-'));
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

/** What Atina returns with launch config: optional providers disabled. */
const LAUNCH_METHODS = [
  { id: 'paypal', available: true, mode: 'live', excludedBuyerCountries: ['RS'] },
  { id: 'manual', available: true },
];

/** Source of the JSX block guarded by `{flag && (` … `)}`, matched by parentheses. */
function guardedBlock(src, flag) {
  const open = `{${flag} && (`;
  const start = src.indexOf(open);
  assert.ok(start >= 0, `missing guard ${open}`);
  let depth = 0;
  for (let i = start + open.length - 1; i < src.length; i += 1) {
    if (src[i] === '(') depth += 1;
    if (src[i] === ')') depth -= 1;
    if (depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`unbalanced guard ${open}`);
}

test('package checkout with launch methods offers IBAN and PayPal, never card', () => {
  const methods = pm.checkoutMethodsFrom(LAUNCH_METHODS);
  assert.equal(methods.stripe, false);
  assert.deepEqual(pm.selectableCheckoutMethods(methods, 'DE'), ['manual', 'paypal']);
  assert.deepEqual(pm.selectableCheckoutMethods(methods, 'RS'), ['manual']);
});

test('package checkout picks its methods only from the Atina list', () => {
  const panel = read('src/components/platform/DeliverableQuotePanel.tsx');
  assert.match(panel, /setMethods\(checkoutMethodsFrom\(json\.data\.methods\)\)/);
  assert.match(panel, /selectableCheckoutMethods\(methods, b2bBuyer\.buyer\.country\)/);
});

test('plan checkout renders Stripe, Wise and Kriptoman only inside their availability guards', () => {
  const panel = read('src/components/platform/BillingCheckoutPanel.tsx');
  const guards = [
    ['stripe', 'stripeAvailable', 'startStripeCheckout'],
    ['wise', 'wiseAvailable', 'startWiseCheckout'],
    ['kriptoman', 'kriptomanAvailable', 'startKriptomanCheckout'],
  ];
  for (const [id, flag, handler] of guards) {
    assert.match(panel, new RegExp(`const ${flag} = methods\\.some\\(\\(m\\) => m\\.id === '${id}' && m\\.available\\)`));
    const block = guardedBlock(panel, flag);
    assert.ok(block.includes(`onClick={${handler}}`), `${handler} button must sit inside {${flag} && (…)}`);
    const uses = panel.split(`onClick={${handler}}`).length - 1;
    assert.equal(uses, 1, `${handler} must have exactly one button`);
  }
});

test('the API gate exists and every optional provider defaults to off', () => {
  const config = read('../../atina-platform/atina/src/config/index.ts');
  for (const flag of ['STRIPE_ENABLED', 'WISE_ENABLED', 'KRIPTOMAN_ENABLED']) {
    assert.match(config, new RegExp(`optionalBool\\('${flag}', false\\)`));
  }
  const gate = read('../../atina-platform/atina/src/modules/payments/lib/payment-provider-gate.ts');
  assert.match(gate, /\(stripe\|wise\|kriptoman\)/);
  const mod = read('../../atina-platform/atina/src/modules/payments/payments.module.ts');
  assert.match(mod, /this\.router\.use\(optionalProviderRouteGate\)/);
});

console.log(`\n${passed} launch payment method checks passed`);
