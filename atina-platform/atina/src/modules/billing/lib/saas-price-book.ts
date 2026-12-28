import type { BillingCycle, PlanSlug } from './category-pricing';

export type BillingCurrency = 'EUR' | 'USD';

type PlanPrice = Record<BillingCycle, Record<BillingCurrency, number>>;

/** Mirror of omnigroup-web/src/lib/saas-plans.ts. Verified by the SaaS readiness gate. */
export const SAAS_PRICE_BOOK: Record<PlanSlug, PlanPrice> = {
  starter: {
    monthly: { EUR: 39, USD: 45 },
    yearly: { EUR: 390, USD: 450 },
  },
  pro: {
    monthly: { EUR: 149, USD: 169 },
    yearly: { EUR: 1490, USD: 1690 },
  },
  enterprise: {
    monthly: { EUR: 429, USD: 469 },
    yearly: { EUR: 4290, USD: 4690 },
  },
};

export function normalizeBillingCurrency(value: unknown): BillingCurrency {
  return String(value ?? '').trim().toUpperCase() === 'USD' ? 'USD' : 'EUR';
}

export function getSaaSPrice(
  planSlug: PlanSlug,
  billingCycle: BillingCycle,
  currency: BillingCurrency,
): number {
  return SAAS_PRICE_BOOK[planSlug][billingCycle][currency];
}

/** Checkout charge: exactly the card price for the plan, cycle and currency, in every industry. */
export function getCheckoutPlanPrice(
  planSlug: PlanSlug,
  billingCycle: BillingCycle,
  currency: BillingCurrency,
): number {
  return getSaaSPrice(planSlug, billingCycle, currency);
}
