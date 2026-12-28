/**
 * Care plan: 3 optional monthly tiers for one-time packages; monthly subscriptions already include care.
 * Flat price: the same in every package, industry and buyer country (no country index, industry factor,
 * launch anchor multiplier or intro promo), and never below CARE_PLAN_MIN_MONTHLY_EUR.
 */
import type { DeliverableBilling } from './deliverable-catalog';
import { getPackageDeliverySpec } from './package-delivery-spec';

export type MaintenanceTierId = 'essential' | 'professional' | 'premium';

export type MaintenanceTier = {
  id: MaintenanceTierId;
  label: string;
  monthlyEur: number;
  includes: string[];
  /** First-response target in business hours. */
  slaHours: number;
  /** Hours of changes included each month; unused hours do not carry over. */
  changeHoursPerMonth: number;
};

/** Owner floor for any maintenance plan sold with one-time packages, in every country. */
export const CARE_PLAN_MIN_MONTHLY_EUR = 250;

const UPTIME = 'Uptime monitoring of the delivered site or portal (checked every 5 minutes)';
const BACKUPS = 'Daily backups of site content, portal data and delivered files, kept 14 days, restored on request';
const UPDATES = 'Security and platform updates';
const BUG_FIXES = 'Fixes for bugs in what we delivered';
const SEO_CHECK_SCOPE = 'titles, descriptions, broken pages, structured data, AI crawler access, llms.txt';

/** Each tier lists everything it covers, so a tier reads on its own at checkout and in the SLA pack. */
export const CARE_PLAN_TIERS: Readonly<Record<MaintenanceTierId, MaintenanceTier>> = {
  essential: {
    id: 'essential',
    label: 'Care Basic',
    monthlyEur: 250,
    slaHours: 48,
    changeHoursPerMonth: 2,
    includes: [
      'Up to 2 hours of changes per month (text, images, prices, small layout edits)',
      'Support tickets in your portal with AI first replies from your FAQ; 48-hour response target',
      UPTIME,
      BACKUPS,
      UPDATES,
      BUG_FIXES,
      'Monthly health-check report',
    ],
  },
  professional: {
    id: 'professional',
    label: 'Care Plus',
    monthlyEur: 450,
    slaHours: 24,
    changeHoursPerMonth: 5,
    includes: [
      'Up to 5 hours of changes per month (text, images, prices, small layout edits)',
      'Priority support queue with AI first replies; 24-hour response target',
      UPTIME,
      BACKUPS,
      UPDATES,
      BUG_FIXES,
      `Quarterly SEO + AI visibility check of the delivered site (${SEO_CHECK_SCOPE}) with a list of fixes`,
      'Monthly health-check report: tickets, changes made and recommended fixes',
      'Quarterly 30-minute review call',
    ],
  },
  premium: {
    id: 'premium',
    label: 'Care Pro',
    monthlyEur: 750,
    slaHours: 8,
    changeHoursPerMonth: 10,
    includes: [
      'Up to 10 hours of changes per month (text, images, prices, layout and content updates)',
      'Fastest support queue with AI first replies; 8-business-hour response target',
      UPTIME,
      BACKUPS,
      UPDATES,
      BUG_FIXES,
      `Monthly SEO + AI visibility check of the delivered site (${SEO_CHECK_SCOPE}) with a list of fixes`,
      'Monthly integration health check: contact forms, email notifications and connected tools tested',
      'Monthly health-check report: tickets, changes made and recommended fixes',
      'Monthly 45-minute review call with a written action list',
    ],
  },
};

const TIER_ORDER: readonly MaintenanceTierId[] = ['essential', 'professional', 'premium'];

/** Tier delivered when the Care plan package (`support-priority`) is ordered on its own. */
export const STANDALONE_CARE_TIER_ID: MaintenanceTierId = 'professional';

/** Care scope recorded on a fulfilled Care plan order (QA checks it; the SLA pack lists it). */
export type CarePlanScope = Pick<MaintenanceTier, 'label' | 'monthlyEur' | 'slaHours' | 'changeHoursPerMonth'> & {
  tierId: MaintenanceTierId;
};

export function carePlanScope(tierId: MaintenanceTierId = STANDALONE_CARE_TIER_ID): CarePlanScope {
  const t = CARE_PLAN_TIERS[tierId];
  return { tierId, label: t.label, monthlyEur: t.monthlyEur, slaHours: t.slaHours, changeHoursPerMonth: t.changeHoursPerMonth };
}

/** The three Care tiers at their flat monthly price (copies, safe to mutate). */
export function listCarePlanTiers(): MaintenanceTier[] {
  return TIER_ORDER.map((id) => ({ ...CARE_PLAN_TIERS[id], includes: [...CARE_PLAN_TIERS[id].includes] }));
}

/** Monthly retainers include maintenance — no separate tier purchase. */
export function isMaintenanceIncludedInSubscription(billing: DeliverableBilling): boolean {
  return billing === 'monthly' || billing === 'yearly';
}

/**
 * Optional Care add-on tiers for one-time packages only (3 levels). `buyerCountry` is accepted for
 * call-site symmetry with package pricing, but Care is flat and the country never changes the price.
 */
export function getMaintenanceTiersForPackage(
  deliverableId: string,
  billing: DeliverableBilling,
  _buyerCountry?: string | null,
): MaintenanceTier[] | null {
  if (isMaintenanceIncludedInSubscription(billing)) return null;
  if (!getPackageDeliverySpec(deliverableId)) return null;
  return listCarePlanTiers();
}

export function getMaintenanceTierById(
  deliverableId: string,
  tierId: MaintenanceTierId,
  buyerCountry?: string | null,
): MaintenanceTier | null {
  return getMaintenanceTiersForPackage(deliverableId, 'one_time', buyerCountry)?.find((t) => t.id === tierId) ?? null;
}

const VALID_TIER_IDS = new Set<string>(TIER_ORDER);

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
