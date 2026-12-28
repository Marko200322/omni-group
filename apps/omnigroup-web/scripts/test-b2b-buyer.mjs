/**
 * B2B-only checkout — web copy of the buyer rules matches the API, BFF parsing, and the
 * "for businesses only" statements on pricing, registration, checkout and /de.
 * Run: node scripts/test-b2b-buyer.mjs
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

const API_LIB = 'atina-platform/atina/src/modules/payments/lib/b2b-buyer.ts';
const webSrc = read('src/lib/b2b-buyer.ts');
const apiSrc = readRepo(API_LIB);
const webUrl = toDataUrl(webSrc);
const web = await import(webUrl);
const api = await import(toDataUrl(apiSrc));
const bffInput = await import(
  toDataUrl(read('src/lib/checkout-bff-input.ts').replace("from './b2b-buyer'", `from '${webUrl}'`)),
);

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

await test('web rules are a verbatim copy of the API rules', () => {
  const marker = '/** Bump when';
  const shared = apiSrc.slice(apiSrc.indexOf(marker)).trim();
  assert.ok(apiSrc.includes(marker), 'API lib marker missing');
  assert.ok(webSrc.includes(shared), `src/lib/b2b-buyer.ts must contain ${API_LIB} verbatim (after its header)`);
});

await test('country list and messages agree', () => {
  assert.deepEqual([...web.ISO_COUNTRY_CODES], [...api.ISO_COUNTRY_CODES]);
  assert.equal(web.ISO_COUNTRY_CODES.length, 250);
  assert.equal(new Set(web.ISO_COUNTRY_CODES).size, 250);
  assert.deepEqual(web.B2B_BUYER_ERROR_MESSAGES, api.B2B_BUYER_ERROR_MESSAGES);
  assert.equal(web.B2B_TERMS_VERSION, api.B2B_TERMS_VERSION);
});

const VAT_CASES = [
  ['DE', 'DE123456789', null],
  ['DE', '123456789', null],
  ['DE', 'DE 123 456 789', null],
  ['DE', 'DE12345', 'b2b_vat_id_invalid'],
  ['DE', '', 'b2b_vat_id_required'],
  ['AT', 'ATU12345678', null],
  ['FR', 'FRXX123456789', null],
  ['GR', 'EL123456789', null],
  ['NL', 'NL123456789B01', null],
  ['GB', 'GB123456789', null],
  ['CH', 'CHE-123.456.789 MWST', null],
  ['NO', '123456789MVA', null],
  ['RS', '123456789', null],
  ['RS', 'RS123456789', null],
  ['RS', '12345', 'b2b_vat_id_invalid'],
  ['US', '', null],
  ['US', '12-3456789', null],
  ['US', '!!', 'b2b_vat_id_invalid'],
  ['IN', '27AAPFU0939F1ZV', null],
  ['AE', '', null],
];

await test('VAT/tax ID validation matches the API for every case', () => {
  for (const [country, vatId, expected] of VAT_CASES) {
    assert.equal(web.vatIdError(country, vatId), expected, `web ${country} ${vatId}`);
    assert.equal(api.vatIdError(country, vatId), expected, `api ${country} ${vatId}`);
  }
  for (const code of web.ISO_COUNTRY_CODES) {
    assert.equal(web.countryRequiresVatId(code), api.countryRequiresVatId(code), code);
    assert.equal(web.vatIdExample(code), api.vatIdExample(code), code);
  }
});

await test('b2bBuyerError checks company, country, VAT and terms in order', () => {
  const ok = { company: 'Acme GmbH', country: 'de', vatId: 'DE123456789', termsAccepted: true };
  assert.equal(web.b2bBuyerError(ok), null);
  assert.equal(web.b2bBuyerError({ ...ok, company: ' ' }), 'b2b_company_required');
  assert.equal(web.b2bBuyerError({ ...ok, country: '' }), 'b2b_country_required');
  assert.equal(web.b2bBuyerError({ ...ok, country: 'ZZ' }), 'b2b_country_invalid');
  assert.equal(web.b2bBuyerError({ ...ok, vatId: '' }), 'b2b_vat_id_required');
  assert.equal(web.b2bBuyerError({ ...ok, termsAccepted: false }), 'b2b_terms_required');
  assert.equal(web.b2bBuyerError({ ...ok, country: 'US', vatId: '' }), null);
});

await test('country picker lists real countries with names', () => {
  const options = web.countryOptions();
  const hidden = ['AQ', 'BV', 'HM', 'TF', 'UM'];
  assert.deepEqual(
    options.map((o) => o.code).sort(),
    web.ISO_COUNTRY_CODES.filter((c) => !hidden.includes(c)).sort(),
    'every inhabited ISO country appears exactly once',
  );
  assert.ok(options.every((o) => o.name && o.name !== o.code));
  assert.equal(options.find((o) => o.code === 'DE')?.name, 'Germany');
  assert.equal(options.find((o) => o.code === 'XK')?.name, 'Kosovo');
  assert.ok(!options.some((o) => o.code === 'AQ'), 'uninhabited territories are hidden');
});

await test('Ukrainian region list and region rules agree with the API', () => {
  assert.deepEqual(web.BUYER_REGIONS, api.BUYER_REGIONS);
  assert.equal(web.BUYER_REGIONS.UA.length, 27);
  for (const [country, region, expected] of [
    ['UA', '', 'b2b_region_required'],
    ['UA', 'UA-99', 'b2b_region_invalid'],
    ['UA', 'ua-46', null],
    ['DE', '', null],
  ]) {
    assert.equal(web.regionError(country, region), expected, `web ${country} ${region}`);
    assert.equal(api.regionError(country, region), expected, `api ${country} ${region}`);
  }
  const ua = { company: 'Kyiv Soft LLC', country: 'UA', termsAccepted: true };
  assert.equal(web.b2bBuyerError(ua), 'b2b_region_required');
  assert.equal(web.b2bBuyerError({ ...ua, region: 'UA-30' }), null);
});

await test('sanctions refusal maps to a polite client message', () => {
  assert.equal(web.b2bClientErrorCode('BUYER_COUNTRY_BLOCKED'), 'buyer_country_blocked');
  assert.match(web.BUYER_CLIENT_ERROR_MESSAGES.buyer_country_blocked, /sorry/i);
  assert.match(web.BUYER_CLIENT_ERROR_MESSAGES.buyer_country_blocked, /sanctions/);
  const register = read('src/app/api/auth/register/route.ts');
  assert.match(register, /BUYER_BLOCKED_CODE \? 403/);
});

await test('upstream error codes map to B2B client codes', () => {
  assert.equal(web.b2bClientErrorCode('B2B_VAT_ID_REQUIRED'), 'b2b_vat_id_required');
  assert.equal(web.b2bClientErrorCode('b2b_terms_required'), 'b2b_terms_required');
  assert.equal(web.b2bClientErrorCode('VALIDATION_ERROR'), null);
  assert.equal(web.b2bClientErrorCode(undefined), null);
});

await test('BFF plan checkout input forwards B2B fields and rejects bad ones', () => {
  const parsed = bffInput.parsePlanCheckoutInput({
    planSlug: 'pro',
    currency: 'eur',
    buyerCompany: ' Acme GmbH ',
    buyerCountry: 'de',
    buyerVatId: 'DE123456789',
    acceptB2bTerms: true,
  });
  assert.equal(parsed.buyerCompany, 'Acme GmbH');
  assert.equal(parsed.buyerCountry, 'DE');
  assert.equal(parsed.buyerVatId, 'DE123456789');
  assert.equal(parsed.acceptB2bTerms, true);

  const bare = bffInput.parsePlanCheckoutInput({ planSlug: 'starter' });
  assert.equal(bare.buyerCountry, undefined, 'missing fields fall back to the stored profile upstream');

  assert.throws(() => bffInput.parseBuyerBillingInput({ buyerCountry: 'ZZ' }), /b2b_country_invalid/);
  assert.throws(
    () => bffInput.parseBuyerBillingInput({ buyerCountry: 'DE', buyerVatId: 'DE1' }),
    /b2b_vat_id_invalid/,
  );
  assert.throws(() => bffInput.parseBuyerBillingInput({ acceptB2bTerms: false }), /b2b_terms_required/);
  assert.equal(bffInput.parseBuyerBillingInput({ buyerCountry: 'ua', buyerRegion: 'ua-46' }).buyerRegion, 'UA-46');
  assert.throws(
    () => bffInput.parseBuyerBillingInput({ buyerCountry: 'UA', buyerRegion: 'UA-99' }),
    /b2b_region_invalid/,
  );
});

await test('"for businesses only" statement on pricing, registration, checkout and /de', () => {
  const notice = read('src/components/marketing/BusinessOnlyNotice.tsx');
  assert.match(notice, /For businesses only \(B2B\)/);
  assert.match(notice, /Nur für Unternehmen \(B2B\)/);
  assert.match(notice, /nicht an Verbraucher/);
  assert.match(read('src/app/(marketing)/pricing/page.tsx'), /<BusinessOnlyNotice/);
  assert.match(read('src/app/de/page.tsx'), /<BusinessOnlyNotice locale="de"/);
  assert.match(read('src/app/register/page.tsx'), /<BusinessOnlyNotice/);
  assert.match(read('src/components/platform/B2bBuyerFields.tsx'), /<BusinessOnlyNotice/);
  for (const panel of ['BillingCheckoutPanel', 'DeliverableQuotePanel']) {
    assert.match(read(`src/components/platform/${panel}.tsx`), /<B2bBuyerFields/, `${panel} must collect B2B buyer`);
  }
});

await test('registration requires company, country, VAT where applicable and B2B terms', () => {
  const page = read('src/app/register/page.tsx');
  assert.match(page, /name="company"\s+type="text"\s+required/);
  assert.match(page, /name="country"\s+required/);
  assert.match(page, /name="acceptB2bTerms"\s+type="checkbox"\s+required/);
  assert.match(page, /name="region"\s+required/);
  const route = read('src/app/api/auth/register/route.ts');
  assert.match(route, /b2bBuyerError\(/);
  assert.match(route, /acceptB2bTerms: true/);
});

console.log(`\n${passed} passed`);
