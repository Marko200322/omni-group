/**
 * Automatic renewal through PayPal Subscriptions (Atina `/payments/paypal/subscriptions`, `/payments/subscriptions`).
 * The per-period PayPal order and the IBAN transfer stay available next to it.
 */
import { parseBuyerBillingInput, type BuyerBillingInput } from './checkout-bff-input';

export type RecurringInterval = 'MONTH' | 'YEAR';

export type RecurringPlanSummary = {
  key: string;
  label: string;
  purchaseType: 'deliverable' | 'platform_plan';
  variants: string[];
  defaultVariant: string;
  intervals: RecurringInterval[];
  currencies: string[];
  /** Packages this plan renews (package checkout offers automatic renewal for them). */
  deliverableIds: string[];
  /** List price per option from Atina's catalog (before the company-country index). */
  options?: Array<{ variant: string; name: string; amount: number; currency: string; interval: RecurringInterval }>;
};

export type RecurringSubscriptionState =
  | 'pending_approval'
  | 'active'
  | 'past_due'
  | 'suspended'
  | 'cancelled'
  | 'ended'
  | 'failed';

export type RecurringSubscription = {
  id: string;
  planKey: string;
  planLabel: string;
  variant: string;
  name: string;
  status: string;
  state: RecurringSubscriptionState;
  interval: RecurringInterval;
  amount: number;
  currency: string;
  paidThrough: string | null;
  nextBillingAt: string | null;
  lastPaymentAt: string | null;
  paidPeriods: number;
  failedPayments: number;
  lastPaymentFailedAt: string | null;
  cancelledAt: string | null;
  lapsedAt: string | null;
  statusReason: string | null;
  canCancel: boolean;
  deliverableId: string | null;
  /** Set when the plan was started for an earlier order (the Care tier added to a package). */
  sourcePaymentId?: string | null;
  sourceDeliverableId?: string | null;
  paypalSubscriptionId: string | null;
  createdAt: string | null;
};

/** A paid order whose plan (e.g. its Care tier) has no automatic monthly payment yet. */
export type RecurringStartableOffer = {
  planKey: string;
  planLabel: string;
  variant: string;
  sourcePaymentId: string;
  sourceDeliverableId: string | null;
  purchasedAt: string | null;
  name: string;
  amount: number;
  currency: string;
  interval: RecurringInterval;
};

export type AdminRecurringSubscription = RecurringSubscription & {
  userId: string;
  userEmail: string | null;
  userName: string | null;
};

export type RecurringSubscriptionInput = {
  planKey?: string;
  variant?: string;
  deliverableId?: string;
  interval?: RecurringInterval;
  currency?: 'EUR' | 'USD';
  industryCategory?: string;
  sourcePaymentId?: string;
} & BuyerBillingInput;

const SLUG = /^[a-z0-9_-]{2,80}$/;

function optionalSlug(value: unknown, code: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !SLUG.test(value)) throw new Error(code);
  return value;
}

/** BFF body for `POST /payments/paypal/subscriptions`: a plan key or the package it renews; never a price. */
export function parseRecurringSubscriptionInput(body: Record<string, unknown>): RecurringSubscriptionInput {
  const planKey = optionalSlug(body.planKey, 'invalid_plan');
  const deliverableId = optionalSlug(body.deliverableId, 'invalid_plan');
  if (!planKey && !deliverableId) throw new Error('invalid_plan');
  const variant = optionalSlug(body.variant, 'invalid_plan');
  const industryCategory = optionalSlug(body.industryCategory, 'invalid_industry_category');
  let interval: RecurringInterval | undefined;
  if (body.interval !== undefined) {
    if (body.interval !== 'MONTH' && body.interval !== 'YEAR') throw new Error('invalid_plan');
    interval = body.interval;
  }
  let currency: 'EUR' | 'USD' | undefined;
  if (body.currency !== undefined) {
    const c = String(body.currency).toUpperCase();
    if (c !== 'EUR' && c !== 'USD') throw new Error('invalid_currency');
    currency = c;
  }
  let sourcePaymentId: string | undefined;
  if (body.sourcePaymentId !== undefined && body.sourcePaymentId !== null && body.sourcePaymentId !== '') {
    if (!isUuid(typeof body.sourcePaymentId === 'string' ? body.sourcePaymentId : null)) throw new Error('invalid_plan');
    sourcePaymentId = body.sourcePaymentId as string;
  }
  return {
    ...(planKey ? { planKey } : {}),
    ...(sourcePaymentId ? { sourcePaymentId } : {}),
    ...(deliverableId ? { deliverableId } : {}),
    ...(variant ? { variant } : {}),
    ...(interval ? { interval } : {}),
    ...(currency ? { currency } : {}),
    ...(industryCategory ? { industryCategory } : {}),
    ...parseBuyerBillingInput(body),
  };
}

/** PayPal subscription ids (`I-…`) from the return URL. */
export function isPayPalSubscriptionId(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{3,64}$/.test(value);
}

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export const RECURRING_STATE_LABEL: Record<RecurringSubscriptionState, string> = {
  pending_approval: 'Waiting for PayPal approval',
  active: 'Active — renews automatically',
  past_due: 'Payment failed — PayPal is retrying',
  suspended: 'Suspended — payment needed',
  cancelled: 'Cancelled — active until the paid period ends',
  ended: 'Ended',
  failed: 'Not started',
};

export const RECURRING_STATE_TONE: Record<RecurringSubscriptionState, 'ok' | 'warn' | 'bad' | 'muted'> = {
  pending_approval: 'muted',
  active: 'ok',
  past_due: 'warn',
  suspended: 'bad',
  cancelled: 'warn',
  ended: 'muted',
  failed: 'muted',
};

/** Plan that renews this package automatically, when PayPal Subscriptions are on. */
export function recurringPlanForDeliverable(
  plans: RecurringPlanSummary[] | null | undefined,
  deliverableId: string | null | undefined,
): RecurringPlanSummary | null {
  if (!plans?.length || !deliverableId) return null;
  const base = deliverableId.split('__')[0];
  return plans.find((p) => p.deliverableIds.includes(base)) ?? null;
}

export function formatRecurringMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function formatRecurringDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
