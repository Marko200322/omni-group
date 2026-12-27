import { getIndustryCategory } from './category-pricing';
import { getDeliverable } from './deliverable-catalog';
import { buildIndustryPackageId, industrySlugFromDeliverableId } from './industry-package-id';
import { getPackageAnchorEur } from './package-delivery-spec';

/**
 * Package id whose anchor sets the price. A base package bought for a chosen industry costs the same as
 * that industry SKU (`landing` + healthcare → `landing__healthcare`); without a matching SKU the base price applies.
 */
export function resolvePricedPackageId(deliverableId: string, industryCategory?: string | null): string {
  const id = deliverableId.trim();
  if (industrySlugFromDeliverableId(id)) return id;
  const requested = industryCategory?.trim().toLowerCase();
  if (!requested) return id;
  const category = getIndustryCategory(requested);
  if (!category) return id;
  const sku = buildIndustryPackageId(id, category.slug);
  return getDeliverable(sku) && getPackageAnchorEur(sku) > 0 ? sku : id;
}
