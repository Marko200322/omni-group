'use client';

import { useCallback, useEffect, useState } from 'react';
import { csrfFetch } from '@/lib/csrf-fetch';
import { describeAtinaError } from '@/lib/atina-errors';
import { CHECKOUT_SELECT_CLASS } from '@/lib/checkout-select-class';
import type { BuyerBillingInput } from '@/lib/checkout-bff-input';
import { recurringPlanOffered, type CheckoutMethods } from '@/lib/payment-methods';
import { getDeliverable } from '@/lib/deliverable-catalog';
import {
  RECURRING_STATE_LABEL,
  RECURRING_STATE_TONE,
  formatRecurringDate,
  formatRecurringMoney,
  type RecurringStartableOffer,
  type RecurringSubscription,
} from '@/lib/recurring-billing';

function packageName(id: string | null): string {
  if (!id) return 'your package';
  return getDeliverable(id)?.name ?? getDeliverable(id.split('__')[0])?.name ?? id;
}

const LIVE_STATES = new Set(['active', 'past_due', 'suspended']);

const TONE_CLASS: Record<'ok' | 'warn' | 'bad' | 'muted', string> = {
  ok: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
  warn: 'border-amber-500/40 bg-amber-500/10 text-amber-100',
  bad: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
  muted: 'border-slate-600 bg-white/[0.03] text-slate-300',
};

type Props = {
  methods: CheckoutMethods;
  buyerCountry: string | null | undefined;
  /** Validated buyer billing details, or null while the form is incomplete (it shows what is missing). */
  buyerPayload: () => BuyerBillingInput | null;
  disabled?: boolean;
};

