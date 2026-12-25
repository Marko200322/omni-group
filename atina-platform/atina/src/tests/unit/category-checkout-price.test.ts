import { getDeliverable } from '../../modules/billing/lib/deliverable-catalog';
import { getPlanPriceForCategory } from '../../modules/billing/lib/category-pricing';
import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';
import { getCheckoutPlanPrice } from '../../modules/billing/lib/saas-price-book';

describe('category checkout price', () => {
  it('charges the industry-page EUR plan price', () => {
    expect(getCheckoutPlanPrice('starter', 'monthly', 'EUR', null)).toBe(
      getPlanPriceForCategory('starter', 'monthly', null),
    );
    expect(getCheckoutPlanPrice('pro', 'monthly', 'EUR', 'healthcare')).toBe(397);
    expect(getCheckoutPlanPrice('pro', 'monthly', 'EUR', 'retail')).toBe(188);
    expect(getCheckoutPlanPrice('starter', 'monthly', 'EUR', 'nonprofit')).toBe(41);
  });

  it('converts the category EUR price with the SaaS USD ratio', () => {
    expect(getCheckoutPlanPrice('pro', 'monthly', 'USD', null)).toBe(268);
    expect(getCheckoutPlanPrice('pro', 'monthly', 'USD', 'healthcare')).toBe(
      Math.round((397 * 279) / 249),
    );
  });

  it('charges industry bundles and retainers at the catalog page price', () => {
    for (const id of [
      'landing__healthcare',
      'lead-gen-retainer__retail',
      'bundle-ops-clarity__professional',
      'support-priority__healthcare',
      'ai-support-retainer__customer_service',
    ]) {
      expect(getPackageAnchorEur(id)).toBe(getDeliverable(id)?.anchorEur);
    }
  });
});
