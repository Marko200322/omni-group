import {
  BASE_DELIVERABLE_CATALOG,
  BASE_DELIVERABLE_COUNT,
} from '../../modules/billing/lib/base-deliverable-catalog';
import { INDUSTRY_CATEGORIES } from '../../modules/billing/lib/category-pricing';
import {
  BUYER_VISIBLE_INDUSTRY_COUNT,
  INDUSTRY_CANONICAL_SLUG,
  listBuyerVisibleIndustryCategories,
} from '../../modules/billing/lib/industry-buyer-catalog';
import { CUSTOM_COMBO_BASE_ID } from '../../modules/billing/lib/custom-combo-checkout';
import {
  getDeliverable,
  listFullPackageCatalog,
  thousandPackageCatalogStats,
} from '../../modules/billing/lib/deliverable-catalog';
import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';
import { getMaintenanceTiersForPackage } from '../../modules/billing/lib/package-maintenance-tiers';

const EXPECTED_BASE = BASE_DELIVERABLE_CATALOG.length;
const EXPECTED_SKUS = EXPECTED_BASE * INDUSTRY_CATEGORIES.length;

describe('catalog cleanup (honest sellable catalog)', () => {
  it('exposes full fulfillment grid and deduped buyer industry count', () => {
    expect(BASE_DELIVERABLE_COUNT).toBe(EXPECTED_BASE);
    expect(thousandPackageCatalogStats().catalogCount).toBe(EXPECTED_SKUS);
    expect(listFullPackageCatalog()).toHaveLength(EXPECTED_SKUS);
    expect(BUYER_VISIBLE_INDUSTRY_COUNT).toBe(INDUSTRY_CATEGORIES.length - Object.keys(INDUSTRY_CANONICAL_SLUG).length);
    expect(listBuyerVisibleIndustryCategories()).toHaveLength(BUYER_VISIBLE_INDUSTRY_COUNT);
  });

  it('includes custom-combo and custom-scoped SKUs per industry', () => {
    expect(getDeliverable('custom-combo__marketing')).toBeTruthy();
    expect(getDeliverable('custom-scoped__healthcare')).toBeTruthy();
  });

  it('checkout anchor matches industry page price for a sample SKU', () => {
    const pkg = getDeliverable('landing__retail');
    expect(pkg?.anchorEur).toBeGreaterThan(0);
    expect(getPackageAnchorEur('landing__retail')).toBe(pkg!.anchorEur);
  });

  it('offers maintenance add-on tiers for one-time landing SKU', () => {
    const tiers = getMaintenanceTiersForPackage('landing__retail', 'one_time');
    expect(tiers?.length).toBe(3);
    expect(tiers?.[0]?.monthlyEur).toBeGreaterThan(0);
  });

  it('regulated legal copy avoids certification claims in public description', () => {
    const pkg = getDeliverable('audit__legal_services');
    expect(pkg?.description).toMatch(/not included|Not included/i);
    expect(pkg?.description).toMatch(/not legal, medical, or financial advice/i);
  });
});