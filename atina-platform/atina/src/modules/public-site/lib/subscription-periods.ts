import { isCustomDomainEligibleDeliverable } from './custom-domain';

/** Website subscription: edit time included in every paid month (unused time does not carry over). */
export const SUBSCRIPTION_EDIT_MINUTES_PER_MONTH = 60;
const MAX_PERIODS_KEPT = 36;

export type SubscriptionPeriod = {
  paymentId: string;
  periodNumber: number;
  start: string;
  end: string;
  editMinutes: number;
  recordedAt: string;
};

/** Stored on the site's factory project as `metadata.subscription`. */
export type SubscriptionState = {
  periods: SubscriptionPeriod[];
  paidThrough: string;
};

export type RenewalCandidate = {
  status: string;
  created_at: Date | string;
  deliverable_id?: string | null;
  order_payment_id?: string | null;
  subscription?: unknown;
};

const iso = (d: Date) => d.toISOString();

export function addOneMonth(d: Date): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const lastDay = new Date(Date.UTC(y, m + 2, 0)).getUTCDate();
  return new Date(
    Date.UTC(y, m + 1, Math.min(d.getUTCDate(), lastDay), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()),
  );
}

function isPeriod(raw: unknown): raw is SubscriptionPeriod {
  const p = raw as Partial<SubscriptionPeriod> | null;
  return Boolean(
    p &&
      typeof p.paymentId === 'string' &&
      typeof p.periodNumber === 'number' &&
      typeof p.start === 'string' &&
      typeof p.end === 'string' &&
      !Number.isNaN(Date.parse(p.start)) &&
      !Number.isNaN(Date.parse(p.end)),
  );
}

export function parseSubscriptionState(raw: unknown): SubscriptionState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { periods?: unknown; paidThrough?: unknown };
  const periods = Array.isArray(r.periods) ? r.periods.filter(isPeriod) : [];
  if (!periods.length) return null;
  const paidThrough =
    typeof r.paidThrough === 'string' && !Number.isNaN(Date.parse(r.paidThrough))
      ? r.paidThrough
      : periods[periods.length - 1].end;
  return { periods, paidThrough };
}

/**
 * Adds one paid month. Paying before the current month ends extends from the paid-through date;
 * paying after a lapse starts the month at the payment. Recording the same payment twice is a no-op
 * (fulfillment retries). `baseline` is the site's own first order, for sites built before periods were kept.
 */
export function applySubscriptionPayment(
  prev: SubscriptionState | null,
  input: { paymentId: string; paidAt: Date; baseline?: { paymentId: string | null; start: Date } | null },
): { state: SubscriptionState; period: SubscriptionPeriod; alreadyRecorded: boolean } {
  let state = prev;
  if (!state && input.baseline && input.baseline.paymentId !== input.paymentId) {
    const start = input.baseline.start;
    const end = addOneMonth(start);
    state = {
      periods: [
        {
          paymentId: input.baseline.paymentId ?? 'initial-order',
          periodNumber: 1,
          start: iso(start),
          end: iso(end),
          editMinutes: SUBSCRIPTION_EDIT_MINUTES_PER_MONTH,
          recordedAt: iso(start),
        },
      ],
      paidThrough: iso(end),
    };
  }

  const existing = state?.periods.find((p) => p.paymentId === input.paymentId);
  if (state && existing) return { state, period: existing, alreadyRecorded: true };

  const paidThrough = state ? new Date(state.paidThrough) : null;
  const start = paidThrough && paidThrough > input.paidAt ? paidThrough : input.paidAt;
  const end = addOneMonth(start);
  const last = state?.periods[state.periods.length - 1];
  const period: SubscriptionPeriod = {
    paymentId: input.paymentId,
    periodNumber: (last?.periodNumber ?? 0) + 1,
    start: iso(start),
    end: iso(end),
    editMinutes: SUBSCRIPTION_EDIT_MINUTES_PER_MONTH,
    recordedAt: iso(input.paidAt),
  };
  return {
    state: { periods: [...(state?.periods ?? []), period].slice(-MAX_PERIODS_KEPT), paidThrough: iso(end) },
    period,
    alreadyRecorded: false,
  };
}

function paidThroughOf(row: RenewalCandidate): number {
  const state = parseSubscriptionState(row.subscription);
  return Date.parse(state?.paidThrough ?? iso(addOneMonth(new Date(row.created_at))));
}

/**
 * The buyer's existing plan site that a new month's payment renews, or null when a new site must be built.
 * A site built for this same payment means the first month is being re-delivered (QA retry), not renewed.
 * With several plan sites: the one already holding this payment, then the same industry SKU, then the one
 * whose paid month ends first.
 */
export function pickRenewalSite<T extends RenewalCandidate>(
  rows: T[],
  input: { paymentId: string; deliverableId: string },
): T | null {
  const planSites = rows.filter((r) => isCustomDomainEligibleDeliverable(r.deliverable_id));
  if (planSites.some((r) => r.order_payment_id === input.paymentId)) return null;
  const live = planSites.filter((r) => r.status !== 'archived');
  if (!live.length) return null;
  const holding = live.find((r) =>
    parseSubscriptionState(r.subscription)?.periods.some((p) => p.paymentId === input.paymentId),
  );
  if (holding) return holding;
  return [...live].sort(
    (a, b) =>
      Number(b.deliverable_id === input.deliverableId) - Number(a.deliverable_id === input.deliverableId) ||
      paidThroughOf(a) - paidThroughOf(b) ||
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  )[0];
}
