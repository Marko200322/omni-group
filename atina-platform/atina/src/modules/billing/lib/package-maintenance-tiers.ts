/**
 * Care plan: 3 optional monthly tiers for one-time packages (same price for every package and industry);
 * monthly subscriptions already include care.
 */
import { applyCountryPriceIndex } from './country-pricing';
import type { DeliverableBilling } from './deliverable-catalog';
import { getPackageDeliverySpec } from './package-delivery-spec';

export type MaintenanceTierId = 'essential' | 'professional' | 'premium';

export type MaintenanceTier = {
  id: MaintenanceTierId;
  label: string;
  monthlyEur: number;
  includes: string[];
  slaHours: number;
};

export const CARE_PLAN_TIERS: Readonly<Record<MaintenanceTierId, MaintenanceTier>> = {
  essential: {
    id: 'essential',
    label: 'Care Basic',
    monthlyEur: 29,
    slaHours: 72,
    includes: [
      'Uptime monitoring of the delivered site or portal',
      'Security and platform updates',
      'Critical bug fixes',
      'Email support',
    ],
  },
  professional: {
    id: 'professional',
    label: 'Care Plus',
    monthlyEur: 59,
    slaHours: 24,
    includes: [
      'Everything in Care Basic',
      'Small content edits (text, images, prices) up to 1 hour per month',
      'Ticket queue with AI triage',
      'Monthly health-check report',
    ],
  },
  premium: {
    id: 'premium',
    label: 'Care Pro',
    monthlyEur: 99,
    slaHours: 24,
    includes: [
      'Everything in Care Plus',
      'Small content edits up to 3 hours per month',
      'Integration health checks',
      'Quarterly review call',
    ],
  },
};

/** Monthly retainers include maintenance — no separate tier purchase. */
export function isMaintenanceIncludedInSubscription(billing: DeliverableBilling): boolean {
  return billing === 'monthly' || billing === 'yearly';
}

/** Optional Care add-on tiers for one-time packages only (3 levels), priced for the buyer's country. */
export function getMaintenanceTiersForPackage(
  deliverableId: string,
  billing: DeliverableBilling,
  buyerCountry?: string | null,
): MaintenanceTier[] | null {
  if (isMaintenanceIncludedInSubscription(billing)) return null;
  if (!getPackageDeliverySpec(deliverableId)) return null;
  return (Object.keys(CARE_PLAN_TIERS) as MaintenanceTierId[]).map((id) => ({
    ...CARE_PLAN_TIERS[id],
    monthlyEur: applyCountryPriceIndex(CARE_PLAN_TIERS[id].monthlyEur, buyerCountry),
    includes: [...CARE_PLAN_TIERS[id].includes],
  }));
}

export function getMaintenanceTierById(
  deliverableId: string,
  tierId: MaintenanceTierId,
  buyerCountry?: string | null,
): MaintenanceTier | null {
  return getMaintenanceTiersForPackage(deliverableId, 'one_time', buyerCountry)?.find((t) => t.id === tierId) ?? null;
}

const VALID_TIER_IDS = new Set<string>(['essential', 'professional', 'premium']);

/** Resolve optional Care add-on for one-time packages (throws on invalid input). */
export function resolveOptionalMaintenanceTier(
  deliverableId: string,
  billing: DeliverableBilling,
  tierId?: string | null,
  buyerCountry?: string | null,
): MaintenanceTier | null {
  const normalized = tierId?.trim();
  if (!normalized) return null;
  if (isMaintenanceIncludedInSubscription(billing)) {
    throw new Error('Maintenance tiers apply only to one-time packages');
  }
  if (!VALID_TIER_IDS.has(normalized)) {
    throw new Error('Unknown maintenance tier');
  }
  const tier = getMaintenanceTierById(deliverableId, normalized as MaintenanceTierId, buyerCountry);
  if (!tier) throw new Error('Maintenance tier not available for this package');
  return tier;
}
