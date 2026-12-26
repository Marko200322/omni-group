import { readFileSync } from 'fs';
import { join } from 'path';
import { INDUSTRY_CATEGORIES } from '../../../../modules/billing/lib/category-pricing';
import {
  GENERIC_BUYER_PAINS,
  INDUSTRY_BUYER_PAINS,
  industryBuyerPainsForPackage,
  resolveIndustryBuyerPains,
} from '../../../../modules/billing/lib/industry-buyer-pains';
import { PACKAGE_PROBLEM_SPECS } from '../../../../modules/billing/lib/package-industry-problems';

const WEB_LIB = join(__dirname, '../../../../../../../apps/omnigroup-web/src/lib');

/** Internal-operations framing the market research flagged: buyers do not pay for these. */
const INTERNAL_OPS = /(?<!property )\bportals?\b|\bchat\b|spreadsheet|hand-?offs?\b|\bSOPs?\b|tribal|\bCRM\b|\binbox\b|single source of truth/i;
/** Features we do not deliver, or deliver only once the client connects their own keys. */
const UNDELIVERED_CLAIMS =
  /automatic|automated|guarantee|online booking|booking system|receptionist|answer(ing)? (the )?(phone|calls)|accessib|ADA\b|WCAG|BFSG|lawsuit/i;
const REGULATED_CLAIMS = /\bPHI\b|HIPAA|GDPR|\bleaks?\b|tax advice|legal advice/i;
/** Packages that do not change a buyer outcome on their own (Omni support lanes, scaffolds, docs-only configs). */
const NOT_BUYER_OUTCOME_PACKAGES = new Set([
  'support-priority',
  'support-dedicated',
  'integration',
  'setup-custom',
  'custom-combo',
  'custom-scoped',
  'custom-software',
]);

describe('industry-buyer-pains', () => {
  const allLists = [...Object.entries(INDUSTRY_BUYER_PAINS), ['generic', GENERIC_BUYER_PAINS] as const];

  it('has an industry-specific list for every one of the 50 industries', () => {
    expect(INDUSTRY_CATEGORIES).toHaveLength(50);
    for (const cat of INDUSTRY_CATEGORIES) {
      const pains = resolveIndustryBuyerPains(cat.slug);
      expect({ slug: cat.slug, generic: pains === GENERIC_BUYER_PAINS }).toEqual({
        slug: cat.slug,
        generic: false,
      });
      expect(pains.length).toBeGreaterThanOrEqual(4);
      expect(pains.length).toBeLessThanOrEqual(6);
    }
    expect(resolveIndustryBuyerPains('real-estate')).toBe(INDUSTRY_BUYER_PAINS.real_estate);
    expect(resolveIndustryBuyerPains('unknown-niche')).toBe(GENERIC_BUYER_PAINS);
  });

  it('states buyer outcomes without statistics, internal-ops framing, or undelivered features', () => {
    for (const [slug, pains] of allLists) {
      const texts = pains.map((p) => p.text);
      expect(new Set(texts).size).toBe(texts.length);
      for (const text of texts) {
        const hit = {
          slug,
          text,
          digits: /\d/.test(text),
          internalOps: INTERNAL_OPS.test(text),
          undelivered: UNDELIVERED_CLAIMS.test(text),
          regulated: REGULATED_CLAIMS.test(text),
        };
        expect(hit).toEqual({
          slug,
          text,
          digits: false,
          internalOps: false,
          undelivered: false,
          regulated: false,
        });
        expect(text.length).toBeLessThanOrEqual(100);
      }
    }
  });

  it('maps every problem to at least one real package that changes that outcome', () => {
    for (const [slug, pains] of allLists) {
      for (const p of pains) {
        expect({ slug, text: p.text, hasPackage: p.packages.length > 0 }).toEqual({
          slug,
          text: p.text,
          hasPackage: true,
        });
        for (const id of p.packages) {
          expect({ slug, id, known: Boolean(PACKAGE_PROBLEM_SPECS[id]) }).toEqual({ slug, id, known: true });
          expect({ slug, id, buyerOutcome: !NOT_BUYER_OUTCOME_PACKAGES.has(id) }).toEqual({
            slug,
            id,
            buyerOutcome: true,
          });
        }
      }
    }
  });

  it('routes review, search, and shop problems only to the packages that deliver them', () => {
    for (const [, pains] of allLists) {
      for (const p of pains) {
        if (/reviews?\b/i.test(p.text) && !/review to share|written review/i.test(p.text)) {
          expect(p.packages).toEqual(['reputation-management']);
        }
        if (p.packages.includes('website-ecommerce')) {
          expect(p.text).toMatch(/shop|store|online orders/i);
        }
        if (p.packages.includes('white-label-setup')) {
          expect(p.text).toMatch(/without hiring/i);
        }
      }
    }
    expect(industryBuyerPainsForPackage('home_services', 'seo-audit')).toContain(
      'Competitors show up first in local Google results',
    );
    expect(industryBuyerPainsForPackage('home_services', 'landing')).not.toContain(
      'Competitors show up first in local Google results',
    );
  });

  it('keeps the web industry-pains.json mirror identical', () => {
    const web = JSON.parse(readFileSync(join(WEB_LIB, 'industry-pains.json'), 'utf8')) as Record<
      string,
      string[]
    >;
    const expected = Object.fromEntries(
      Object.entries(INDUSTRY_BUYER_PAINS).map(([slug, pains]) => [slug, pains.map((p) => p.text)]),
    );
    expect(web).toEqual(expected);

    const webTs = readFileSync(join(WEB_LIB, 'industry-pains.ts'), 'utf8');
    for (const p of GENERIC_BUYER_PAINS) {
      expect(webTs).toContain(`'${p.text}'`);
    }
  });

  it('keeps the landing-page frames aligned one-to-one with the buyer pains', () => {
    const frames = JSON.parse(readFileSync(join(WEB_LIB, 'industry-pain-frames.json'), 'utf8')) as Record<
      string,
      Array<{ text: string; packages: string[] }>
    >;
    const expected: Record<string, readonly { packages: readonly string[] }[]> = {
      ...INDUSTRY_BUYER_PAINS,
      _default: GENERIC_BUYER_PAINS,
    };
    expect(Object.keys(frames).sort()).toEqual(Object.keys(expected).sort());
    for (const [slug, pains] of Object.entries(expected)) {
      const list = frames[slug]!;
      expect(list.map((f) => f.packages)).toEqual(pains.map((p) => [...p.packages]));
      for (const { text } of list) {
        expect(text).toContain('{work}');
        expect(text).not.toMatch(/\d/);
        expect(text).not.toMatch(INTERNAL_OPS);
        expect(text).not.toMatch(UNDELIVERED_CLAIMS);
        expect(text).not.toMatch(REGULATED_CLAIMS);
      }
    }
  });
});
