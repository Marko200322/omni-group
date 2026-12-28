#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = (process.env.WEB_BASE || 'http://164.68.127.15:3010').replace(/\/$/, '');
const API = (process.env.ATINA_API_BASE || 'http://164.68.127.15:3000').replace(/\/$/, '');

const WANT = {
  'setup-quick': 690,
  'setup-full': 1590,
  'setup-custom': 1290,
  audit: 890,
  integration: 890,
};

const catalogSrc = readFileSync(
  join(root, 'atina-platform/atina/src/modules/billing/lib/base-deliverable-catalog.ts'),
  'utf8',
);
const anchors = {};
for (const id of Object.keys(WANT)) {
  const re = new RegExp(`id: '${id}'[\\s\\S]*?anchorEur: (\\d+)`);
  const m = catalogSrc.match(re);
  anchors[id] = m ? Number(m[1]) : null;
}

const pricingHtml = await (await fetch(`${WEB}/pricing`)).text();
const onPage = {};
for (const [id, eur] of Object.entries(WANT)) {
  const variants = [String(eur), eur.toLocaleString('en-US'), eur.toLocaleString('de-DE')];
  onPage[id] = {
    anchor: eur,
    visible: variants.some((v) => pricingHtml.includes(v) || pricingHtml.includes(`€${v}`)),
  };
}

const deliv = await fetch(`${API}/api/v1/billing/deliverables`);
const delivJson = await deliv.json().catch(() => ({}));
const rows = Array.isArray(delivJson.data) ? delivJson.data : delivJson.data?.items || [];
const liveBase = {};
for (const row of rows) {
  const base = String(row.id || '').split('__')[0];
  if (!(base in WANT)) continue;
  const price = row.anchorEur ?? row.priceEur ?? row.listPriceEur ?? row.basePriceEur ?? null;
  // Prefer exact base id row when present
  if (!liveBase[base] || row.id === base) {
    liveBase[base] = { id: row.id, price, name: row.name };
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  web: WEB,
  api: API,
  catalogAnchors: anchors,
  intentionalSamePrice: {
    auditEqualsIntegration: anchors.audit === 890 && anchors.integration === 890,
    note: 'Both consulting packs share €890 list anchor in base-deliverable-catalog — intentional.',
  },
  pricingPage: onPage,
  liveDeliverablesSample: liveBase,
  matchCatalog: Object.fromEntries(
    Object.entries(WANT).map(([id, eur]) => [id, anchors[id] === eur]),
  ),
};

const allMatch = Object.values(report.matchCatalog).every(Boolean) && report.intentionalSamePrice.auditEqualsIntegration;
report.verdict = allMatch ? 'PASS_PRICES_INTENTIONAL' : 'FAIL';

const outDir = join(root, 'docs/evidence');
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
writeFileSync(join(outDir, `_marko-pricing-sku-${stamp}.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(allMatch ? 0 : 1);
