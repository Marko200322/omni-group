/**
 * Buyer-built package combos: sum of real industry SKU anchors at checkout.
 * Active only when `custom-combo` exists in the deliverable catalog (see PR #60).
 */
import { listBaseDeliverables } from './base-deliverable-catalog';
import { getIndustryCategory } from './category-pricing';
import { buildIndustryPackageId, parseIndustryPackageId, resolveBaseDeliverableId } from './industry-package-id';
import { getPackageAnchorEur } from './package-delivery-spec';

export const CUSTOM_COMBO_BASE_ID = 'custom-combo';

export const COMBO_MIN_PARTS = 2;
export const COMBO_MAX_PARTS = 5;

const FORBIDDEN_COMBO_BASES = new Set([
  CUSTOM_COMBO_BASE_ID,
  'custom-scoped',
  'vertical-package',
  'support-priority',
  'support-dedicated',
  'lead-gen-retainer',
  'ai-support-retainer',
  'email-marketing',
  'reputation-management',
]);

const COMBINABLE_ONE_TIME = new Set(
  listBaseDeliverables().filter((d) => d.billing === 'one_time').map((d) => d.id),
);

/** True when a base package can be one of the parts of a custom combo. */
export function isComboPartBaseId(baseId: string): boolean {
  return !FORBIDDEN_COMBO_BASES.has(baseId) && COMBINABLE_ONE_TIME.has(baseId);
}

export function isCustomComboDeliverable(deliverableId: string): boolean {
  return resolveBaseDeliverableId(deliverableId.trim()) === CUSTOM_COMBO_BASE_ID;
}

export function resolveComboIndustrySlug(deliverableId: string, industryCategory?: string | null): string {
  const locked = parseIndustryPackageId(deliverableId)?.industrySlug;
  if (locked) return locked;
  const fromBody = industryCategory?.trim();
  if (!fromBody) {
    throw new Error('custom-combo requires an industry (use custom-combo__{industry} or industryCategory)');
  }
  const cat = getIndustryCategory(fromBody);
  if (!cat) throw new Error(`Unknown industry category: ${fromBody}`);
  return cat.slug;
}

export function normalizeComboPartBaseIds(raw: string[] | undefined | null): string[] {
  if (!raw?.length) return [];
  const out: string[] = [];
  for (const part of raw) {
    const id = part.trim();
    if (!id) continue;
    if (parseIndustryPackageId(id)) {
      const base = resolveBaseDeliverableId(id);
      if (!out.includes(base)) out.push(base);
      continue;
    }
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export function validateComboParts(partBaseIds: string[]): void {
  if (partBaseIds.length < COMBO_MIN_PARTS || partBaseIds.length > COMBO_MAX_PARTS) {
    throw new Error(`Combo must include ${COMBO_MIN_PARTS}–${COMBO_MAX_PARTS} one-time packages`);
  }
  for (const baseId of partBaseIds) {
    if (FORBIDDEN_COMBO_BASES.has(baseId)) {
      throw new Error(`Package "${baseId}" cannot be added to a custom combo`);
    }
    if (!COMBINABLE_ONE_TIME.has(baseId)) {
      throw new Error(`Package "${baseId}" is not combinable (one-time catalog SKU required)`);
    }
  }
}

export type CustomComboPricing = {
  industrySlug: string;
  partBaseIds: string[];
  componentPackageIds: string[];
  listPriceEur: number;
  lineItems: Array<{ deliverableId: string; listPriceEur: number }>;
};

export function resolveCustomComboPricing(input: {
  deliverableId: string;
  industryCategory?: string | null;
  comboParts?: string[] | null;
}): CustomComboPricing {
  if (!isCustomComboDeliverable(input.deliverableId)) {
    throw new Error('Not a custom-combo deliverable');
  }
  const industrySlug = resolveComboIndustrySlug(input.deliverableId, input.industryCategory);
  const partBaseIds = normalizeComboPartBaseIds(input.comboParts);
  validateComboParts(partBaseIds);

  const lineItems: CustomComboPricing['lineItems'] = [];
  for (const baseId of partBaseIds) {
    const componentPackageIds = buildIndustryPackageId(baseId, industrySlug);
    const price = getPackageAnchorEur(componentPackageIds);
    if (price <= 0) {
      throw new Error(`No list price for combo component ${componentPackageIds}`);
    }
    lineItems.push({ deliverableId: componentPackageIds, listPriceEur: price });
  }

  const listPriceEur = lineItems.reduce((sum, row) => sum + row.listPriceEur, 0);
  if (listPriceEur <= 0) throw new Error('Combo total must be greater than zero');

  return {
    industrySlug,
    partBaseIds,
    componentPackageIds: lineItems.map((l) => l.deliverableId),
    listPriceEur,
    lineItems,
  };
}

export function sumComboComponentAnchors(componentPackageIds: string[]): number {
  let total = 0;
  for (const id of componentPackageIds) {
    const price = getPackageAnchorEur(id);
    if (price <= 0) throw new Error(`Invalid combo component price: ${id}`);
    total += price;
  }
  return total;
}