/**
 * Buyer-facing industry list vs full fulfillment catalog.
 * Duplicate legacy/freelance pairs share delivery; buyers see one row, old slugs redirect.
 */
import {
  INDUSTRY_CATEGORIES,
  getIndustryCategory,
  type IndustryCategoryMeta,
} from './category-pricing';

/** Legacy SMB slug → canonical freelance slug (same delivery motor). */
export const INDUSTRY_CANONICAL_SLUG: Record<string, string> = {
  legal: 'legal_services',
  finance: 'finance_accounting',
  education: 'education_training',
  'real-estate': 'real_estate_services',
};

const CANONICAL_TARGETS = new Set(Object.values(INDUSTRY_CANONICAL_SLUG));

export function normalizeIndustrySlugKey(slug: string): string {
  const s = slug.trim().toLowerCase();
  if (getIndustryCategory(s)) return s;
  const underscored = s.replace(/-/g, '_');
  if (getIndustryCategory(underscored)) return underscored;
  const hyphen = underscored.replace(/_/g, '-');
  if (getIndustryCategory(hyphen)) return hyphen;
  return s;
}

/** Map duplicate legacy slugs to the canonical industry buyers should see. */
export function resolveCanonicalIndustrySlug(slug: string | null | undefined): string | null {
  if (!slug?.trim()) return null;
  const key = normalizeIndustrySlugKey(slug);
  return INDUSTRY_CANONICAL_SLUG[key] ?? key;
}

export function isDuplicateIndustryAlias(slug: string): boolean {
  const key = normalizeIndustrySlugKey(slug);
  return Object.prototype.hasOwnProperty.call(INDUSTRY_CANONICAL_SLUG, key);
}

/** Industries shown in browse grids and public “50 → 46” buyer math. */
export function listBuyerVisibleIndustryCategories(): IndustryCategoryMeta[] {
  return INDUSTRY_CATEGORIES.filter((c) => !isDuplicateIndustryAlias(c.slug));
}

export const BUYER_VISIBLE_INDUSTRY_COUNT = listBuyerVisibleIndustryCategories().length;

export function getIndustryRedirectTarget(slug: string): string | null {
  const key = normalizeIndustrySlugKey(slug);
  const target = INDUSTRY_CANONICAL_SLUG[key];
  return target ?? null;
}

/** Regulated / sensitive groups — honest flagship base IDs for public copy (not legal/medical sign-off). */
export const REGULATED_HONEST_FLAGSHIP: Record<string, string> = {
  healthcare: 'audit',
  government: 'audit',
  energy: 'audit',
  industrial: 'audit',
  legal: 'audit',
  legal_services: 'setup-quick',
  finance: 'audit',
  finance_accounting: 'audit',
};

export function flagshipBaseForIndustry(slug: string): string | null {
  const canonical = resolveCanonicalIndustrySlug(slug) ?? normalizeIndustrySlugKey(slug);
  return REGULATED_HONEST_FLAGSHIP[canonical] ?? null;
}

export function isRegulatedHonestIndustry(slug: string): boolean {
  const canonical = resolveCanonicalIndustrySlug(slug) ?? normalizeIndustrySlugKey(slug);
  return (
    getIndustryCategory(canonical)?.tier === 'regulated' ||
    canonical === 'legal_services' ||
    canonical === 'legal' ||
    canonical === 'finance_accounting' ||
    canonical === 'finance'
  );
}

/** `/pricing?industry=` value (legacy or hyphenated slug) → buyer-visible category, or null if unknown. */
export function industryFromPricingQuery(raw: string | null | undefined): string | null {
  const slug = resolveCanonicalIndustrySlug(raw);
  return slug ? getIndustryCategory(slug)?.slug ?? null : null;
}

/** Path/query redirects for Next.js — legacy category slugs → canonical. */
export function industryCategoryRedirectPaths(): { source: string; destination: string }[] {
  return Object.entries(INDUSTRY_CANONICAL_SLUG).map(([legacy, canonical]) => ({
    source: `/pricing/industry/${legacy}`,
    destination: `/pricing?industry=${canonical}`,
  }));
}