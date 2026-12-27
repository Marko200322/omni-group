import type { RecurringPlanSummary } from './recurring-billing';

/** Checkout methods advertised by Atina `GET /payments/methods` (only configured providers are listed). */
export type CheckoutMethodId = 'manual' | 'stripe' | 'paypal';

export type PaymentMethodInfo = {
  id: string;
  label?: string;
  description?: string;
  available: boolean;
  mode?: 'sandbox' | 'live';
  excludedBuyerCountries?: string[];
  /** PayPal Subscriptions (automatic renewal) are on. */
  subscriptions?: boolean;
  recurringPlans?: RecurringPlanSummary[];
};

export type CheckoutMethods = {
  manual: boolean;
  stripe: boolean;
  paypal: boolean;
  paypalMode: 'sandbox' | 'live' | null;
  /** ISO countries PayPal must not be offered to (Serbian companies pay by bank transfer). */
  paypalExcludedCountries: string[];
  /** Plans PayPal can renew automatically (empty when PayPal Subscriptions are off). */
  paypalRecurringPlans: RecurringPlanSummary[];
};

export const NO_CHECKOUT_METHODS: CheckoutMethods = {
  manual: true,
  stripe: false,
  paypal: false,
  paypalMode: null,
  paypalExcludedCountries: ['RS'],
  paypalRecurringPlans: [],
};

export function checkoutMethodsFrom(methods: PaymentMethodInfo[] | undefined | null): CheckoutMethods {
  const list = Array.isArray(methods) ? methods : [];
  const find = (id: string) => list.find((m) => m.id === id && m.available);
  const paypal = find('paypal');
  return {
    manual: Boolean(find('manual')) || !list.some((m) => m.available),
    stripe: Boolean(find('stripe')),
    paypal: Boolean(paypal),
    paypalMode: paypal?.mode ?? null,
    paypalExcludedCountries: (paypal?.excludedBuyerCountries ?? NO_CHECKOUT_METHODS.paypalExcludedCountries).map((c) =>
      c.toUpperCase(),
    ),
    paypalRecurringPlans: paypal?.subscriptions && Array.isArray(paypal.recurringPlans) ? paypal.recurringPlans : [],
  };
}

/** Automatic renewal for this plan key is offered (PayPal on, Subscriptions on, buyer country allowed). */
export function recurringPlanOffered(
  methods: CheckoutMethods,
  buyerCountry: string | null | undefined,
  planKey: string,
): RecurringPlanSummary | null {
  if (!payPalAllowedForCountry(methods, buyerCountry)) return null;
  return methods.paypalRecurringPlans.find((p) => p.key === planKey) ?? null;
}

/** PayPal is offered unless the buyer company is registered in an excluded country. Unknown country: allowed. */
export function payPalAllowedForCountry(methods: CheckoutMethods, buyerCountry: string | null | undefined): boolean {
  if (!methods.paypal) return false;
  const country = (buyerCountry ?? '').trim().toUpperCase();
  return !country || !methods.paypalExcludedCountries.includes(country);
}

/**
 * Package methods the buyer can pick, in display order; the first is the default. Card checkout replaces the
 * IBAN flow when Stripe is configured; PayPal is offered next to either.
 */
export function selectableCheckoutMethods(
  methods: CheckoutMethods,
  buyerCountry: string | null | undefined,
): CheckoutMethodId[] {
  const out: CheckoutMethodId[] = [methods.stripe ? 'stripe' : 'manual'];
  if (payPalAllowedForCountry(methods, buyerCountry)) out.push('paypal');
  return out;
}

export const PAYPAL_COUNTRY_NOTE = 'PayPal is for companies outside Serbia. Companies registered in Serbia pay by bank transfer.';
