import {
  getCategoryPricingMatrix,
  getPlanListPrice,
  resolvePricingTier,
} from '../../../../modules/billing/lib/category-pricing';

describe('category-pricing', () => {
  it('uses the card price for each plan', () => {
    expect(getPlanListPrice('starter', 'monthly')).toBe(79);
    expect(getPlanListPrice('pro', 'monthly')).toBe(249);
    expect(getPlanListPrice('enterprise', 'monthly')).toBe(429);
    expect(getPlanListPrice('pro', 'yearly')).toBe(2490);
  });

  it('still resolves industry tiers for expert packages', () => {
    expect(resolvePricingTier('retail')).toBe('budget');
    expect(resolvePricingTier('healthcare')).toBe('regulated');
    expect(resolvePricingTier(null)).toBe('standard');
  });

  it('shows the same plan prices in every industry', () => {
    for (const cat of getCategoryPricingMatrix()) {
      expect(cat.plans.map((p) => [p.slug, p.monthly, p.yearly])).toEqual([
        ['starter', 79, 790],
        ['pro', 249, 2490],
        ['enterprise', 429, 4290],
      ]);
    }
  });
});
