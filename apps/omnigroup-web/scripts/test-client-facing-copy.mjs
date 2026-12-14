/**
 * Buyer-facing copy must not leak internal rollout notes or programming placeholders.
 * Run: node scripts/test-client-facing-copy.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '../..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

function loadTs(rel) {
  const { outputText } = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
}

const copy = await loadTs('src/lib/client-document-copy.ts');
const nav = await loadTs('src/lib/marketing-nav.ts');
const portfolio = read('src/app/(marketing)/portfolio/page.tsx');
const proof = read('src/lib/factory-portfolio.ts');
const problems = read('src/lib/package-problem-specs.ts');
const apiProblems = readFileSync(
  join(repo, 'atina-platform/atina/src/modules/billing/lib/package-industry-problems.ts'),
  'utf8',
);
const documentsPanel = read('src/components/platform/ClientDocumentsPanel.tsx');
const dashboard = read('src/app/dashboard/DashboardClient.tsx');

const forbiddenPortfolio = [
  'payment hash',
  'Stripe LIVE',
  'Soft IBAN',
  'GTM',
  'soft-test',
  'soft portfolio',
  'Soft start',
];

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

test('document status is client language in both VAT states', () => {
  const ready = copy.clientBillingDocumentsNote(true);
  const receipt = copy.clientBillingDocumentsNote(false);
  assert.match(ready, /legal name and tax ID/);
  assert.match(receipt, /payment receipts/);
  for (const line of [ready, receipt]) {
    assert.doesNotMatch(line, /P2|owner sets|Soft start|Atina|seller legal entity \+/i);
  }
});

test('documents panel and page do not show the internal VAT note or the Atina name', () => {
  assert.doesNotMatch(documentsPanel, /VAT \/ P2|owner sets|Tax invoices are enabled/);
  assert.match(documentsPanel, /clientBillingDocumentsNote/);
  assert.doesNotMatch(dashboard, /from Atina/);
  assert.match(dashboard, /Receipts and invoices from your orders/);
});

test('portfolio page does not describe internal fulfillment runs', () => {
  const blob = `${portfolio}\n${proof}`;
  for (const phrase of forbiddenPortfolio) {
    assert.equal(blob.includes(phrase), false, `portfolio still says "${phrase}"`);
  }
  assert.match(proof, /Repeat publishes of the same delivery are listed once/);
  assert.match(portfolio, /checkout is by bank transfer/);
});

test('checkout problem lists do not say "undefined"', () => {
  assert.equal(problems.includes('setup undefined'), false);
  assert.equal(apiProblems.includes('setup undefined'), false);
  assert.match(problems, /Google Business Profile is not set up/);
  assert.match(apiProblems, /Google Business Profile is not set up/);
  assert.match(apiProblems, /Card payments on your own merchant account are not included/);
});

test('password forms post, so a submit before hydration cannot put the password in the URL', () => {
  for (const rel of [
    'src/app/register/page.tsx',
    'src/app/login/page.tsx',
    'src/app/forgot-password/page.tsx',
    'src/app/reset-password/page.tsx',
    'src/app/(marketing)/contact/ContactForm.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /method="post"/, `${rel} must set method="post"`);
  }
});

test('German market nav is German and the English nav stays English', () => {
  const de = nav.marketingNavForPath('/de/impressum');
  assert.equal(de.logoHref, '/de');
  assert.equal(de.portal.label, 'Kundenportal');
  assert.equal(de.register.label, 'Konto anlegen');
  assert.equal(de.menuLabel, 'Menü');
  assert.deepEqual(
    de.links.map((l) => l.label),
    ['Start', 'Kontakt', 'Impressum', 'Datenschutz'],
  );
  const en = nav.marketingNavForPath('/pricing');
  assert.equal(en.portal.label, 'Client portal');
  assert.equal(en.links[0].label, 'Platform');
  assert.deepEqual(
    en.links.map((l) => ({ href: l.href, label: l.label })),
    [
      { href: '/products', label: 'Platform' },
      { href: '/services', label: 'Marketplace' },
      { href: '/solutions', label: 'Solutions' },
      { href: '/solutions', label: 'Industries' },
      { href: '/contact', label: 'Support' },
    ],
  );
  assert.equal(nav.assistantAskLabel('/de', 'Omi'), 'Omi fragen');
  assert.equal(nav.assistantAskLabel('/', 'Omi'), 'Ask Omi');
});

console.log(`test-client-facing-copy: ${passed} passed`);
