/**
 * Local Growth checkout intake — form validation, BFF pass-through, and the package cards matching the API spec.
 * Run: node scripts/test-local-growth-intake.mjs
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
  toDataUrl(read('src/lib/local-growth-intake.ts').replace("'./seo-audit-intake'", `'${seoUrl}'`)),
);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

test('intake is needed for both plans and their industry SKUs only', () => {
  assert.equal(intake.needsLocalGrowthIntake('local-growth'), true);
  assert.equal(intake.needsLocalGrowthIntake('local-growth-plus__home_services'), true);
  assert.equal(intake.needsLocalGrowthIntake('reputation-management'), false);
  assert.equal(intake.needsLocalGrowthIntake('seo-audit'), false);
});

test('business name and city are required', () => {
  const noName = intake.buildLocalGrowthPayload(' ', 'Berlin', '', '');
  assert.equal(noName.ok, false);
  assert.match(noName.error, /business name/);
  const noCity = intake.buildLocalGrowthPayload('Kovac Plumbing', '', '', '');
  assert.equal(noCity.ok, false);
  assert.match(noCity.error, /city/);
  assert.deepEqual(intake.buildLocalGrowthPayload('  Kovac   Plumbing ', ' Berlin ', '', ''), {
    ok: true,
    payload: { localBusinessName: 'Kovac Plumbing', localCity: 'Berlin' },
  });
});

test('website is optional and normalized; phrases are split and capped at five', () => {
  const ok = intake.buildLocalGrowthPayload('Kovac Plumbing', 'Berlin', 'kovac.de', 'emergency plumber\nboiler repair, drain cleaning');
  assert.equal(ok.ok, true);
  assert.equal(ok.payload.localSiteUrl, 'https://kovac.de/');
  assert.deepEqual(ok.payload.localSearchPhrases, ['emergency plumber', 'boiler repair', 'drain cleaning']);
  assert.equal(intake.buildLocalGrowthPayload('Kovac', 'Berlin', 'localhost', '').ok, false);
  assert.equal(intake.buildLocalGrowthPayload('Kovac', 'Berlin', '', 'a1,b2,c3,d4,e5,f6').ok, false);
  assert.equal(intake.buildLocalGrowthPayload('Kovac', 'Berlin', '', 'x').ok, false);
});

test('BFF parser passes valid shapes through and rejects wrong types', () => {
  assert.deepEqual(intake.parseLocalGrowthBffInput({}), {});
  assert.deepEqual(
    intake.parseLocalGrowthBffInput({
      localBusinessName: ' Kovac ',
      localCity: 'Berlin',
      localSiteUrl: 'https://kovac.de',
      localSearchPhrases: ['emergency plumber'],
    }),
    { localBusinessName: 'Kovac', localCity: 'Berlin', localSiteUrl: 'https://kovac.de', localSearchPhrases: ['emergency plumber'] },
  );
  assert.throws(() => intake.parseLocalGrowthBffInput({ localCity: 42 }), /local_growth_intake_invalid/);
  assert.throws(() => intake.parseLocalGrowthBffInput({ localSearchPhrases: 'plumber' }), /local_growth_intake_invalid/);
  assert.throws(
    () => intake.parseLocalGrowthBffInput({ localSearchPhrases: ['aa', 'bb', 'cc', 'dd', 'ee', 'ff'] }),
    /local_growth_intake_invalid/,
  );
});

test('BFF limits match the Atina checkout schema', () => {
  const dto = readRepo('atina-platform/atina/src/modules/payments/dto/payments.dto.ts');
  assert.match(dto, /localBusinessName: z\.string\(\)\.trim\(\)\.min\(2\)\.max\(120\)/);
  assert.match(dto, /localCity: z\.string\(\)\.trim\(\)\.min\(2\)\.max\(80\)/);
  assert.match(dto, /localSiteUrl: z\.string\(\)\.trim\(\)\.min\(4\)\.max\(300\)/);
  assert.match(dto, /localSearchPhrases: z\.array\(z\.string\(\)\.trim\(\)\.min\(2\)\.max\(80\)\)\.max\(5\)/);
});

test('every deliverable checkout BFF route forwards the Local Growth intake to Atina', () => {
  const shared = read('src/lib/deliverable-checkout-bff.ts');
  assert.match(shared, /parseLocalGrowthBffInput\(body\)/);
  assert.match(shared, /\.\.\.localGrowth,/);
});

test('checkout panel asks for business and city only for Local Growth', () => {
  const panel = read('src/components/platform/DeliverableQuotePanel.tsx');
  assert.match(panel, /needsLocalGrowthIntake\(deliverableId\)/);
  assert.match(panel, /\{localGrowthIntakeNeeded && \(/);
  for (const id of ['local-business-name', 'local-city', 'local-site-url', 'local-search-phrases']) {
    assert.match(panel, new RegExp(`data-testid="${id}"`));
  }
  assert.equal((panel.match(/\.\.\.localGrowth,/g) ?? []).length, 1, 'one body for IBAN, card and PayPal');
});

test('web package cards for both plans match the API spec', () => {
  for (const id of ['local-growth', 'local-growth-plus']) {
    const block = (src) => {
      const start = src.indexOf(`deliverableId: '${id}',`);
      assert.ok(start > 0, id);
      return src.slice(start, src.indexOf('fullCheckout', start)).replace(/\s+/g, ' ');
    };
    const web = block(read('src/lib/package-delivery-spec.ts'));
    const api = block(readRepo('atina-platform/atina/src/modules/billing/lib/package-delivery-spec.ts'));
    assert.equal(web, api, id);
    assert.match(web, /Automatic monthly renewal/);
  }
});

console.log(`\n${passed} Local Growth intake tests passed`);
