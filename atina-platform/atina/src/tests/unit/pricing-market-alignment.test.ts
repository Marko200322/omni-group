import {
  capIndustryPriceMultiplier,
  getIndustryPriceMultiplier,
  getPlanListPrice,
  INDUSTRY_CATEGORIES,
} from '../../modules/billing/lib/category-pricing';
import {
  applyCountryPriceIndex,
  COUNTRY_PRICE_GROUPS,
  getCountryPriceGroup,
  getCountryPriceIndex,
} from '../../modules/billing/lib/country-pricing';
import { getDeliverable, listBaseDeliverables, listFullPackageCatalog } from '../../modules/billing/lib/deliverable-catalog';
import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';
import {
  getMaintenanceTiersForPackage,
  resolveOptionalMaintenanceTier,
} from '../../modules/billing/lib/package-maintenance-tiers';
import { getCheckoutPlanPrice } from '../../modules/billing/lib/saas-price-book';
import { getAcceptanceContract } from '../../modules/billing/lib/deliverable-acceptance-contract';
import { selectPitchPackages } from '../../modules/client-hunter/lib/package-pitch';

describe('industry price multiplier cap', () => {
  it('clamps any tier × market stack to 0.8–1.2', () => {
    expect(capIndustryPriceMultiplier(0.52)).toBe(0.8);
    expect(capIndustryPriceMultiplier(1.65)).toBe(1.2);
    expect(capIndustryPriceMultiplier(1.03)).toBe(1.03);
    for (const cat of INDUSTRY_CATEGORIES) {
      const m = getIndustryPriceMultiplier(cat.slug);
      expect(m).toBeGreaterThanOrEqual(0.8);
      expect(m).toBeLessThanOrEqual(1.2);
    }
  });

  it('keeps every industry SKU within ±20% of its base price', () => {
    const offenders: string[] = [];
    for (const d of listFullPackageCatalog()) {
      const baseId = d.baseDeliverableId ?? d.id;
      const base = getPackageAnchorEur(baseId);
      if (base <= 0) continue;
      const price = getPackageAnchorEur(d.id);
      if (price < Math.floor(base * 0.8) || price > Math.ceil(base * 1.2)) offenders.push(`${d.id}=${price} (base ${base})`);
    }
    expect(offenders).toEqual([]);
  });

  it('sells the Care plan at one price in every industry', () => {
    const prices = new Set(
      listFullPackageCatalog()
        .filter((d) => d.baseDeliverableId === 'support-priority')
        .map((d) => getPackageAnchorEur(d.id)),
    );
    expect([...prices]).toEqual([59]);
  });
});

describe('country price index', () => {
  it('uses list price for DE/UK/US and unknown countries', () => {
    for (const c of ['DE', 'GB', 'US', 'AT', 'CH', 'FR', 'NL', 'SE', 'CA', 'AU', 'JP', null, undefined, '', 'ZZ']) {
      expect(getCountryPriceIndex(c)).toBe(1);
    }
    expect(applyCountryPriceIndex(1240, 'DE')).toBe(1240);
  });

  it('prices Serbia and the Western Balkans at 0.45 and southern/eastern EU at 0.7', () => {
    expect(getCountryPriceIndex('RS')).toBe(0.45);
    expect(getCountryPriceIndex(' rs ')).toBe(0.45);
    for (const c of ['BA', 'ME', 'MK', 'AL', 'XK']) expect(getCountryPriceIndex(c)).toBe(0.45);
    for (const c of ['ES', 'PT', 'IT', 'GR', 'HR', 'SI', 'PL', 'CZ', 'HU', 'RO', 'BG']) expect(getCountryPriceIndex(c)).toBe(0.7);
    expect(getCountryPriceGroup('RS')?.label).toBe('Serbia & Western Balkans');
    expect(applyCountryPriceIndex(575, 'RS')).toBe(259);
    expect(applyCountryPriceIndex(575, 'ES')).toBe(403);
  });

  it('never assigns a country to two groups and never drops below €9', () => {
    const all = COUNTRY_PRICE_GROUPS.flatMap((g) => g.countries);
    expect(new Set(all).size).toBe(all.length);
    expect(applyCountryPriceIndex(10, 'RS')).toBe(9);
    expect(applyCountryPriceIndex(0, 'RS')).toBe(0);
  });
});

