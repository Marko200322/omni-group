/**
 * Fails if public Pricing / Packages / Services can show different list prices
 * or mixed sale status. Run: node scripts/test-public-catalog-consistency.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '..', '..');

function read(rel) {
  return readFileSync(join(root, rel), 'utf8');
}

function readRepo(rel) {
  return readFileSync(join(repo, rel), 'utf8');
}

const pricing = read('src/app/(marketing)/pricing/page.tsx');
const products = read('src/app/(marketing)/products/page.tsx');
const services = read('src/app/(marketing)/services/page.tsx');
const offers = read('src/lib/client-offers.ts');
const siteCompany = read('src/lib/site-company.ts');
const footer = read('src/components/Footer.tsx');
const verticalLanding = read('src/components/marketing/VerticalLanding.tsx');
const offerCard = read('src/components/marketing/OfferCard.tsx');
const catalogUi = read('src/lib/deliverable-catalog-ui.ts');
const marketingCatalog = read('src/lib/marketing-catalog.ts');
const contactForm = read('src/app/(marketing)/contact/ContactForm.tsx');
const contactRoute = read('src/app/api/contact/route.ts');
const marketingPlans = read('src/lib/marketing-plans.ts');
const quotePanel = read('src/components/platform/DeliverableQuotePanel.tsx');
const home = read('src/app/(marketing)/HomePageClient.tsx');
const publicCatalog = read('src/lib/public-catalog.ts');
const parity = read('src/lib/public-catalog-parity.ts');
const saleStatus = read('src/lib/sale-status.ts');
const availability = read('src/lib/package-delivery-spec.ts');
const catalog = read('src/lib/deliverable-catalog.ts');
const saasPlans = read('src/lib/saas-plans.ts');
const saasPricing = read('src/components/marketing/SaaSPlanPricing.tsx');
const payments = readRepo('atina-platform/atina/src/modules/payments/service/payments.service.ts');

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

assert(!pricing.includes('priceOverrideEur'), 'Pricing page must not override catalog prices');
assert(!products.includes('priceOverrideEur'), 'Packages page must not override catalog prices');
assert(!services.includes('priceOverrideEur'), 'Services page must not override catalog prices');
assert(!pricing.includes('calculateDeliverableQuote'), 'Pricing must use list prices, not quote calculator');
assert(!products.includes('calculateDeliverableQuote'), 'Packages must use list prices, not quote calculator');
assert(offers.includes('getPublicListPriceEur'), 'client-offers must export getPublicListPriceEur');
assert(offers.includes('getPublicCatalogStats'), 'client-offers must export getPublicCatalogStats');
assert(offers.includes('expertServiceCount'), 'Catalog stats must split expert services from bundles');
assert(offers.includes('bundleCount'), 'Catalog stats must count bundle SKUs separately');
assert(offers.includes('excludeBundles'), 'Offer lists must be able to hide bundles from the grid');
assert(
  home.includes('Industry packages') && home.includes('sellablePackages'),
  'Homepage must surface full industry package count (not only 20 base SKUs)',
);
assert(
  home.includes('capabilities') && home.includes('industries'),
  'Homepage must state capabilities × industries catalog math',
);
assert(pricing.includes('excludeBundles: true'), 'Pricing grid must not double-count bundles');
assert(products.includes('excludeBundles: true'), 'Packages grid must not double-count bundles');
assert(services.includes('excludeBundles: true'), 'Services grid must not double-count bundles');
assert(offers.includes('saleStatus: OfferSaleStatus'), 'ClientOffer must carry saleStatus');
assert(offers.includes('export function publicOfferWhen'), 'Timeline must be derived from saleStatus');
assert(
  !/when:\s*'When this package opens/.test(offers),
  'Offer copy must not use When this package opens as a delivery timeline',
);
assert(
  !/when:\s*'Monthly · when package is open'/.test(offers),
  'Offer copy must not use when package is open as a delivery timeline',
);
assert(!offers.includes('Opens as the factory grows'), 'Ready packages must not say the factory still has to grow');
assert(offerCard.includes('publicOfferWhen'), 'OfferCard must rewrite timeline from saleStatus');
assert(
  offers.includes('return getPackageAnchorEur(deliverableId)'),
  'Public list price must be the package anchor',
);
assert(verticalLanding.includes('getPublicListPriceEur'), 'Industry landings must use public list prices');
assert(verticalLanding.includes('saleStatus'), 'Industry landings must use the shared sale-status enum');
assert(!offerCard.includes('priceOverrideEur'), 'OfferCard must not accept a price override');
assert(catalogUi.includes('getPublicListPriceEur'), 'Catalog UI builder must use public list prices');
assert(!catalogUi.includes('calculateDeliverableQuote'), 'Catalog UI must not use the quote calculator');
assert(marketingCatalog.includes('getPublicListPriceEur'), 'Marketing catalog overlay must use public list prices');
assert(
  marketingCatalog.includes('export const SERVICE_CATEGORIES = withPhaseServiceCatalog'),
  'SERVICE_CATEGORIES must be exported already overlaid with list prices',
);
assert(
  marketingCatalog.includes('export const PRODUCT_CATEGORIES = withCatalogPricing'),
  'PRODUCT_CATEGORIES must overlay labels from the SaaS price book',
);
assert(!/from €99/.test(marketingCatalog), 'Marketing product catalog must not keep leftover €99 labels');
assert(
  quotePanel.includes('getPublicListPriceEur') && quotePanel.includes('listPriceEur'),
  'Dashboard checkout must show the public list price',
);
assert(home.includes('getSaaSPlanPrice'), 'Homepage SaaS teaser must read the SaaS price book');
assert(home.includes('getPublicCatalogStats'), 'Homepage expert-service count must read the catalog');
assert(publicCatalog.includes('getPublicListPriceEur'), 'public-catalog.ts is the commerce barrel');
assert(parity.includes('findPublicCatalogMismatches'), 'Parity helper must exist for catalog diffs');
assert(parity.includes('billing'), 'Parity must fail when billing period drifts');
assert(parity.includes('READY_TO_BUY missing checkout route'), 'Parity must require a valid checkout route');
assert(parity.includes('quote-engine'), 'Parity must reject quote-engine prices on public offers');
assert(parity.includes('calculateDeliverableQuote'), 'Parity must compare list vs quote engine');
assert(publicCatalog.includes('listPublicProducts'), 'public-catalog must export listPublicProducts');
assert(pricing.includes('listClientOffers'), 'Pricing must list the shared catalog');
assert(products.includes('listClientOffers'), 'Packages must list the shared catalog');
assert(services.includes('listClientOffers'), 'Services must list the shared catalog');
assert(!siteCompany.includes('CONTACT_EMAIL_TO'), 'Public company email must not read CONTACT_EMAIL_TO');
assert(siteCompany.includes('hello@omnigrouptech.com'), 'Public company email must default to domain inbox');
assert(siteCompany.includes('Never render personal inboxes'), 'Public identity must block personal inboxes');
assert(footer.includes('publicSupportEmail'), 'Footer must sanitize personal inboxes');
assert(footer.includes('getSaaSPlanPrice'), 'Footer SaaS teaser must read the SaaS price book');
assert(saasPricing.includes('getSaaSPlanPrice'), 'SaaS comparison must read Omni Launch from the price book');
assert(marketingPlans.includes('getPublicListPriceEur'), 'Legacy add-ons must read public list prices');
assert(saleStatus.includes("READY_TO_BUY' | 'COMING_SOON' | 'REQUEST_QUOTE'"), 'One sale-status enum');
assert(availability.includes('saleStatus: OfferSaleStatus'), 'PackageAvailability must carry saleStatus');
assert(availability.includes('quoteOnly'), 'Availability must support REQUEST_QUOTE packages');
assert(offerCard.includes("saleStatus === 'READY_TO_BUY'"), 'Buy now only when READY_TO_BUY');
assert(offerCard.includes("saleStatus === 'REQUEST_QUOTE'"), 'Quote CTA only when REQUEST_QUOTE');
assert(offerCard.includes('Buy now'), 'Ready packages keep a Buy now CTA');
assert(offerCard.includes('Best for:'), 'OfferCard must render Best for from catalog when present');
assert(offers.includes('bestFor: d.bestFor'), 'ClientOffer must pass through catalog bestFor');
const catalogTypes = read('src/lib/deliverable-catalog-types.ts');
assert(
  catalog.includes("bestFor?: string") || catalogTypes.includes("bestFor?: string"),
  'Deliverable catalog must define optional bestFor',
);
assert(catalog.includes("bestFor: 'founders who need a tech audit"), 'Ops clarity bundle must have Best for copy');
assert(catalog.includes("bestFor: 'niche businesses wanting industry CRM"), 'Vertical solution must have Best for copy');
assert(catalog.includes("bestFor: 'agencies and partners reselling"), 'White-label packaging must have Best for copy');
assert(!/ready \?[\s\S]*Buy now[\s\S]*:[\s\S]*Buy now/.test(offerCard), 'COMING_SOON must not render Buy now');
assert(payments.includes('getPackageAnchorEur'), 'Atina checkout must import the shared list-price function');
assert(payments.includes('listPriceEur'), 'Atina deliverable checkout must retain the package list price');
assert(
  payments.includes('applyDeliverableIntroPrice') && payments.includes('priced.chargeEur'),
  'Atina deliverable checkout must charge intro (−18% first 50) or full list via priced.chargeEur',
);
assert(
  !/createDeliverable(?:Manual|Stripe)Checkout[\s\S]{0,1800}calculateDeliverableQuote/.test(payments),
  'Atina deliverable checkout must not call the quote calculator',
);
assert(!payments.includes('quotedSubtotalEur'), 'Checkout metadata must not store a second quote price');

const publicPages = [pricing, products, services, footer, read('src/app/(marketing)/layout.tsx')];
for (const src of publicPages) {
  assert(!/markokosic020@gmail\.com/.test(src), 'Personal Gmail must not appear in public UI source');
}

for (const [name, src] of [
  ['Pricing', pricing],
  ['Packages', products],
  ['Services', services],
]) {
  assert(!/€\d/.test(src), `${name} page must not hardcode euro prices`);
}

const rawItems = [...catalog.matchAll(/id:\s*'([^']+)'[\s\S]*?name:\s*'([^']+)'[\s\S]*?anchorEur:\s*(\d+)/g)].map(
  (m) => ({ id: m[1], name: m[2], anchor: Number(m[3]) }),
);
assert(rawItems.length >= 17, `Expected the raw deliverable catalog, found ${rawItems.length}`);

const specIds = new Set(
  [...availability.matchAll(/deliverableId:\s*'([^']+)'/g)].map((m) => m[1]),
);
for (const item of rawItems) {
  assert(specIds.has(item.id), `${item.id} is in the catalog but missing from package-delivery-spec`);
}

const offerNames = new Set(
  [...offers.matchAll(/^\s+'([a-z0-9-]+)':\s*\{/gm)].map((m) => m[1]),
);
for (const item of rawItems) {
  assert(
    offerNames.has(item.id) || offers.includes('fallbackCopy'),
    `${item.id} has no client-offer copy and no fallback`,
  );
}

assert(saasPlans.includes('monthly: { EUR: 39, USD: 45 }'), 'SaaS Launch list price must stay 39/45 unless explicitly changed');
assert(saasPlans.includes('monthly: { EUR: 149, USD: 169 }'), 'SaaS Growth list price must stay 149/169 unless explicitly changed');
assert(existsSync(join(root, 'src/lib/sale-status.ts')), 'sale-status.ts must exist');
assert(contactForm.includes('CONTACT_BUDGETS'), 'Contact form must collect budget from the shared intake enum');
assert(contactForm.includes('CONTACT_TIMELINES'), 'Contact form must collect timeline from the shared intake enum');
assert(contactForm.includes('name="consent"'), 'Contact form must require consent');
assert(contactRoute.includes('consent_required'), 'Contact API must reject missing consent');
assert(contactRoute.includes('parseContactBudget'), 'Contact API must validate budget against the shared enum');

// custom-combo is listed with "Buy now" (list price 0 until parts are picked), so the order page must offer a picker.
const priceRoute = read('src/app/api/atina/payments/deliverable-price/[deliverableId]/route.ts');
assert(
  quotePanel.includes('listComboPartOptions()') && quotePanel.includes('...comboBody'),
  'Order panel must let buyers pick custom-combo parts and send comboParts to checkout',
);
assert(
  quotePanel.includes('!isCombo && listPriceEur <= 0'),
  'Order panel must not render empty for custom-combo (list price is 0 until parts are picked)',
);
assert(
  priceRoute.includes("qs.set('comboParts'") && priceRoute.includes("qs.set('industryCategory'"),
  'Deliverable price BFF must forward comboParts + industryCategory so combo quotes match checkout',
);
assert(
  priceRoute.includes("qs.set('buyerCountry'") && quotePanel.includes('buyerCountry,'),
  'Order panel must quote for the buyer company country so the shown price equals checkout (country index)',
);
assert(
  offers.includes('applyCountryPriceIndex') && pricing.includes('country: buyerCountry'),
  'Pricing cards must apply the same country index as checkout',
);
assert(!availability.includes('comboParts[]'), 'Public custom-combo card must not show API field names');
assert(
  offerCard.includes('offer.priceEur > 0') && offerCard.includes('Sum of the packages you pick'),
  'Offer card must not show "€0" for custom-combo; it is priced from the picked parts',
);

// Country index and industry cap must be identical on web (display) and Atina (checkout/invoice).
const countryBlock = (src) => src.slice(src.indexOf('export const COUNTRY_PRICE_GROUPS'), src.indexOf('export const COUNTRY_PRICE_INDEX'));
const webCountry = read('src/lib/country-pricing.ts');
const atinaCountry = readRepo('atina-platform/atina/src/modules/billing/lib/country-pricing.ts');
assert(countryBlock(webCountry).includes("'RS'"), 'web country-pricing must list RS');
assert(countryBlock(webCountry) === countryBlock(atinaCountry), 'COUNTRY_PRICE_GROUPS drift between web and Atina');
const capOf = (src) => [...src.matchAll(/INDUSTRY_PRICE_MULTIPLIER_(MIN|MAX) = ([\d.]+)/g)].map((m) => m.slice(1).join('=')).join(',');
const atinaCategory = readRepo('atina-platform/atina/src/modules/billing/lib/category-pricing.ts');
assert(capOf(read('src/lib/category-pricing.ts')) === 'MIN=0.8,MAX=1.2', 'web industry multiplier cap must be 0.8–1.2');
assert(capOf(atinaCategory) === 'MIN=0.8,MAX=1.2', 'Atina industry multiplier cap must be 0.8–1.2');

const INTERNAL_COPY = /LINKEDIN_ADS|GOOGLE_ADS_|LEAD_[A-Z_]+|APOLLO_API_KEY|MARKETING_ADS|Titanis|Math\.random|leads_generated|PRODUCT\/SERVICE|\bPASS\b/;
const webSpec = read('src/lib/package-delivery-spec.ts');
const atinaSpec = readRepo('atina-platform/atina/src/modules/billing/lib/package-delivery-spec.ts');
const webCatalog = read('src/lib/deliverable-catalog.ts');
const atinaCatalog = readRepo('atina-platform/atina/src/modules/billing/lib/base-deliverable-catalog.ts');
function specBlock(src, id) {
  const start = src.indexOf(`deliverableId: '${id}',`);
  return start < 0 ? '' : src.slice(start, src.indexOf('anchorByPhase', start));
}
function catalogLine(src, id) {
  return src.split('\n').find((l) => l.includes(`{ id: '${id}',`)) ?? '';
}
for (const id of ['lead-gen-retainer', 'ai-support-retainer', 'support-priority']) {
  const block = specBlock(webSpec, id);
  if (id !== 'support-priority') {
    assert(block && block === specBlock(atinaSpec, id), `${id} card text must be identical in web and Atina package-delivery-spec`);
  }
  assert(catalogLine(webCatalog, id) === catalogLine(atinaCatalog, id), `${id} catalog entry must match between web and Atina`);
  for (const text of [block, catalogLine(webCatalog, id)]) {
    assert(!INTERNAL_COPY.test(text), `${id} client-facing copy must not expose internal flags or tool names`);
    assert(!/ \? /.test(text), `${id} client-facing copy has a broken character ("?" instead of an arrow or dash)`);
  }
}
assert(/povežete|mesečn/.test(specBlock(webSpec, 'lead-gen-retainer')), 'Serbian lead-gen card text must keep diacritics');
assert(
  ['€250', '€450', '€750'].every((p) => catalogLine(webCatalog, 'support-priority').includes(p)),
  'Care plan description must list all tiers',
);
assert(!/€(?:29|59|99)\b/.test(catalogLine(webCatalog, 'support-priority')), 'Care plan description must not keep the old €29/59/99 tiers');
const floorBlock = (src) =>
  src.slice(src.indexOf('export const SUPPORT_PLAN_MIN_MONTHLY_EUR'), src.indexOf('export function getPackageIndustryMultiplier'));
const webFloor = floorBlock(read('src/lib/category-pricing.ts'));
assert(webFloor.includes('= 250;') && webFloor.includes("'ai-support-retainer'"), 'AI support retainer must have the €250 support-plan floor');
assert(
  webFloor === floorBlock(readRepo('atina-platform/atina/src/modules/billing/lib/category-pricing.ts')),
  'Support-plan price floor drift between web and Atina',
);
assert(
  offers.includes('applyPackagePriceFloor(d.id, applyCountryPriceIndex(') &&
    quotePanel.includes('applyPackagePriceFloor(') &&
    quotePanel.includes('packagePriceFloorEur(deliverableId)'),
  'Pricing cards and the order panel must apply the support-plan floor after the country index and intro, like checkout',
);
for (const id of ['lead-gen-retainer', 'ai-support-retainer']) {
  const offer = offers.slice(offers.indexOf(`'${id}': {`), offers.indexOf('},', offers.indexOf(`'${id}': {`)));
  assert(offer && !INTERNAL_COPY.test(offer), `${id} offer card must not expose internal flags or tool names`);
}

assert(
  quotePanel.includes('{ industryCategory: industryCategory || null }') && quotePanel.includes('buildIndustryPackageId(deliverableId, industryCategory)'),
  'Quote panel must price a base package with a chosen industry as that industry SKU, like checkout',
);
console.log('test-public-catalog-consistency: ok');
