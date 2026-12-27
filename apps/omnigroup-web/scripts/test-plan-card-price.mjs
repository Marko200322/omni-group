/**
 * SaaS checkout charges exactly the card price, in every industry (src/lib/saas-plans.ts, category-pricing.ts).
 * Run: node scripts/test-plan-card-price.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = mkdtempSync(join(tmpdir(), 'plan-card-price-'));
for (const name of ['market-pricing', 'category-pricing', 'saas-plans']) {
  const source = readFileSync(join(root, `src/lib/${name}.ts`), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  writeFileSync(join(outDir, `${name}.mjs`), outputText.replace(/from '\.\/([\w-]+)'/g, "from './$1.mjs'"));
}
const plans = await import(pathToFileURL(join(outDir, 'saas-plans.mjs')).href);
const pricing = await import(pathToFileURL(join(outDir, 'category-pricing.mjs')).href);

for (const plan of plans.SAAS_PLANS) {
  for (const cycle of ['monthly', 'yearly']) {
    for (const currency of ['EUR', 'USD']) {
      assert.equal(plans.getCheckoutPlanPrice(plan.slug, cycle, currency), plan[cycle][currency]);
    }
    assert.equal(pricing.getPlanListPrice(plan.slug, cycle), plan[cycle].EUR, `${plan.slug} ${cycle} list = EUR card`);
  }
}
assert.equal(plans.getCheckoutPlanPrice('starter', 'monthly', 'EUR'), 39, '€39 on the card is €39 at checkout');
assert.equal(plans.getCheckoutPlanPrice('pro', 'monthly', 'EUR'), 149, '€149 on the card is €149 at checkout');

for (const row of pricing.getCategoryPricingMatrix()) {
  for (const p of row.plans) {
    assert.equal(p.monthly, plans.getSaaSPlanPrice(p.slug, 'monthly', 'EUR'), `${row.slug} ${p.slug} monthly`);
    assert.equal(p.yearly, plans.getSaaSPlanPrice(p.slug, 'yearly', 'EUR'), `${row.slug} ${p.slug} yearly`);
  }
}
assert.equal(pricing.getModulePriceLabel('platform', ['starter', 'pro', 'enterprise']), 'in bundle from €39/mo');

// A founding price on the card must come from the server's promo status (what checkout applies), never from
// the build flag alone: if the status request fails, the card falls back to the list price.
const card = readFileSync(join(root, 'src/components/marketing/SaaSPlanPricing.tsx'), 'utf8');
assert.match(card, /const foundingActive = Boolean\(status\?\.active\);/);
assert.ok(!card.includes('isFoundingClientPromoEnabled'), 'plan card does not read the founding build flag');
const banner = readFileSync(join(root, 'src/components/marketing/FoundingClientPromoBanner.tsx'), 'utf8');
assert.match(banner, /if \(!status\?\.enabled\) return null;/);
assert.ok(!banner.includes('isFoundingClientPromoEnabled'), 'founding banner does not read the build flag');

console.log('test-plan-card-price: ok');
