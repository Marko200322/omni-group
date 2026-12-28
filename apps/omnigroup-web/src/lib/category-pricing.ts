/** Industry-category pricing — synced with atina billing/lib/category-pricing.ts */

import { getCategoryMarketIndex } from './market-pricing';

export type PlanSlug = 'starter' | 'pro' | 'enterprise';
export type BillingCycle = 'monthly' | 'yearly';
export type PricingTier = 'budget' | 'standard' | 'premium' | 'regulated' | 'nonprofit';

export type IndustryCategoryMeta = {
  slug: string;
  name: string;
  nameSr: string;
  tier: PricingTier;
  note?: string;
};

export const BASE_PLAN_PRICES: Record<PlanSlug, { monthly: number; yearly: number }> = {
  starter: { monthly: 39, yearly: 390 },
  pro: { monthly: 149, yearly: 1490 },
  enterprise: { monthly: 429, yearly: 4290 },
};

export const PRICING_TIER_META: Record<
  PricingTier,
  { label: string; labelSr: string; multiplier: number; description: string }
> = {
  budget: {
    label: 'Budget SMB',
    labelSr: 'Mali biznis',
    multiplier: 0.86,
    description: 'Salons, hospitality, retail — competitive entry vs EU agencies, same deliverables.',
  },
  standard: {
    label: 'Standard',
    labelSr: 'Standard',
    multiplier: 0.96,
    description: 'Typical SMB — aligned with productized EU agency mid-market.',
  },
  premium: {
    label: 'Premium',
    labelSr: 'Premium',
    multiplier: 1.04,
    description: 'Finance, legal, tech — compliance-heavy scope.',
  },
  regulated: {
    label: 'Regulated',
    labelSr: 'Regulisane industrije',
    multiplier: 1.1,
    description: 'Healthcare, public sector, energy — audit trail and DPA annex.',
  },
  nonprofit: {
    label: 'Nonprofit',
    labelSr: 'NVO / neprofitne',
    multiplier: 0.72,
    description: 'Discount for associations, foundations, and humanitarian orgs.',
  },
};

export const FREELANCE_INDUSTRY_CATEGORIES: IndustryCategoryMeta[] = [
  { slug: 'admin_support', name: 'Admin Support', nameSr: 'Admin podrška', tier: 'budget' },
  { slug: 'ai_data', name: 'AI & Data', nameSr: 'AI & Data', tier: 'premium' },
  { slug: 'audio_music', name: 'Audio & Music', nameSr: 'Audio & muzika', tier: 'standard' },
  { slug: 'business_consulting', name: 'Business & Consulting', nameSr: 'Biznis konsalting', tier: 'premium' },
  { slug: 'community_moderation', name: 'Community & Moderation', nameSr: 'Community & moderacija', tier: 'budget' },
  { slug: 'creator_services', name: 'Creator Services', nameSr: 'Creator usluge', tier: 'standard' },
  { slug: 'customer_service', name: 'Customer Service', nameSr: 'Korisnička podrška', tier: 'budget' },
  { slug: 'design_creative', name: 'Design & Creative', nameSr: 'Dizajn & kreativa', tier: 'standard' },
  { slug: 'development_it', name: 'Development & IT', nameSr: 'Development & IT', tier: 'premium' },
  { slug: 'ecommerce', name: 'E-commerce', nameSr: 'E-commerce', tier: 'standard' },
  { slug: 'education_training', name: 'Education & Training', nameSr: 'Obrazovanje & trening', tier: 'standard' },
  { slug: 'engineering_architecture', name: 'Engineering & Architecture', nameSr: 'Inženjering & arhitektura', tier: 'premium' },
  { slug: 'engineering_science', name: 'Engineering & Science', nameSr: 'Inženjering & nauka', tier: 'premium' },
  { slug: 'finance_accounting', name: 'Finance & Accounting', nameSr: 'Finansije & računovodstvo', tier: 'premium' },
  { slug: 'hr_recruiting', name: 'HR & Recruiting', nameSr: 'HR & regrutacija', tier: 'standard' },
  { slug: 'legal_services', name: 'Legal Services', nameSr: 'Pravne usluge', tier: 'premium' },
  { slug: 'localization', name: 'Localization', nameSr: 'Lokalizacija', tier: 'standard' },
  { slug: 'marketing', name: 'Marketing', nameSr: 'Marketing', tier: 'standard' },
  { slug: 'photography', name: 'Photography', nameSr: 'Fotografija', tier: 'budget' },
  { slug: 'product_project_management', name: 'Product & Project Management', nameSr: 'Proizvod & projekti', tier: 'premium' },
  { slug: 'real_estate_services', name: 'Real Estate Services', nameSr: 'Nekretnine usluge', tier: 'premium' },
  { slug: 'sales', name: 'Sales', nameSr: 'Prodaja', tier: 'standard' },
  { slug: 'video_animation', name: 'Video & Animation', nameSr: 'Video & animacija', tier: 'standard' },
  { slug: 'web3', name: 'Web3', nameSr: 'Web3', tier: 'premium' },
  { slug: 'writing_translation', name: 'Writing & Translation', nameSr: 'Pisanje & prevod', tier: 'budget' },
];

