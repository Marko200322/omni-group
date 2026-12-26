/**
 * Legal pages must share company identity and must not invent registration details.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return readFileSync(join(root, rel), 'utf8');
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

const termsArchive = read('src/legal/terms/index.ts');
const termsVersion = read('src/lib/b2b-buyer.ts').match(/B2B_TERMS_VERSION = '([^']+)'/)?.[1];
const termsSha = read('src/lib/b2b-buyer.ts').match(/B2B_TERMS_SHA256 = '([0-9a-f]{64})'/)?.[1];
const pages = {
  terms: read('src/legal/terms/TermsDocument.tsx') + read(`src/legal/terms/${termsVersion}.tsx`),
  privacy: read('src/app/(marketing)/legal/privacy/page.tsx'),
  cookies: read('src/app/(marketing)/legal/cookies/page.tsx'),
  refund: read('src/app/(marketing)/legal/refund/page.tsx'),
  impressum: read('src/app/(marketing)/legal/impressum/page.tsx'),
};
const company = read('src/lib/site-company.ts');
const processors = read('src/lib/data-processors.ts');

assert(company.includes('hello@omnigrouptech.com'), 'Public company email must stay the domain inbox');
assert(company.includes('TRANSACTIONAL_LOCAL'), 'Public contact must reject noreply / transactional From');
assert(!company.includes('support@omnigrouptech.com'), 'Do not invent a public support@ inbox');
assert(!company.includes('billing@omnigrouptech.com'), 'Do not invent a public billing@ inbox');
assert(company.includes('NEXT_PUBLIC_COMPANY_LEGAL_NAME'), 'Legal name must come from env, not invented copy');

for (const [name, src] of Object.entries(pages)) {
  assert(src.includes('getSiteCompany'), `${name} must use getSiteCompany`);
  assert(!/PIB\s+\d{5,}/.test(src), `${name} must not invent a tax ID`);
  assert(!/Acme|Example LLC|TODO company/i.test(src), `${name} must not use placeholder company names`);
}

assert(pages.terms.includes('after formal incorporation'), 'Terms must stay transparent if the firm is not registered');
assert(pages.privacy.includes('after formal incorporation'), 'Privacy must stay transparent if the firm is not registered');
assert(pages.impressum.includes('hasLegal'), 'Impressum must branch on real registration fields');
assert(!pages.impressum.includes('IBAN RS') && !/IBAN\s+[A-Z]{2}\d{2}/.test(pages.impressum), 'Impressum must not invent an IBAN');

const cardDefault = /Default checkout is card|Card checkout\s+via Stripe|Stripe confirms|chargeback/i;
for (const name of ['terms', 'refund', 'impressum', 'cookies', 'privacy']) {
  assert(!cardDefault.test(pages[name]), `${name} must not describe Stripe card checkout as the payment path`);
}
for (const name of ['terms', 'refund', 'impressum']) {
  assert(/manual bank transfer|bank transfer/i.test(pages[name]), `${name} must describe manual bank transfer`);
  assert(pages[name].includes('businesses only'), `${name} must state that we sell to businesses only`);
}
assert(company.includes('NEXT_PUBLIC_GDPR_UK_REPRESENTATIVE'), 'UK representative must come from env');

assert(pages.privacy.includes('DATA_PROCESSORS'), 'Privacy must render the data-processor inventory');
assert(pages.privacy.includes('DATA_CATEGORIES'), 'Privacy must list actual data categories');
for (const field of ['legalName', 'address', 'registrationNumber', 'taxId', 'representative']) {
  assert(pages.privacy.includes(`company.${field}`), `Privacy controller block must render company.${field} from env`);
}
for (const marker of [
  'Art. 6(1)(b)',
  'Art. 6(1)(c)',
  'Art. 6(1)(f)',
  'Art. 6(1)(a)',
  'International data transfers',
  'Standard Contractual Clauses',
  'Retention',
  'UK GDPR',
  'CCPA',
  'do not sell personal information',
  'Information Commissioner',
  'Commissioner for Information of Public Importance and Personal Data Protection',
  'company.euRepresentative',
  'company.ukRepresentative',
  'Art. 27 GDPR',
  'Art. 27 UK GDPR',
]) {
  assert(pages.privacy.includes(marker), `Privacy must cover: ${marker}`);
}

const legalPolicy = read('src/lib/legal-policy.ts');
assert(pages.terms.includes('SANCTIONED_REGIONS'), 'Terms must render the sanctioned regions list');
for (const region of ['Iran', 'North Korea', 'Syria', 'Cuba', 'Crimea', 'occupied regions of Ukraine']) {
  assert(legalPolicy.includes(region), `Sanctioned regions must include ${region}`);
}
assert(pages.refund.includes('right of withdrawal'), 'Refund must state that the consumer withdrawal right does not apply');
assert(processors.includes("id: 'stripe'"), 'Inventory must include Stripe');
assert(processors.includes("id: 'resend'"), 'Inventory must include Resend');
assert(processors.includes("id: 'openrouter'"), 'Inventory must include the AI provider');
assert(pages.cookies.includes('og_session'), 'Cookies must name the session cookie');
assert(pages.cookies.includes('Accept analytics'), 'Cookies must require analytics consent before pixels');
assert(pages.cookies.includes('<CookieSettingsButton'), 'Cookies must let visitors reopen the banner to withdraw consent');
assert(read('src/components/marketing/MarketingPixels.tsx').includes('hasAnalyticsConsent'), 'Pixels must wait for analytics consent');
assert(read('src/components/marketing/CookieBanner.tsx').includes('writeCookieConsent'), 'Banner must persist cookie preference');
assert(pages.refund.includes('14 days'), 'Refund window must stay documented');
assert(pages.refund.includes('supportEmail'), 'Refund contact must use the shared company email');

const sha256 = (rel) => createHash('sha256').update(read(rel).replace(/\r\n/g, '\n')).digest('hex');
const archived = [...termsArchive.matchAll(/version: '([^']+)',\s*updated: '([^']+)',\s*sha256: '([0-9a-f]{64})'/g)];
assert(archived.length >= 1, 'TERMS_ARCHIVE must list every accepted terms version');
for (const [, version, updated, hash] of archived) {
  assert(updated === version, `Terms ${version}: "Last updated" must match the version`);
  assert(sha256(`src/legal/terms/${version}.tsx`) === hash, `Archived terms ${version} changed — add a new version instead of editing it`);
  assert(termsArchive.includes(`from './${version}'`), `TERMS_ARCHIVE must render src/legal/terms/${version}.tsx`);
}
assert(archived.some(([, version]) => version === termsVersion), `B2B_TERMS_VERSION ${termsVersion} must be archived`);
assert(archived.find(([, version]) => version === termsVersion)?.[3] === termsSha, 'B2B_TERMS_SHA256 must be the hash of the current archived terms');
assert(read('src/app/(marketing)/legal/terms/page.tsx').includes('currentTerms()'), 'Terms page must render the current archived version');
assert(read('src/legal/terms/TermsDocument.tsx').includes('Version {terms.version} · Last updated: {terms.updated}'), 'Terms page must show the version as last updated');

const regulatedBundle = read('src/lib/regulated-founding-partner.ts');
const plans = read('src/lib/marketing-plans.ts');
for (const [label, src] of [['regulated bundle', regulatedBundle], ['marketing plans', plans]]) {
  assert(!/data residency|\bBAA\b|HIPAA|signed DPA|99\.9%/i.test(src), `${label}: no EU residency, BAA/HIPAA or 99.9% claims (no document backs them)`);
}
assert(regulatedBundle.includes('Standard DPA (GDPR Art. 28) in every contract'), 'Pricing must describe the DPA as the contract annex');
assert(/SLA.*services agreement.*€5,000/s.test(regulatedBundle), 'Pricing must tie the SLA to the services agreement above €5,000');
assert(plans.includes('SLA with the services agreement for orders above €5,000'), 'Partner plan must not promise an SLA outside the services agreement');

console.log('test-legal-consistency: ok');
