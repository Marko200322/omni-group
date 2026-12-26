import { getDeliverable } from '../../modules/billing/lib/deliverable-catalog';
import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';
import { getCheckoutPlanPrice, SAAS_PRICE_BOOK } from '../../modules/billing/lib/saas-price-book';

describe('category checkout price', () => {
  it('charges exactly the SaaS card price for every plan, cycle and currency', () => {
    for (const slug of ['starter', 'pro', 'enterprise'] as const) {
      for (const cycle of ['monthly', 'yearly'] as const) {
        for (const currency of ['EUR', 'USD'] as const) {
          expect(getCheckoutPlanPrice(slug, cycle, currency)).toBe(SAAS_PRICE_BOOK[slug][cycle][currency]);
        }
      }
    }
    expect(getCheckoutPlanPrice('starter', 'monthly', 'EUR')).toBe(79);
    expect(getCheckoutPlanPrice('pro', 'yearly', 'USD')).toBe(2790);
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
