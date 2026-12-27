/**
 * Plans that renew automatically through PayPal Subscriptions. Adding a monthly product is ONE entry in
 * `RECURRING_PLANS` (usually `monthlyDeliverablePlan({ key, deliverableId })`); checkout, PayPal product/plan
 * sync, webhooks, the per-period payment + delivery, portal state and cancel all come from the entry.
 *
 * Every paid period is confirmed through `PaymentsService.confirmPendingPayment` with `periodPaymentMetadata`,
 * exactly like a manual per-period PayPal order or IBAN transfer, so invoices and fulfillment run per period.
 * Prices are read from the catalogs at checkout; a catalog change applies to new subscribers.
 */
import { applyCountryPriceIndex, getCountryPriceIndex } from '../../billing/lib/country-pricing';
import { getIndustryCategory, type PlanSlug } from '../../billing/lib/category-pricing';
import { getDeliverable } from '../../billing/lib/deliverable-catalog';
import { resolvePricedPackageId } from '../../billing/lib/industry-priced-package';
import { getPackageAnchorEur } from '../../billing/lib/package-delivery-spec';
import { getMaintenanceTierById, type MaintenanceTierId } from '../../billing/lib/package-maintenance-tiers';
import { getCheckoutPlanPrice, type BillingCurrency } from '../../billing/lib/saas-price-book';
import { industrySlugFromDeliverableId, resolveBaseDeliverableId } from '../../billing/lib/industry-package-id';

export type RecurringInterval = 'MONTH' | 'YEAR';

export type RecurringPriceInput = {
  variant: string;
  interval: RecurringInterval;
  currency: BillingCurrency;
  /** ISO country of the buyer's company (country price index). */
  buyerCountry: string | null;
  industryCategory: string | null;
};

export type RecurringPrice = {
  amount: number;
  currency: BillingCurrency;
  /** PayPal plan name and the period payment description. */
  name: string;
};

export type RecurringLifecycleEventType =
  | 'activated'
  | 'payment_completed'
  | 'payment_failed'
  | 'suspended'
  | 'cancelled'
  | 'expired'
  /** Paid period + `PAYPAL_SUBSCRIPTION_GRACE_DAYS` are over after a cancel/suspension/expiry (e.g. take a site offline). */
  | 'lapsed'
  /** A suspended or lapsed subscription is paying again (e.g. bring the site back). */
  | 'reactivated';

export type RecurringLifecycleEvent = {
  type: RecurringLifecycleEventType;
  subscriptionId: string;
  userId: string;
  planKey: string;
  variant: string;
  /** Set on `payment_completed`: the confirmed `payments.id` of that period. */
  paymentId?: string;
  /** End of the last paid period (ISO), when known. */
  paidThrough: string | null;
  /** The subscription's stored metadata (industry, deliverable, buyer country, …). */
  metadata: Record<string, unknown>;
};

export type RecurringPlanDefinition = {
  /** Stable id stored on subscriptions and PayPal products; never rename once live. */
  key: string;
  label: string;
  /** What each paid period confirms: a package delivery or a SaaS plan period. */
  purchaseType: 'deliverable' | 'platform_plan';
  variants: readonly string[];
  defaultVariant: string;
  intervals: readonly RecurringInterval[];
  currencies: readonly BillingCurrency[];
  /** `required`: the buyer must pick an industry (package content is written for it), like package checkout. */
  industry: 'required' | 'optional';
  /** Package ids sold on this plan → variant, so package checkout can offer automatic renewal for them. */
  deliverableVariants?: Readonly<Record<string, string>>;
  price(input: RecurringPriceInput): RecurringPrice;
  /** Stored on every period payment; `confirmPendingPayment` reads purchaseType / deliverableId / planSlug from it. */
  periodPaymentMetadata(input: RecurringPriceInput): Record<string, unknown>;
  /** Several live subscriptions of this plan per account (default: one; cancel before subscribing again). */
  allowMultiple?: boolean;
  /** Product reaction to subscription changes. Runs after the change is stored; errors are logged, not retried. */
  onLifecycle?(event: RecurringLifecycleEvent): Promise<void> | void;
};

