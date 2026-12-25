/**
 * Catalog figures mirrored from repo truth (industry-catalog API / matrix evidence).
 * Source: INDUSTRY_CATEGORIES (50), 23 base packages, 1150 sellable SKUs (50×23 matrix).
 * This beta app does not import from omnigroup-web or atina-platform.
 */
export const CATALOG_STATS = {
  industryCategories: 50,
  basePackages: 23,
  sellableSkus: 1150,
} as const;