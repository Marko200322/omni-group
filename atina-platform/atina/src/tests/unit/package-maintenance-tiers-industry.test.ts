import { getDeliverable } from '../../modules/billing/lib/deliverable-catalog';
import {
  getMaintenanceTiersForPackage,
  resolveOptionalMaintenanceTier,
} from '../../modules/billing/lib/package-maintenance-tiers';

const monthly = (id: string) =>
  getMaintenanceTiersForPackage(id, getDeliverable(id)?.billing ?? 'one_time')?.map((t) => t.monthlyEur);

describe('maintenance tiers for industry SKUs', () => {
  it.each([
    ['website-ecommerce__retail', 'website-ecommerce', [750, 1500, 2625]],
    ['setup-custom__healthcare', 'setup-custom', [750, 1500, 2625]],
    ['landing__automotive', 'landing', [450, 900, 1575]],
    ['seo-audit__retail', 'seo-audit', [299, 598, 1047]],
  ])('%s is priced like its base %s', (sku, base, expected) => {
    expect(getDeliverable(sku)?.id).toBe(sku);
    expect(monthly(sku)).toEqual(expected);
    expect(monthly(sku)).toEqual(monthly(base));
  });

  it('checkout resolves the base-priced tier for an industry SKU', () => {
    expect(resolveOptionalMaintenanceTier('website-ecommerce__retail', 'one_time', 'premium')?.monthlyEur).toBe(2625);
  });
});
