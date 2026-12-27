import {
  applyPackagePriceFloor,
  capIndustryPriceMultiplier,
  packagePriceFloorEur,
  SUPPORT_PLAN_MIN_MONTHLY_EUR,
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
  CARE_PLAN_MIN_MONTHLY_EUR,
  CARE_PLAN_TIERS,
  carePlanScope,
  getMaintenanceTiersForPackage,
  listCarePlanTiers,
  resolveOptionalMaintenanceTier,
} from '../../modules/billing/lib/package-maintenance-tiers';
import { MAINTENANCE_CATALOG_NOTE_EN } from '../../modules/billing/lib/package-catalog-copy';
import { calculateDeliverableQuote } from '../../modules/billing/lib/dynamic-pricing.engine';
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
    expect([...prices]).toEqual([450]);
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
  it('offers Care Basic €250, Care Plus €450 and Care Pro €750 on any one-time package', () => {
    for (const id of ['landing', 'website-ecommerce__healthcare', 'custom-software']) {
      const tiers = getMaintenanceTiersForPackage(id, 'one_time');
      expect(tiers?.map((t) => [t.label, t.monthlyEur, t.slaHours, t.changeHoursPerMonth])).toEqual([
        ['Care Basic', 250, 48, 2],
        ['Care Plus', 450, 24, 5],
        ['Care Pro', 750, 8, 10],
      ]);
    }
  });

  it('keeps every tier at or above the €250 owner floor in every country', () => {
    expect(CARE_PLAN_MIN_MONTHLY_EUR).toBe(250);
    for (const country of ['DE', 'GB', 'US', 'ES', 'HR', 'PL', 'RS', 'BA', 'ME', 'MK', 'AL', 'XK', null]) {
      const tiers = getMaintenanceTiersForPackage('landing', 'one_time', country);
      expect(tiers?.map((t) => t.monthlyEur)).toEqual([250, 450, 750]);
      expect(resolveOptionalMaintenanceTier('landing__legal', 'one_time', 'essential', country)?.monthlyEur).toBe(250);
    }
  });

  it('lists what each tier covers on its own, with more hours and a faster target per step', () => {
    const [basic, plus, pro] = listCarePlanTiers();
    expect(basic.changeHoursPerMonth).toBeLessThan(plus.changeHoursPerMonth);
    expect(plus.changeHoursPerMonth).toBeLessThan(pro.changeHoursPerMonth);
    expect(basic.slaHours).toBeGreaterThan(plus.slaHours);
    expect(plus.slaHours).toBeGreaterThan(pro.slaHours);
    for (const t of [basic, plus, pro]) {
      const text = t.includes.join(' | ');
      expect(text).toMatch(new RegExp(`Up to ${t.changeHoursPerMonth} hours of changes`));
      expect(text).toMatch(/Uptime monitoring/);
      expect(text).toMatch(/Daily backups/);
      expect(text).not.toMatch(/Everything in|unlimited|guarantee|24\/7/i);
    }
    expect(plus.includes.join(' ')).toMatch(/Quarterly SEO \+ AI visibility check/);
    expect(pro.includes.join(' ')).toMatch(/Monthly SEO \+ AI visibility check/);
  });

  it('returns copies, so callers cannot change the catalog tiers', () => {
    const tiers = getMaintenanceTiersForPackage('landing', 'one_time')!;
    tiers[0].monthlyEur = 1;
    tiers[0].includes.push('x');
    expect(CARE_PLAN_TIERS.essential.monthlyEur).toBe(250);
    expect(CARE_PLAN_TIERS.essential.includes).not.toContain('x');
  });

  it('sells the standalone Care plan package as Care Plus at the same price', () => {
    expect(getPackageAnchorEur('support-priority')).toBe(CARE_PLAN_TIERS.professional.monthlyEur);
    expect(getDeliverable('support-priority')?.anchorEur).toBe(CARE_PLAN_TIERS.professional.monthlyEur);
    expect(carePlanScope()).toEqual({ tierId: 'professional', label: 'Care Plus', monthlyEur: 450, slaHours: 24, changeHoursPerMonth: 5 });
  });

  it('upsell copy and catalog description quote the current tiers', () => {
    for (const text of [MAINTENANCE_CATALOG_NOTE_EN, getDeliverable('support-priority')!.description]) {
      for (const t of listCarePlanTiers()) expect(text).toContain(`${t.label} €${t.monthlyEur}`);
      expect(text).not.toMatch(/€(?:29|59|99)\b/);
    }
  });

  it('ignores the global anchor multiplier and the industry quote factors', () => {
    const prev = process.env.ANCHOR_MULTIPLIER;
    process.env.ANCHOR_MULTIPLIER = '0.5';
    try {
      expect(getPackageAnchorEur('support-priority')).toBe(450);
      expect(getPackageAnchorEur('support-priority__nonprofit')).toBe(450);
      expect(getPackageAnchorEur('landing')).toBe(288);
    } finally {
      if (prev === undefined) delete process.env.ANCHOR_MULTIPLIER;
      else process.env.ANCHOR_MULTIPLIER = prev;
    }
    for (const industryCategory of ['nonprofit', 'healthcare', 'legal', null]) {
      const q = calculateDeliverableQuote({ deliverableId: 'support-priority', industryCategory, paymentProvider: 'manual' });
      expect(q.subtotalEur).toBe(450);
    }
  });

  it('does not sell Care on top of monthly subscriptions', () => {
    expect(getMaintenanceTiersForPackage('support-priority', 'monthly')).toBeNull();
  });
});