export const LEGACY_SMB_INDUSTRY_CATEGORIES: IndustryCategoryMeta[] = [
  { slug: 'healthcare', name: 'Healthcare', nameSr: 'Zdravstvo', tier: 'regulated' },
  { slug: 'legal', name: 'Legal', nameSr: 'Pravo', tier: 'premium' },
  { slug: 'retail', name: 'Retail', nameSr: 'Maloprodaja', tier: 'budget' },
  { slug: 'hospitality', name: 'Hospitality', nameSr: 'Ugostiteljstvo', tier: 'budget' },
  { slug: 'construction', name: 'Construction', nameSr: 'Građevina', tier: 'standard' },
  { slug: 'education', name: 'Education', nameSr: 'Obrazovanje', tier: 'standard' },
  { slug: 'finance', name: 'Finance', nameSr: 'Finansije', tier: 'premium' },
  { slug: 'logistics', name: 'Logistics', nameSr: 'Logistika', tier: 'premium' },
  { slug: 'beauty', name: 'Beauty', nameSr: 'Lepota i wellness', tier: 'budget' },
  { slug: 'fitness', name: 'Fitness', nameSr: 'Fitnes', tier: 'budget' },
  { slug: 'agriculture', name: 'Agriculture', nameSr: 'Poljoprivreda', tier: 'standard' },
  { slug: 'automotive', name: 'Automotive', nameSr: 'Automobili', tier: 'standard' },
  { slug: 'real-estate', name: 'Real estate', nameSr: 'Nekretnine', tier: 'premium' },
  { slug: 'manufacturing', name: 'Manufacturing', nameSr: 'Proizvodnja', tier: 'premium' },
  { slug: 'technology', name: 'Technology', nameSr: 'Tehnologija', tier: 'premium' },
  { slug: 'media', name: 'Media', nameSr: 'Mediji', tier: 'standard' },
  { slug: 'nonprofit', name: 'Nonprofit', nameSr: 'Neprofitne org.', tier: 'nonprofit' },
  { slug: 'government', name: 'Government', nameSr: 'Javni sektor', tier: 'regulated' },
  { slug: 'energy', name: 'Energy', nameSr: 'Energija', tier: 'regulated' },
  { slug: 'travel', name: 'Travel', nameSr: 'Putovanja', tier: 'standard' },
  { slug: 'professional', name: 'Professional services', nameSr: 'Profesionalne usluge', tier: 'standard' },
  { slug: 'entertainment', name: 'Entertainment', nameSr: 'Zabava', tier: 'standard' },
  { slug: 'home_services', name: 'Home services', nameSr: 'Kućne usluge', tier: 'budget' },
  { slug: 'pets', name: 'Pets', nameSr: 'Pet industrija', tier: 'budget' },
  { slug: 'industrial', name: 'Industrial', nameSr: 'Industrija', tier: 'regulated' },
];

export const INDUSTRY_CATEGORIES: IndustryCategoryMeta[] = [
  ...FREELANCE_INDUSTRY_CATEGORIES,
  ...LEGACY_SMB_INDUSTRY_CATEGORIES,
];

const CATEGORY_BY_SLUG = new Map(INDUSTRY_CATEGORIES.map((c) => [c.slug, c]));

export function roundCategoryPrice(amount: number): number {
  return Math.max(9, Math.round(amount));
}

export function getIndustryCategory(slug: string | null | undefined): IndustryCategoryMeta | null {
  if (!slug?.trim()) return null;
  const s = slug.trim().toLowerCase();
  if (CATEGORY_BY_SLUG.has(s)) return CATEGORY_BY_SLUG.get(s)!;
  const underscored = s.replace(/-/g, '_');
  return CATEGORY_BY_SLUG.get(underscored) ?? null;
}

export function resolvePricingTier(industryCategory?: string | null): PricingTier {
  return getIndustryCategory(industryCategory)?.tier ?? 'standard';
}

/** The same deliverable may cost at most ±20% of its base price between industries. */
export const INDUSTRY_PRICE_MULTIPLIER_MIN = 0.8;
export const INDUSTRY_PRICE_MULTIPLIER_MAX = 1.2;

