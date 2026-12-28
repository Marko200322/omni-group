import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';
import {
  CUSTOM_COMBO_BASE_ID,
  resolveCustomComboPricing,
  validateComboParts,
} from '../../modules/billing/lib/custom-combo-checkout';
import { buildIndustryPackageId } from '../../modules/billing/lib/industry-package-id';

describe('custom-combo-checkout', () => {
  it('charges sum of industry SKU anchors, not a flat combo price', () => {
    const combo = resolveCustomComboPricing({
      deliverableId: buildIndustryPackageId(CUSTOM_COMBO_BASE_ID, 'retail'),
      comboParts: ['landing', 'audit'],
    });
    const landing = getPackageAnchorEur('landing__retail');
    const audit = getPackageAnchorEur('audit__retail');
    expect(combo.listPriceEur).toBe(landing + audit);
    expect(combo.componentPackageIds).toEqual(['landing__retail', 'audit__retail']);
  });

  it('rejects monthly retainers in combo', () => {
    expect(() => validateComboParts(['landing', 'support-priority'])).toThrow(/not combinable|cannot/i);
  });
});