/** PayPal subscriptions in the client portal: state, paid-through date, cancel, and starting a Care plan. */
export function RecurringSubscriptionsPanel({ methods, buyerCountry, buyerPayload, disabled }: Props) {
  const [subscriptions, setSubscriptions] = useState<RecurringSubscription[]>([]);
  const [startable, setStartable] = useState<RecurringStartableOffer[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const care = recurringPlanOffered(methods, buyerCountry, 'care-plan');
  const [careVariant, setCareVariant] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await csrfFetch('/api/atina/payments/subscriptions');
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { subscriptions?: RecurringSubscription[]; startable?: RecurringStartableOffer[] };
      };
      if (json.ok) {
        setSubscriptions(json.data?.subscriptions ?? []);
        setStartable(json.data?.startable ?? []);
      }
    } catch {
      /* billing still works without the list */
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const cancel = useCallback(
    async (id: string) => {
      setBusy(id);
      setError(null);
      setNotice(null);
      try {
        const res = await csrfFetch(`/api/atina/payments/subscriptions/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
        const json = (await res.json()) as { ok?: boolean; error?: string; data?: RecurringSubscription };
        if (!res.ok || !json.ok) throw new Error(describeAtinaError(json.error ?? 'subscription_cancel_failed'));
        const paidThrough = formatRecurringDate(json.data?.paidThrough ?? null);
        setNotice(
          paidThrough
            ? `Automatic renewal stopped. The service stays active until ${paidThrough}.`
            : 'Automatic renewal stopped.',
        );
        setConfirmCancel(null);
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not cancel the subscription.');
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const subscribe = useCallback(async (busyKey: string, body: Record<string, unknown>) => {
    const buyer = buyerPayload();
    if (!buyer) return;
    setBusy(busyKey);
    setError(null);
    try {
      const res = await csrfFetch('/api/atina/payments/paypal/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, ...buyer }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; data?: { approveUrl?: string } };
      if (!res.ok || !json.ok || !json.data?.approveUrl) {
        throw new Error(describeAtinaError(json.error ?? 'paypal_subscription_failed'));
      }
      window.location.href = json.data.approveUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PayPal automatic renewal is unavailable right now.');
      setBusy(null);
    }
  }, [buyerPayload]);

  const startCare = useCallback(() => {
    if (!care) return;
    void subscribe('care', { planKey: care.key, variant: careVariant || care.defaultVariant });
  }, [care, careVariant, subscribe]);

  const visible = subscriptions.filter((s) => s.state !== 'failed');
  const hasStandaloneCare = Boolean(
    care && visible.some((s) => s.planKey === care.key && !s.sourcePaymentId && LIVE_STATES.has(s.state)),
  );
  if (!loaded || (!visible.length && !care && !startable.length)) return null;

  return (
    <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4 text-sm" data-testid="recurring-subscriptions">
      <p className="font-medium text-white">Automatic renewals (PayPal)</p>
      {visible.length === 0 ? (
        <p className="text-xs text-slate-400">No automatic renewals yet.</p>
      ) : (
        <ul className="space-y-3">
          {visible.map((s) => {
            const paidThrough = formatRecurringDate(s.paidThrough);
            const next = formatRecurringDate(s.nextBillingAt);
            return (
              <li
                key={s.id}
                className="rounded-lg border border-white/10 bg-black/20 p-3"
                data-testid="recurring-subscription"
                data-state={s.state}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-white">{s.name}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${TONE_CLASS[RECURRING_STATE_TONE[s.state]]}`}>
                    {RECURRING_STATE_LABEL[s.state]}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {formatRecurringMoney(s.amount, s.currency)} / {s.interval === 'YEAR' ? 'year' : 'month'}
                  {paidThrough ? ` · paid through ${paidThrough}` : ''}
                  {next ? ` · next charge ${next}` : ''}
                  {s.paidPeriods ? ` · ${s.paidPeriods} paid period${s.paidPeriods === 1 ? '' : 's'}` : ''}
                </p>
                {s.sourceDeliverableId && (
                  <p className="mt-1 text-xs text-slate-500">For your {packageName(s.sourceDeliverableId)} order</p>
                )}
                {s.state === 'past_due' && (
                  <p className="mt-1 text-xs text-amber-200/90">
                    PayPal could not collect the last payment and retries automatically. Update the card or balance in
                    your PayPal account.
                  </p>
                )}
                {s.state === 'suspended' && (
                  <p className="mt-1 text-xs text-rose-200/90">
                    PayPal suspended this subscription after failed payments. Pay this period from the checkout below
                    (PayPal or bank transfer) to keep the service running.
                  </p>
                )}
                {s.canCancel && s.state !== 'pending_approval' && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {confirmCancel === s.id ? (
                      <>
                        <span className="text-xs text-slate-300">
                          Stop automatic renewal?{paidThrough ? ` The service stays active until ${paidThrough}.` : ''}
                        </span>
                        <button
                          type="button"
                          className="btn-glass text-xs disabled:opacity-50"
                          onClick={() => void cancel(s.id)}
                          disabled={disabled || busy !== null}
                          data-testid="recurring-cancel-confirm"
                        >
                          {busy === s.id ? 'Cancelling…' : 'Yes, cancel'}
                        </button>
                        <button
                          type="button"
                          className="text-xs text-slate-400 underline"
                          onClick={() => setConfirmCancel(null)}
                          disabled={busy !== null}
                        >
                          Keep it
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn-glass text-xs disabled:opacity-50"
                        onClick={() => setConfirmCancel(s.id)}
                        disabled={disabled || busy !== null}
                        data-testid="recurring-cancel"
                      >
                        Cancel automatic renewal
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {startable.length > 0 && (
        <div className="space-y-2 border-t border-white/10 pt-3" data-testid="recurring-startable">
          <p className="text-xs text-slate-400">
            You added a plan to these orders. It starts with its first monthly payment: approve it once in PayPal and it
            renews every month until you cancel here. Each paid month is invoiced and starts that month&apos;s work.
          </p>
          <ul className="space-y-2">
            {startable.map((o) => (
              <li
                key={o.sourcePaymentId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 p-3"
                data-testid="recurring-startable-offer"
              >
                <span className="text-xs text-slate-200">
                  <span className="font-medium text-white">{o.name.replace(/ \(monthly\)$/, '')}</span> for your{' '}
                  {packageName(o.sourceDeliverableId)} order · {formatRecurringMoney(o.amount, o.currency)}/
                  {o.interval === 'YEAR' ? 'year' : 'month'}
                </span>
                <button
                  type="button"
                  className="btn-glass text-xs disabled:opacity-50"
                  onClick={() => void subscribe(o.sourcePaymentId, { planKey: o.planKey, sourcePaymentId: o.sourcePaymentId })}
                  disabled={disabled || busy !== null}
                  data-testid="recurring-startable-subscribe"
                >
                  {busy === o.sourcePaymentId ? 'Redirecting…' : 'Start monthly payment with PayPal'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {care && !hasStandaloneCare && (
        <div className="space-y-2 border-t border-white/10 pt-3" data-testid="care-subscribe">
          <p className="text-xs text-slate-400">
            {care.label}: renews every month through PayPal until you cancel here. Each paid month is invoiced and
            starts that month&apos;s care work.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {care.options?.length ? (
              <div className="min-w-[14rem] flex-1">
                <select
                  className={CHECKOUT_SELECT_CLASS}
                  value={careVariant || care.defaultVariant}
                  onChange={(e) => setCareVariant(e.target.value)}
                  disabled={disabled || busy !== null}
                  aria-label="Care plan tier"
                  data-testid="care-tier"
                >
                  {care.options.map((o) => (
                    <option key={o.variant} value={o.variant}>
                      {o.name.replace(/^Care plan — /, '').replace(/ \(monthly\)$/, '')} — {formatRecurringMoney(o.amount, o.currency)}/mo
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <button
              type="button"
              className="btn-glass text-sm disabled:opacity-50"
              onClick={() => void startCare()}
              disabled={disabled || busy !== null}
              data-testid="care-subscribe-paypal"
            >
              {busy === 'care' ? 'Redirecting…' : 'Subscribe with PayPal'}
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Care costs the same in every country. Prefer to pay month by month? Order the Care plan as a package and pay
            each month with PayPal or by bank transfer.
          </p>
        </div>
      )}

      {notice && <p className="text-xs text-emerald-300">{notice}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
