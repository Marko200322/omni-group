/**
 * SEO audit checkout intake — form validation, BFF pass-through, and the package card matching the API spec.
 * Run: node scripts/test-seo-audit-intake.mjs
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

const intake = await import(toDataUrl(read('src/lib/seo-audit-intake.ts')));

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

test('intake is needed for seo-audit, its industry SKUs and combos that include it', () => {
  assert.equal(intake.needsSeoAuditIntake('seo-audit'), true);
  assert.equal(intake.needsSeoAuditIntake('seo-audit__retail'), true);
  assert.equal(intake.needsSeoAuditIntake('custom-combo', ['landing', 'seo-audit']), true);
  assert.equal(intake.needsSeoAuditIntake('landing'), false);
  assert.equal(intake.needsSeoAuditIntake('custom-combo', ['landing', 'email-marketing']), false);
});

test('site URL is required and normalized to https', () => {
  const missing = intake.buildSeoAuditPayload('  ', '');
  assert.equal(missing.ok, false);
  assert.match(missing.error, /website address/);
  const ok = intake.buildSeoAuditPayload('example.com', '');
  assert.deepEqual(ok, { ok: true, payload: { seoSiteUrl: 'https://example.com/', seoCompetitorUrls: [] } });
});

test('rejects non-web and local addresses', () => {
  for (const bad of ['ftp://example.com', 'localhost', 'http://intranet', 'printer.local', 'https://user:pw@example.com']) {
    assert.equal(intake.buildSeoAuditPayload(bad, '').ok, false, bad);
  }
});

test('competitors: one per line or comma-separated, at most three, each must be a site', () => {
  const ok = intake.buildSeoAuditPayload('https://mine.com', 'a.com\nhttps://b.com, c.com');
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.payload.seoCompetitorUrls, ['https://a.com/', 'https://b.com/', 'https://c.com/']);
  assert.equal(intake.buildSeoAuditPayload('mine.com', 'a.com,b.com,c.com,d.com').ok, false);
  const bad = intake.buildSeoAuditPayload('mine.com', 'not a site');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /not a website address/);
});

test('BFF parser passes valid shapes through and rejects wrong types', () => {
  assert.deepEqual(intake.parseSeoAuditBffInput({}), {});
  assert.deepEqual(
    intake.parseSeoAuditBffInput({ seoSiteUrl: ' https://x.com ', seoCompetitorUrls: ['https://y.com'] }),
    { seoSiteUrl: 'https://x.com', seoCompetitorUrls: ['https://y.com'] },
  );
  assert.throws(() => intake.parseSeoAuditBffInput({ seoSiteUrl: 42 }), /seo_site_url_invalid/);
  assert.throws(
    () => intake.parseSeoAuditBffInput({ seoCompetitorUrls: ['a.com', 'b.com', 'c.com', 'd.com'] }),
    /seo_competitor_urls_invalid/,
  );
  assert.throws(() => intake.parseSeoAuditBffInput({ seoCompetitorUrls: 'a.com' }), /seo_competitor_urls_invalid/);
});

test('every deliverable checkout BFF route forwards the SEO intake to Atina', () => {
  const shared = read('src/lib/deliverable-checkout-bff.ts');
  assert.match(shared, /parseSeoAuditBffInput\(body\)/);
  assert.match(shared, /\.\.\.seoAudit,/);
  for (const path of [
    'manual/deliverable-checkout',
    'stripe/deliverable-checkout',
    'paypal/deliverable-order',
  ]) {
    const src = read(`src/app/api/atina/payments/${path}/route.ts`);
    assert.match(src, /proxyDeliverableCheckout\(req,/, path);
  }
});

test('checkout panel asks for the site and competitors only when the order includes the audit', () => {
  const panel = read('src/components/platform/DeliverableQuotePanel.tsx');
  assert.match(panel, /needsSeoAuditIntake\(deliverableId, isCombo \? comboParts : null\)/);
  assert.match(panel, /\{seoIntakeNeeded && \(/);
  assert.match(panel, /data-testid="seo-site-url"/);
  assert.match(panel, /data-testid="seo-competitor-urls"/);
  assert.equal((panel.match(/\.\.\.seoAudit,/g) ?? []).length, 1, 'one body for IBAN, card and PayPal');
  assert.match(panel, /csrfFetch\(CHECKOUT_ENDPOINTS\[method\]/);
});

test('web package card for seo-audit matches the API spec (includes and excludes)', () => {
  const block = (src) => {
    const start = src.indexOf("deliverableId: 'seo-audit'");
    assert.ok(start > 0);
    const end = src.indexOf('anchorByPhase', start);
    return src.slice(src.indexOf('includes:', start), end).replace(/\s+/g, ' ');
  };
  const web = block(read('src/lib/package-delivery-spec.ts'));
  const api = block(readRepo('atina-platform/atina/src/modules/billing/lib/package-delivery-spec.ts'));
  assert.equal(web, api);
  assert.match(web, /Core Web Vitals measured on mobile/);
  assert.match(web, /Ranking positions, search volumes and backlink data/);
});

console.log(`\n${passed} SEO audit intake tests passed`);