describe('repriced catalog (Feb 2027 launch)', () => {
  it('website packages sit at market level', () => {
    expect(getPackageAnchorEur('landing')).toBe(575);
    expect(getPackageAnchorEur('website-business')).toBe(1240);
    expect(getPackageAnchorEur('website-ecommerce')).toBe(1490);
    expect(getPackageAnchorEur('bundle-portal-presence')).toBeLessThan(getPackageAnchorEur('setup-quick') + getPackageAnchorEur('landing'));
    expect(getPackageAnchorEur('bundle-sales-launch')).toBeLessThan(
      getPackageAnchorEur('landing') + getPackageAnchorEur('sales-enablement'),
    );
  });

  it('SEO + AI visibility audit costs €590–890 across industries', () => {
    expect(getDeliverable('seo-audit')?.name).toBe('SEO + AI visibility audit');
    const prices = listFullPackageCatalog()
      .filter((d) => d.baseDeliverableId === 'seo-audit')
      .map((d) => getPackageAnchorEur(d.id));
    expect(Math.min(...prices)).toBeGreaterThanOrEqual(590);
    expect(Math.max(...prices)).toBeLessThanOrEqual(890);
  });

  it('email, reputation and outbound are one-time setups with no monthly fee', () => {
    for (const id of ['email-marketing', 'reputation-management', 'lead-gen-retainer']) {
      expect(getDeliverable(id)?.billing).toBe('one_time');
      expect(getAcceptanceContract(id)?.billing).toBe('one_time');
    }
  });

  it('no monthly package is priced like the old €299–1,575 maintenance band except dedicated/vertical retainers', () => {
    const monthly = listBaseDeliverables().filter((d) => d.billing === 'monthly').map((d) => d.id).sort();
    expect(monthly).toEqual([
      'ai-support-retainer',
      'content-pack',
      'local-growth',
      'local-growth-plus',
      'support-dedicated',
      'support-priority',
      'vertical-package',
      'website-subscription',
    ]);
    expect(getDeliverable('support-priority')?.name).toBe('Care plan');
  });

  it('Local Growth plans are €149 / €299 a month in every industry, country-indexed at checkout', () => {
    for (const [id, eur] of [['local-growth', 149], ['local-growth-plus', 299]] as const) {
      expect(getAcceptanceContract(id)?.billing).toBe('monthly');
      const prices = new Set(
        listFullPackageCatalog()
          .filter((d) => d.baseDeliverableId === id)
          .map((d) => getPackageAnchorEur(d.id)),
      );
      expect([...prices]).toEqual([eur]);
      expect(applyCountryPriceIndex(eur, 'RS')).toBeLessThan(eur);
    }
  });

  it('SaaS Launch and Growth are repriced; Scale is unchanged; card and checkout match', () => {
    expect(getCheckoutPlanPrice('starter', 'monthly', 'EUR')).toBe(39);
    expect(getCheckoutPlanPrice('starter', 'monthly', 'USD')).toBe(45);
    expect(getCheckoutPlanPrice('pro', 'monthly', 'EUR')).toBe(149);
    expect(getCheckoutPlanPrice('pro', 'monthly', 'USD')).toBe(169);
    expect(getCheckoutPlanPrice('enterprise', 'monthly', 'EUR')).toBe(429);
    expect(getCheckoutPlanPrice('enterprise', 'monthly', 'USD')).toBe(469);
    expect(getPlanListPrice('starter', 'yearly')).toBe(390);
    expect(getPlanListPrice('pro', 'yearly')).toBe(1490);
  });
});

describe('Care plan add-on tiers', () => {
  it('offers Care Basic €29, Care Plus €59 and Care Pro €99 on any one-time package', () => {
    for (const id of ['landing', 'website-ecommerce__healthcare', 'custom-software']) {
      const tiers = getMaintenanceTiersForPackage(id, 'one_time');
      expect(tiers?.map((t) => [t.label, t.monthlyEur])).toEqual([
        ['Care Basic', 29],
        ['Care Plus', 59],
        ['Care Pro', 99],
      ]);
    }
  });

  it('applies the buyer country index to Care tiers', () => {
    expect(getMaintenanceTiersForPackage('landing', 'one_time', 'RS')?.map((t) => t.monthlyEur)).toEqual([13, 27, 45]);
    expect(resolveOptionalMaintenanceTier('landing', 'one_time', 'premium', 'ES')?.monthlyEur).toBe(69);
    expect(resolveOptionalMaintenanceTier('landing', 'one_time', 'premium', 'DE')?.monthlyEur).toBe(99);
  });

  it('does not sell Care on top of monthly subscriptions', () => {
    expect(getMaintenanceTiersForPackage('support-priority', 'monthly')).toBeNull();
  });
});

describe('reviews & reputation naming', () => {
  it('never promises automated review sending in customer-facing names', () => {
    const d = getDeliverable('reputation-management');
    expect(d?.name).toBe('Reviews & reputation setup');
    expect(getAcceptanceContract('reputation-management')?.name).toBe('Reviews & reputation setup');
    for (const item of listFullPackageCatalog().filter((p) => p.id.startsWith('reputation-management'))) {
      expect(item.name).toMatch(/Reviews & reputation setup$/);
      expect(item.name).not.toMatch(/review automation/i);
    }
  });

  it('German outreach pitch uses the renamed setups', () => {
    const names = selectPitchPackages({ roleTitle: 'Online Marketing' }, 'de').map((p) => p.name);
    expect(names).toContain('SEO- & KI-Sichtbarkeits-Audit');
    expect(names.join(' ')).not.toMatch(/monatlich|Marketing\b/);
  });
});
