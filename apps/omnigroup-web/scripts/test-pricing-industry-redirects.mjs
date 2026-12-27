/**
 * Legacy /pricing/industry/* links must land on a real page with the industry preselected (no 404).
 * Run: node scripts/test-pricing-industry-redirects.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '..', '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const outDir = mkdtempSync(join(tmpdir(), 'pricing-industry-'));
function transpileLib(name) {
  const src = read(`src/lib/${name}.ts`).replace(/from '\.\/([\w-]+)'/g, (_, dep) => {
    transpileLib(dep);
    return `from './${dep}.mjs'`;
  });
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  writeFileSync(join(outDir, `${name}.mjs`), outputText);
}
transpileLib('industry-buyer-catalog');
const catalog = await import(pathToFileURL(join(outDir, 'industry-buyer-catalog.mjs')).href);
const { getIndustryCategory } = await import(pathToFileURL(join(outDir, 'category-pricing.mjs')).href);

const { default: nextConfig } = await import(pathToFileURL(join(root, 'next.config.mjs')).href);
const redirects = await nextConfig.redirects();
const appDir = join(root, 'src/app');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

test('every /pricing/industry/* redirect targets /pricing with a known industry', () => {
  const industryRules = redirects.filter((r) => r.source.startsWith('/pricing/industry/'));
  assert.ok(industryRules.length >= 4, 'legacy industry redirects missing');
  for (const rule of industryRules) {
    const url = new URL(rule.destination, 'https://omnigrouptech.com');
    assert.equal(url.pathname, '/pricing', `${rule.source} must land on /pricing, got ${rule.destination}`);
    const industry = url.searchParams.get('industry');
    assert.ok(industry, `${rule.source} must pass ?industry=`);
    if (!industry.startsWith(':')) {
      assert.ok(getIndustryCategory(industry), `${rule.source} → unknown industry ${industry}`);
    }
  }
  assert.ok(existsSync(join(appDir, '(marketing)/pricing/page.tsx')), '/pricing page missing');
});

test('legacy slugs redirect to their canonical industry (same as industryCategoryRedirectPaths)', () => {
  for (const expected of catalog.industryCategoryRedirectPaths()) {
    const rule = redirects.find((r) => r.source === expected.source);
    assert.ok(rule, `missing redirect for ${expected.source}`);
    assert.equal(rule.destination, expected.destination);
  }
});

test('specific legacy rules come before the generic :slug rule', () => {
  const generic = redirects.findIndex((r) => r.source === '/pricing/industry/:slug');
  assert.ok(generic >= 0, 'generic /pricing/industry/:slug rule missing');
  for (const legacy of Object.keys(catalog.INDUSTRY_CANONICAL_SLUG)) {
    const idx = redirects.findIndex((r) => r.source === `/pricing/industry/${legacy}`);
    assert.ok(idx >= 0 && idx < generic, `${legacy} rule must precede the generic rule`);
  }
});

test('industryFromPricingQuery accepts legacy, hyphenated and canonical slugs only', () => {
  assert.equal(catalog.industryFromPricingQuery('legal'), 'legal_services');
  assert.equal(catalog.industryFromPricingQuery('real-estate'), 'real_estate_services');
  assert.equal(catalog.industryFromPricingQuery('finance-accounting'), 'finance_accounting');
  assert.equal(catalog.industryFromPricingQuery('education_training'), 'education_training');
  assert.equal(catalog.industryFromPricingQuery('not-an-industry'), null);
  assert.equal(catalog.industryFromPricingQuery(null), null);
});

test('pricing page preselects the industry from ?industry=', () => {
  const page = read('src/app/(marketing)/pricing/page.tsx');
  assert.match(page, /industryFromPricingQuery\(new URLSearchParams\(window\.location\.search\)\.get\('industry'\)\)/);
  assert.match(page, /setIndustryCategory\(fromQuery\)/);
});

test('Atina billing mirror of the industry helper stays identical', () => {
  const mirror = readFileSync(
    join(repo, 'atina-platform/atina/src/modules/billing/lib/industry-buyer-catalog.ts'),
    'utf8',
  );
  assert.equal(mirror, read('src/lib/industry-buyer-catalog.ts'));
});

console.log(`\n${passed} passed`);