export function capIndustryPriceMultiplier(multiplier: number): number {
  return Math.min(INDUSTRY_PRICE_MULTIPLIER_MAX, Math.max(INDUSTRY_PRICE_MULTIPLIER_MIN, multiplier));
}

/** Industry factor on expert packages: tier × category market index, capped to 0.8–1.2. */
export function getIndustryPriceMultiplier(industryCategory?: string | null): number {
  const tier = resolvePricingTier(industryCategory);
  return capIndustryPriceMultiplier(PRICING_TIER_META[tier].multiplier * getCategoryMarketIndex(industryCategory));
}

/** Packages sold at one price in every industry (Care plan, Local Growth plans). */
export const FLAT_PRICE_BASE_IDS: ReadonlySet<string> = new Set(['support-priority', 'local-growth', 'local-growth-plus']);

function packageBaseId(deliverableId: string): string {
  const id = deliverableId.trim();
  const sep = id.indexOf('__');
  return sep > 0 ? id.slice(0, sep) : id;
}

/**
 * Packages sold at one price in every buyer country as well (Care plan): besides the industry factor,
 * they skip the country index, the launch anchor multiplier and the intro promo, like the SaaS plans.
 */
export const GLOBAL_PRICE_BASE_IDS: ReadonlySet<string> = new Set(['support-priority']);

/** True for a global-price base package or one of its industry SKUs (`support-priority__legal`). */
export function isGlobalPricePackage(deliverableId: string): boolean {
  return GLOBAL_PRICE_BASE_IDS.has(packageBaseId(deliverableId));
}

/** Owner floor for monthly support plans, in every buyer country and industry and under any promo. */
export const SUPPORT_PLAN_MIN_MONTHLY_EUR = 250;

/**
 * Monthly support plans that keep their industry range and country index but never go below
 * SUPPORT_PLAN_MIN_MONTHLY_EUR. The Care plan is flat and already above it; listing it guards the floor.
 */
export const PRICE_FLOOR_BASE_IDS: ReadonlySet<string> = new Set(['support-priority', 'ai-support-retainer']);

export function packagePriceFloorEur(deliverableId: string): number {
  return PRICE_FLOOR_BASE_IDS.has(packageBaseId(deliverableId)) ? SUPPORT_PLAN_MIN_MONTHLY_EUR : 0;
}

export function applyPackagePriceFloor(deliverableId: string, eur: number): number {
  return eur > 0 ? Math.max(eur, packagePriceFloorEur(deliverableId)) : eur;
}

export function getPackageIndustryMultiplier(baseDeliverableId: string, industryCategory?: string | null): number {
  if (FLAT_PRICE_BASE_IDS.has(baseDeliverableId)) return 1;
  return getIndustryPriceMultiplier(industryCategory);
}

/** SaaS plans cost the same in every industry; tier multipliers apply to expert packages only. */
export function getPlanListPrice(planSlug: PlanSlug, billingCycle: BillingCycle): number {
  return BASE_PLAN_PRICES[planSlug][billingCycle];
}

export function getCategoryPricingMatrix() {
  return INDUSTRY_CATEGORIES.map((cat) => ({
    ...cat,
    tierLabel: PRICING_TIER_META[cat.tier].label,
    plans: (['starter', 'pro', 'enterprise'] as PlanSlug[]).map((slug) => ({
      slug,
      monthly: getPlanListPrice(slug, 'monthly'),
      yearly: getPlanListPrice(slug, 'yearly'),
    })),
  }));
}

export const PRODUCT_CATALOG_MIN_PLAN: Record<string, PlanSlug> = {
  platform: 'starter',
  'sales-crm': 'pro',
  automation: 'pro',
  'ai-support': 'pro',
  enterprise: 'enterprise',
};

export function getModulePriceLabel(catalogCategoryId: string, includedIn?: PlanSlug[]): string {
  if (includedIn?.length === 3) {
    const min = getPlanListPrice('starter', 'monthly');
    return `in bundle from ${formatEur(min)}/mo`;
  }
  const minPlan = PRODUCT_CATALOG_MIN_PLAN[catalogCategoryId] ?? includedIn?.[0] ?? 'pro';
  const price = getPlanListPrice(minPlan, 'monthly');
  if (minPlan === 'enterprise' && catalogCategoryId === 'ai-support') {
    return `from ${formatEur(price)}/mo (Partner)`;
  }
  return `from ${formatEur(price)}/mo`;
}

export function formatEur(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export const PLAN_SLUG_TO_MARKETING: Record<PlanSlug, string> = {
  starter: 'Business',
  pro: 'Growth',
  enterprise: 'Partner',
};
