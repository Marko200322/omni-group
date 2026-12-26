/**
 * Post-sign-up redirect (src/lib/register-destination.ts), loaded from the real TS source.
 * Run: node scripts/test-register-destination.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src/lib/register-destination.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const { planCheckoutPath, postRegisterDestination } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const params = (query) => new URLSearchParams(query);

test('builds the billing checkout path for a plan picked on /pricing', () => {
  assert.equal(
    planCheckoutPath(params('plan=pro&cycle=yearly&currency=eur')),
    '/dashboard/billing?plan=pro&cycle=yearly&currency=EUR',
  );
  assert.equal(
    planCheckoutPath(params('plan=starter')),
    '/dashboard/billing?plan=starter&cycle=monthly&currency=USD',
  );
});

test('ignores unknown or missing plans', () => {
  assert.equal(planCheckoutPath(params('')), null);
  assert.equal(planCheckoutPath(params('plan=free&cycle=yearly')), null);
  assert.equal(planCheckoutPath(params('plan=/evil')), null);
});

test('a picked plan beats the API default /dashboard redirect', () => {
  const planPath = '/dashboard/billing?plan=starter&cycle=monthly&currency=EUR';
  assert.equal(postRegisterDestination({ nextPath: null, planPath, redirectTo: '/dashboard' }), planPath);
});

test('explicit ?next= still wins over the plan', () => {
  assert.equal(
    postRegisterDestination({
      nextPath: '/dashboard/order?service=landing',
      planPath: '/dashboard/billing?plan=pro&cycle=monthly&currency=USD',
      redirectTo: '/dashboard',
    }),
    '/dashboard/order?service=landing',
  );
});

test('falls back to the API redirect, then /dashboard', () => {
  assert.equal(postRegisterDestination({ nextPath: null, planPath: null, redirectTo: '/welcome' }), '/welcome');
  assert.equal(postRegisterDestination({ nextPath: null, planPath: null }), '/dashboard');
});

test('register page routes through the helper instead of preferring redirectTo', () => {
  const page = readFileSync(join(root, 'src/app/register/page.tsx'), 'utf8');
  assert.match(page, /postRegisterDestination\(\{ nextPath, planPath, redirectTo: data\.redirectTo \}\)/);
  assert.doesNotMatch(page, /nextPath \?\? data\.redirectTo \?\? billingNext/);
});

test('plan transfer instructions name the public plan, not the internal slug', () => {
  const panel = readFileSync(join(root, 'src/components/platform/BillingCheckoutPanel.tsx'), 'utf8');
  assert.match(panel, /Purchasing: <span className="text-white">\{saasPlanLabel\(planSlug\)\}<\/span>/);
});

console.log(`\n${passed} passed`);