export class RecurringPlanError extends Error {}

function industryLabel(industryCategory: string | null): string {
  const cat = getIndustryCategory(industryCategory);
  return cat ? ` · ${cat.name}` : '';
}

/**
 * A monthly package renewed by PayPal. Price = the package catalog price for the buyer's industry (industry SKU)
 * and company country, the same list price the per-month order charges (intro promo not applied to renewals).
 */
export function monthlyDeliverablePlan(input: {
  key: string;
  deliverableId: string;
  label?: string;
  industry?: 'required' | 'optional';
  allowMultiple?: boolean;
  onLifecycle?: RecurringPlanDefinition['onLifecycle'];
}): RecurringPlanDefinition {
  const { deliverableId } = input;
  const listPrice = (p: RecurringPriceInput) => {
    const anchor = getPackageAnchorEur(resolvePricedPackageId(deliverableId, p.industryCategory));
    if (anchor <= 0) throw new RecurringPlanError(`No catalog price for ${deliverableId}`);
    return applyCountryPriceIndex(anchor, p.buyerCountry);
  };
  return {
    key: input.key,
    label: input.label ?? getDeliverable(deliverableId)?.name ?? deliverableId,
    purchaseType: 'deliverable',
    variants: ['standard'],
    defaultVariant: 'standard',
    intervals: ['MONTH'],
    currencies: ['EUR'],
    industry: input.industry ?? 'required',
    deliverableVariants: { [deliverableId]: 'standard' },
    allowMultiple: input.allowMultiple,
    onLifecycle: input.onLifecycle,
    price: (p) => ({
      amount: listPrice(p),
      currency: 'EUR',
      name: `${getDeliverable(deliverableId)?.name ?? deliverableId}${industryLabel(p.industryCategory)} (monthly)`,
    }),
    periodPaymentMetadata: (p) => {
      const amount = listPrice(p);
      return {
        purchaseType: 'deliverable',
        deliverableId,
        billing: 'monthly',
        listPriceEur: amount,
        chargeEur: amount,
        countryPriceIndex: getCountryPriceIndex(p.buyerCountry),
        ...(p.industryCategory ? { industryCategory: p.industryCategory } : {}),
      };
    },
  };
}

const CARE_DELIVERABLE_ID = 'support-priority';

function careTier(variant: string, buyerCountry: string | null) {
  const tier = getMaintenanceTierById(CARE_DELIVERABLE_ID, variant as MaintenanceTierId, buyerCountry);
  if (!tier) throw new RecurringPlanError(`Unknown Care tier ${variant}`);
  return tier;
}

/** Care Basic / Plus / Pro; prices come from `CARE_PLAN_TIERS` (package-maintenance-tiers.ts). */
const CARE_PLAN: RecurringPlanDefinition = {
  key: 'care-plan',
  label: 'Care plan',
  purchaseType: 'deliverable',
  variants: ['essential', 'professional', 'premium'],
  defaultVariant: 'professional',
  intervals: ['MONTH'],
  currencies: ['EUR'],
  industry: 'optional',
  deliverableVariants: { [CARE_DELIVERABLE_ID]: 'professional' },
  price: (p) => {
    const tier = careTier(p.variant, p.buyerCountry);
    return { amount: tier.monthlyEur, currency: 'EUR', name: `Care plan — ${tier.label} (monthly)` };
  },
  periodPaymentMetadata: (p) => {
    const tier = careTier(p.variant, p.buyerCountry);
    return {
      purchaseType: 'deliverable',
      deliverableId: CARE_DELIVERABLE_ID,
      billing: 'monthly',
      listPriceEur: tier.monthlyEur,
      chargeEur: tier.monthlyEur,
      maintenanceTierId: tier.id,
      maintenanceLabel: tier.label,
      maintenanceMonthlyEur: tier.monthlyEur,
      ...(p.industryCategory ? { industryCategory: p.industryCategory } : {}),
    };
  },
};

