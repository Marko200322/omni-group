/**
 * Accessibility audit checkout intake — form validation, BFF pass-through, and the package card matching the API spec.
 * Run: node scripts/test-accessibility-audit-intake.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(root, '..', '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const readRepo = (rel) => readFileSync(join(repoRoot, rel), 'utf8');

function toDataUrl(source) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  return `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
}

const seoUrl = toDataUrl(read('src/lib/seo-audit-intake.ts'));
const intake = await import(
  toDataUrl(read('src/lib/accessibility-audit-intake.ts').replace("'@/lib/seo-audit-intake'", `'${seoUrl}'`)),
);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

test('intake is needed for accessibility-audit, its industry SKUs and combos that include it', () => {
  assert.equal(intake.needsAccessibilityAuditIntake('accessibility-audit'), true);
  assert.equal(intake.needsAccessibilityAuditIntake('accessibility-audit__retail'), true);
  assert.equal(intake.needsAccessibilityAuditIntake('custom-combo', ['landing', 'accessibility-audit']), true);
  assert.equal(intake.needsAccessibilityAuditIntake('landing'), false);
  assert.equal(intake.needsAccessibilityAuditIntake('custom-combo', ['landing', 'seo-audit']), false);
});

test('site URL is required, normalized to https, and local addresses are rejected', () => {
  const missing = intake.buildAccessibilityAuditPayload('  ');
  assert.equal(missing.ok, false);
  assert.match(missing.error, /website address/);
  assert.deepEqual(intake.buildAccessibilityAuditPayload('example.com'), {
    ok: true,
    payload: { accessibilitySiteUrl: 'https://example.com/' },
  });
  for (const bad of ['ftp://example.com', 'localhost', 'printer.local', 'https://user:pw@example.com']) {
    assert.equal(intake.buildAccessibilityAuditPayload(bad).ok, false, bad);
  }
});

test('BFF parser passes valid shapes through and rejects wrong types', () => {
  assert.deepEqual(intake.parseAccessibilityAuditBffInput({}), {});
  assert.deepEqual(intake.parseAccessibilityAuditBffInput({ accessibilitySiteUrl: ' https://x.com ' }), {
    accessibilitySiteUrl: 'https://x.com',
  });
  assert.throws(() => intake.parseAccessibilityAuditBffInput({ accessibilitySiteUrl: 42 }), /accessibility_site_url_invalid/);
  assert.throws(
    () => intake.parseAccessibilityAuditBffInput({ accessibilitySiteUrl: 'x'.repeat(301) }),
    /accessibility_site_url_invalid/,
  );
});

test('the shared checkout BFF (IBAN, card, PayPal) forwards the intake, and Atina accepts the field', () => {
  const shared = read('src/lib/deliverable-checkout-bff.ts');
  assert.match(shared, /parseAccessibilityAuditBffInput\(body\)/);
  assert.match(shared, /\.\.\.accessibilityAudit,/);
  const dto = readRepo('atina-platform/atina/src/modules/payments/dto/payments.dto.ts');
  assert.match(dto, /accessibilitySiteUrl: z\.string\(\)/);
  for (const rel of [
    'atina-platform/atina/src/modules/payments/controller/payments.controller.ts',
    'atina-platform/atina/src/modules/payments/payments.module.ts',
  ]) {
    assert.match(readRepo(rel), /\.\.\.accessibilityIntakeShape,/, rel);
  }
  assert.match(
    readRepo('atina-platform/atina/src/modules/payments/service/payments.service.ts'),
    /\.\.\.\(accessibilityAudit \? \{ accessibilityAudit \} : \{\}\)/,
  );
});

test('checkout panel asks for the site only when the order includes the audit', () => {
  const panel = read('src/components/platform/DeliverableQuotePanel.tsx');
  assert.match(panel, /needsAccessibilityAuditIntake\(deliverableId, isCombo \? comboParts : null\)/);
  assert.match(panel, /\{a11yIntakeNeeded && \(/);
  assert.match(panel, /data-testid="accessibility-site-url"/);
  assert.equal((panel.match(/\.\.\.accessibilityAudit,/g) ?? []).length, 1, 'one body for IBAN, card and PayPal');
});

test('web package card for accessibility-audit matches the API spec (includes and excludes)', () => {
  const block = (src) => {
    const start = src.indexOf("deliverableId: 'accessibility-audit'");
    assert.ok(start > 0);
    const end = src.indexOf('anchorByPhase', start);
    return src.slice(src.indexOf('includes:', start), end).replace(/\s+/g, ' ');
  };
  const web = block(read('src/lib/package-delivery-spec.ts'));
  const api = block(readRepo('atina-platform/atina/src/modules/billing/lib/package-delivery-spec.ts'));
  assert.equal(web, api);
  assert.match(web, /Manual expert testing with screen readers/);
  assert.match(web, /Legal advice, conformity certificate or guarantee of compliance/);
});

console.log(`\n${passed} accessibility audit intake tests passed`);
