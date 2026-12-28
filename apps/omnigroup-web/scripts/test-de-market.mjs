/**
 * German market pages (/de, /de/impressum, /de/datenschutz) — flag, copy coverage, legal markers.
 * Run: node scripts/test-de-market.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

async function loadTs(rel) {
  const { outputText } = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
}

const deMarket = await loadTs('src/lib/de-market.ts');
const processorsDe = await loadTs('src/lib/data-processors-de.ts');

const landing = read('src/app/de/page.tsx');
const impressum = read('src/app/de/impressum/page.tsx');
const datenschutz = read('src/app/de/datenschutz/page.tsx');
const layout = read('src/app/de/layout.tsx');
const deFooter = read('src/components/marketing/DeFooter.tsx');
const footer = read('src/components/Footer.tsx');
const sitemap = read('src/app/sitemap.ts');
const catalog = read('src/lib/deliverable-catalog.ts');
const processors = read('src/lib/data-processors.ts');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

function withEnv(value, fn) {
  const prev = process.env.NEXT_PUBLIC_DE_MARKET_ENABLED;
  if (value === undefined) delete process.env.NEXT_PUBLIC_DE_MARKET_ENABLED;
  else process.env.NEXT_PUBLIC_DE_MARKET_ENABLED = value;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_DE_MARKET_ENABLED;
    else process.env.NEXT_PUBLIC_DE_MARKET_ENABLED = prev;
  }
}

await test('German market path is /de only', () => {
  assert.equal(deMarket.isGermanMarketPath('/de'), true);
  assert.equal(deMarket.isGermanMarketPath('/de/impressum'), true);
  assert.equal(deMarket.isGermanMarketPath('/pricing'), false);
  assert.equal(deMarket.isGermanMarketPath('/delivery'), false);
  assert.equal(deMarket.isGermanMarketPath('/de-extra'), false);
});

await test('NEXT_PUBLIC_DE_MARKET_ENABLED is opt-in (only "true")', () => {
  assert.equal(withEnv(undefined, deMarket.isDeMarketEnabled), false);
  assert.equal(withEnv('', deMarket.isDeMarketEnabled), false);
  assert.equal(withEnv('1', deMarket.isDeMarketEnabled), false);
  assert.equal(withEnv('false', deMarket.isDeMarketEnabled), false);
  assert.equal(withEnv('true', deMarket.isDeMarketEnabled), true);
  assert.equal(withEnv(' TRUE ', deMarket.isDeMarketEnabled), true);
});

await test('every page and the layout 404 when the flag is off', () => {
  for (const [name, src] of Object.entries({ landing, impressum, datenschutz, layout })) {
    assert.ok(src.includes('isDeMarketEnabled()') && src.includes('notFound()'), `${name} must gate on the flag`);
  }
  assert.ok(layout.includes('lang="de"'), 'DE layout must mark content as German');
  assert.match(layout, /document\.documentElement\.lang\s*=\s*'de'/, 'DE layout must set the page language');
});

await test('German copy covers exactly the base packages of the catalog', () => {
  const rawBlock = catalog.slice(catalog.indexOf('DELIVERABLE_CATALOG_RAW'), catalog.indexOf('];'));
  const ids = [...rawBlock.matchAll(/\{ id: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(ids.length >= 26, `expected at least 26 base packages, catalog has ${ids.length}`);
  assert.deepEqual(Object.keys(deMarket.DE_PACKAGE_COPY).sort(), [...ids].sort());
  for (const [id, copy] of Object.entries(deMarket.DE_PACKAGE_COPY)) {
    assert.ok(copy.title.trim() && copy.description.trim().length > 40, `${id} needs title + description`);
    assert.ok(!/\d+\s*€|€\s*\d+|EUR\s*\d+/.test(copy.description), `${id} copy must not hard-code a price`);
  }
});

await test('landing prices come from the canonical list price, not hard-coded numbers', () => {
  assert.ok(landing.includes('getPublicListPriceEur(d.id)'), 'landing must use getPublicListPriceEur');
  assert.ok(landing.includes('BASE_DELIVERABLE_CATALOG'), 'landing must iterate the real catalog');
  assert.ok(!/\b(499|1[.,]?200)\b/.test(landing), 'no invented €499–1,200 pitch');
  assert.ok(!/chat-?bot|KI-Bot|\bBot\b/i.test(landing), 'no bot product pitch on the DE landing');
  assert.equal(deMarket.formatEurDe(349).replace(/\s/g, ' '), '349 €');
  assert.equal(deMarket.formatEurDe(1290).replace(/\s/g, ' '), '1.290 €');
  assert.equal(deMarket.deBillingLabel('monthly'), 'pro Monat');
  assert.equal(deMarket.deBillingLabel('one_time'), 'einmalig');
  assert.equal(deMarket.deSaleStatusLabel('READY_TO_BUY'), 'Sofort buchbar');
});

await test('German pages use the formal Sie-form', () => {
  const informal = /\b(du|dich|dir|dein|deine|deinen|deinem|deiner|euch|euer)\b/;
  const copyText = JSON.stringify(deMarket.DE_PACKAGE_COPY);
  for (const [name, src] of Object.entries({ landing, impressum, datenschutz, deFooter, copyText })) {
    assert.ok(!informal.test(src), `${name} must not use informal address`);
  }
  assert.ok(/\bSie\b/.test(landing) && /\bIhr(e|en|em)?\b/.test(landing), 'landing must address the reader with Sie');
});

await test('Impressum: § 5 DDG (not TMG), env-driven company data, Serbian operator', () => {
  assert.ok(impressum.includes('§ 5 DDG'));
  assert.ok(!impressum.includes('TMG'), 'TMG was replaced by DDG in 2024');
  assert.ok(impressum.includes('§ 18 Abs. 2 MStV'));
  assert.ok(impressum.includes('getSiteCompany'));
  for (const field of ['legalName', 'address', 'representative', 'registrationNumber', 'taxId', 'supportEmail']) {
    assert.ok(impressum.includes(`company.${field}`), `Impressum must render company.${field}`);
  }
  assert.ok(impressum.includes('Republik Serbien'));
  assert.ok(!/PIB\s*\d{5,}|Matični broj\):\s*\d/.test(impressum), 'Impressum must not invent registration numbers');
  assert.ok(!impressum.includes('ec.europa.eu/consumers/odr'), 'EU ODR platform was shut down in 2025');
  assert.deepEqual(
    deMarket.deImpressumMissing({ legalName: '', address: '', taxId: '', registrationNumber: '', representative: '', supportEmail: 'a@b.c' }),
    [
      'NEXT_PUBLIC_COMPANY_LEGAL_NAME',
      'NEXT_PUBLIC_COMPANY_ADDRESS',
      'NEXT_PUBLIC_COMPANY_REPRESENTATIVE',
      'NEXT_PUBLIC_COMPANY_REGISTRATION_NUMBER',
      'NEXT_PUBLIC_COMPANY_TAX_ID',
    ],
  );
});

await test('Datenschutz covers every processor and data category of the English policy', () => {
  const ids = [...processors.matchAll(/id: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(Object.keys(processorsDe.DATA_PROCESSORS_DE).sort(), [...ids].sort());
  const categoryCount = processors.slice(processors.indexOf('DATA_CATEGORIES')).split('\n').filter((l) => /^\s+'/.test(l)).length;
  assert.equal(processorsDe.DATA_CATEGORIES_DE.length, categoryCount);
  assert.ok(datenschutz.includes('DATA_PROCESSORS_DE') && datenschutz.includes('DATA_CATEGORIES_DE'));
  for (const marker of ['Art. 13 DSGVO', 'Art. 6 Abs. 1 lit. b', 'Art. 77', 'Art. 3 Abs. 2', '§ 25 Abs. 1 TDDDG', 'og_session']) {
    assert.ok(datenschutz.includes(marker), `Datenschutz must mention ${marker}`);
  }
});

await test('footers link the DE pages; English footer only when the flag is on', () => {
  for (const key of ['DE_ROUTES.impressum', 'DE_ROUTES.datenschutz', 'DE_ROUTES.landing']) {
    assert.ok(deFooter.includes(key), `DE footer must link ${key}`);
  }
  assert.ok(footer.includes('isDeMarketEnabled()') && footer.includes('DE_ROUTES.impressum'));
  assert.ok(sitemap.includes('isDeMarketEnabled()'), 'sitemap lists DE pages only when enabled');
  assert.equal(deMarket.DE_ROUTES.impressum, '/de/impressum');
  assert.equal(deMarket.DE_ROUTES.datenschutz, '/de/datenschutz');
});

console.log(`\n${passed} DE market tests passed`);
