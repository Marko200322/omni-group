import CATEGORY_PAINS_JSON from './industry-pains.json';

/**
 * Buyer-outcome problems per industry. Mirrors INDUSTRY_BUYER_PAINS / GENERIC_BUYER_PAINS in
 * atina-platform/atina/src/modules/billing/lib/industry-buyer-pains.ts (Atina tests enforce it).
 */
export const GENERIC_PAINS = [
  'New customers cannot find the business when they search online',
  'The website does not explain services and prices or make it easy to get in touch',
  'Enquiries that do not buy straight away are never followed up',
  'Too few recent reviews to win trust against competitors',
  'Customers ask the same questions by phone and email every day',
  'New business depends on referrals, with no steady pipeline',
] as const;

export const CATEGORY_PAINS: Record<string, string[]> = CATEGORY_PAINS_JSON;

export function normalizeIndustryPainKey(category: string): string {
  return category.trim().toLowerCase().replace(/-/g, '_');
}

export function painsForCategory(category: string): { pains: string[]; sourced: 'category' | 'generic' } {
  const raw = category.trim().toLowerCase();
  const normalized = normalizeIndustryPainKey(raw);
  if (CATEGORY_PAINS[raw]?.length) return { pains: CATEGORY_PAINS[raw], sourced: 'category' };
  if (CATEGORY_PAINS[normalized]?.length) return { pains: CATEGORY_PAINS[normalized], sourced: 'category' };
  return { pains: [...GENERIC_PAINS], sourced: 'generic' };
}