const SAAS_PLAN_NAMES: Record<PlanSlug, string> = { starter: 'Launch', pro: 'Growth', enterprise: 'Scale' };

/** SaaS Launch / Growth / Scale; prices come from `SAAS_PRICE_BOOK` (saas-price-book.ts). */
const SAAS_PLAN: RecurringPlanDefinition = {
  key: 'saas-plan',
  label: 'Platform plan',
  purchaseType: 'platform_plan',
  variants: ['starter', 'pro', 'enterprise'],
  defaultVariant: 'pro',
  intervals: ['MONTH', 'YEAR'],
  currencies: ['EUR', 'USD'],
  industry: 'optional',
  price: (p) => {
    const slug = p.variant as PlanSlug;
    const cycle = p.interval === 'YEAR' ? 'yearly' : 'monthly';
    return {
      amount: getCheckoutPlanPrice(slug, cycle, p.currency),
      currency: p.currency,
      name: `${SAAS_PLAN_NAMES[slug]} plan (${cycle})`,
    };
  },
  periodPaymentMetadata: (p) => ({
    purchaseType: 'platform_plan',
    planSlug: p.variant,
    billingCycle: p.interval === 'YEAR' ? 'yearly' : 'monthly',
    currency: p.currency,
    ...(p.industryCategory ? { industryCategory: p.industryCategory } : {}),
  }),
};

/** The plug-in point: one entry per automatically renewed plan. Keep keys unique and append new entries. */
export const RECURRING_PLANS: readonly RecurringPlanDefinition[] = [
  CARE_PLAN,
  SAAS_PLAN,
];

export function listRecurringPlans(): readonly RecurringPlanDefinition[] {
  return RECURRING_PLANS;
}

export function getRecurringPlan(key: string): RecurringPlanDefinition | null {
  return RECURRING_PLANS.find((p) => p.key === key) ?? null;
}

/** Plan + variant that renews a package (`landing__retail` resolves through its base id and locks the industry). */
export function findRecurringPlanForDeliverable(
  deliverableId: string,
): { plan: RecurringPlanDefinition; variant: string; baseId: string; lockedIndustry: string | null } | null {
  const id = deliverableId.trim();
  const baseId = resolveBaseDeliverableId(id);
  for (const plan of RECURRING_PLANS) {
    const variant = plan.deliverableVariants?.[baseId];
    if (variant) return { plan, variant, baseId, lockedIndustry: industrySlugFromDeliverableId(id) };
  }
  return null;
}

function listPriceOptions(p: RecurringPlanDefinition) {
  const out: Array<{ variant: string; name: string; amount: number; currency: BillingCurrency; interval: RecurringInterval }> = [];
  for (const variant of p.variants) {
    const input: RecurringPriceInput = {
      variant,
      interval: p.intervals[0],
      currency: p.currencies[0],
      buyerCountry: null,
      industryCategory: null,
    };
    try {
      const price = p.price(input);
      out.push({ variant, name: price.name, amount: price.amount, currency: price.currency, interval: input.interval });
    } catch {
      /* no list price for this option (e.g. needs an industry) */
    }
  }
  return out;
}

/** Public summary for checkout UIs (`GET /payments/methods`); `options` are list prices before the country index. */
export function recurringPlanSummaries() {
  return RECURRING_PLANS.map((p) => ({
    key: p.key,
    label: p.label,
    purchaseType: p.purchaseType,
    variants: [...p.variants],
    defaultVariant: p.defaultVariant,
    intervals: [...p.intervals],
    currencies: [...p.currencies],
    deliverableIds: Object.keys(p.deliverableVariants ?? {}),
    options: listPriceOptions(p),
  }));
}