describe('Local Growth keeps its own pricing', () => {
  it('is one price per industry but still follows the country index and has no support floor', () => {
    expect(getPackageAnchorEur('local-growth')).toBe(149);
    expect(getPackageAnchorEur('local-growth-plus')).toBe(299);
    expect(getPackageAnchorEur('local-growth__nonprofit')).toBe(149);
    expect(packagePriceFloorEur('local-growth')).toBe(0);
    expect(applyPackagePriceFloor('local-growth', applyCountryPriceIndex(149, 'RS'))).toBe(67);
  });
});

describe('AI support retainer €250 floor', () => {
  const skus = () => listFullPackageCatalog().filter((d) => (d.baseDeliverableId ?? d.id) === 'ai-support-retainer');

  it('keeps the €349 list price and its industry range, all above €250', () => {
    expect(getPackageAnchorEur('ai-support-retainer')).toBe(349);
    expect(getDeliverable('ai-support-retainer')?.anchorEur).toBe(349);
    const prices = skus().map((d) => getPackageAnchorEur(d.id));
    expect(prices.length).toBeGreaterThan(40);
    expect(Math.min(...prices)).toBeGreaterThanOrEqual(SUPPORT_PLAN_MIN_MONTHLY_EUR);
    expect(new Set(prices).size).toBeGreaterThan(1);
  });

  it('never goes below €250 after the country index in any country or industry', () => {
    expect(packagePriceFloorEur('ai-support-retainer__nonprofit')).toBe(250);
    expect(packagePriceFloorEur('landing__nonprofit')).toBe(0);
    for (const country of ['DE', 'ES', 'HR', 'PL', 'RS', 'BA', 'ME', 'MK', 'AL', 'XK', null]) {
      for (const d of skus()) {
        const local = applyPackagePriceFloor(d.id, applyCountryPriceIndex(getPackageAnchorEur(d.id), country));
        expect(local).toBeGreaterThanOrEqual(250);
      }
    }
    expect(applyPackagePriceFloor('ai-support-retainer', applyCountryPriceIndex(349, 'RS'))).toBe(250);
    expect(applyPackagePriceFloor('ai-support-retainer', applyCountryPriceIndex(349, 'DE'))).toBe(349);
    expect(applyPackagePriceFloor('landing', applyCountryPriceIndex(575, 'RS'))).toBe(259);
  });

  it('holds the floor under a low ANCHOR_MULTIPLIER and in the dynamic quote engine', () => {
    const prev = process.env.ANCHOR_MULTIPLIER;
    process.env.ANCHOR_MULTIPLIER = '0.5';
    try {
      for (const d of skus()) expect(getPackageAnchorEur(d.id)).toBeGreaterThanOrEqual(250);
      expect(getPackageAnchorEur('ai-support-retainer')).toBe(250);
    } finally {
      if (prev === undefined) delete process.env.ANCHOR_MULTIPLIER;
      else process.env.ANCHOR_MULTIPLIER = prev;
    }
    for (const industryCategory of ['nonprofit', 'healthcare', 'legal', 'retail', null]) {
      const q = calculateDeliverableQuote({ deliverableId: 'ai-support-retainer', industryCategory, paymentProvider: 'manual' });
      expect(q.subtotalEur).toBeGreaterThanOrEqual(250);
    }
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
