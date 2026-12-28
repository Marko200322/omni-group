/**
 * Landing recommendations must come from the category's buyer problems, stay relevant,
 * and never dump the full catalog.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

const mapSrc = readFileSync(join(root, 'src/lib/industry-sku-map.ts'), 'utf8');
const fallback = readFileSync(join(root, 'src/lib/public-site-api.ts'), 'utf8');
const landing = readFileSync(join(root, 'src/components/marketing/VerticalLanding.tsx'), 'utf8');
const atinaProfiles = readFileSync(
  join(root, '../../atina-platform/atina/src/modules/autonomy-loop/lib/vertical-delivery-profiles.ts'),
  'utf8',
);

assert(fallback.includes('recommendSkusForIndustry'), 'Fallback landings must use the capability map');
assert(!fallback.includes('DELIVERABLE_CATALOG.map((d) => ({'), 'Fallback must not list every SKU');
assert(landing.includes('recommendSkusForIndustry'), 'Vertical landing must use the capability map');
assert(!landing.includes('pack.recommendedDeliverables'), 'Landing must recommend packages tied to the listed problems');
assert(!landing.includes('workflowSteps'), 'Landing must not show internal module steps');
assert(!/AI support for this niche/.test(landing), 'Vertical package card must not claim AI support');
assert(mapSrc.includes("from './industry-pain-frames.json'"), 'Recommendations must derive from the buyer-problem frames');
assert(atinaProfiles.includes('legacyPrimaryDeliverables'), 'Legacy SMB profiles must pick SKUs by cluster');
assert(atinaProfiles.includes("if (regulated.has(slug)) return ['audit'"), 'Regulated industries must not default to lead-gen');

const frames = JSON.parse(readFileSync(join(root, 'src/lib/industry-pain-frames.json'), 'utf8'));
const categoriesWith = (id) => Object.keys(frames).filter((k) => frames[k].some((f) => f.packages.includes(id)));
const SHOP_CATEGORIES = new Set(['ecommerce', 'retail', 'agriculture']);
for (const k of categoriesWith('website-ecommerce')) {
  assert(SHOP_CATEGORIES.has(k), `Storefront recommended for non-selling category ${k}`);
}
for (const k of ['healthcare', 'government', 'energy', 'industrial']) {
  assert(!categoriesWith('lead-gen-retainer').includes(k), `Regulated category ${k} must not be sold lead-gen`);
}
for (const id of ['support-priority', 'support-dedicated', 'integration', 'custom-software', 'setup-custom']) {
  assert(categoriesWith(id).length === 0, `${id} does not solve a buyer problem and must not be mapped to one`);
}
const why = mapSrc.slice(mapSrc.indexOf('BUYER_SKU_WHY'), mapSrc.indexOf('LANDING_SKU_LIMIT'));
assert(/reputation-management'[^\n]*need setup/.test(why), 'Review package must disclose that automated requests need setup');
assert(/email-marketing'[^\n]*once it is connected/.test(why), 'Email package must disclose that sending is not connected');
assert(/lead-gen-retainer'[^\n]*only once/.test(why), 'Lead gen must disclose that live sourcing needs connected accounts');

const catalog = JSON.parse(readFileSync(join(root, 'src/lib/generated-verticals-index.json'), 'utf8'));
const categories = new Set(
  (catalog.verticals || [])
    .filter((row) => row.hasPage && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug))
    .map((row) => row.category),
);
assert(categories.size >= 40, `Expected many industry categories, found ${categories.size}`);

console.log('test-industry-sku-map: ok', { categories: categories.size });
