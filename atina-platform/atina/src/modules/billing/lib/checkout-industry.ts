import { resolveVerticalSlug } from '../../../shared/industry/industry-catalog';
import { getIndustryCategory } from './category-pricing';
import { industrySlugFromDeliverableId } from './industry-package-id';

export type CheckoutIndustryResult =
  | { ok: true; industryCategory: string; locked: boolean }
  | { ok: false; code: 'industry_required' | 'industry_unknown'; message: string };

/**
 * Every package's delivered content is written for one industry, so an order needs one: either the
 * SKU locks it (`landing__healthcare`) or the buyer picks it. No silent "Professional services".
 */
export function resolveCheckoutIndustry(input: {
  deliverableIds: Array<string | null | undefined>;
  requested?: string | null;
}): CheckoutIndustryResult {
  for (const id of input.deliverableIds) {
    const locked = id ? industrySlugFromDeliverableId(id) : null;
    if (locked) return { ok: true, industryCategory: locked, locked: true };
  }
  const requested = input.requested?.trim().toLowerCase() ?? '';
  if (!requested) {
    return {
      ok: false,
      code: 'industry_required',
      message: 'Choose your industry before checkout — the delivered content is written for it.',
    };
  }
  const category = getIndustryCategory(requested);
  if (category) return { ok: true, industryCategory: category.slug, locked: false };
  if (resolveVerticalSlug(requested)) return { ok: true, industryCategory: requested, locked: false };
  return {
    ok: false,
    code: 'industry_unknown',
    message: `Unknown industry "${requested}". Choose one from the list.`,
  };
}
