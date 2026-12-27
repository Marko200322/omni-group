'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Clock3, Loader2, XCircle } from 'lucide-react';
import { csrfFetch } from '@/lib/csrf-fetch';
import {
  formatRecurringDate,
  formatRecurringMoney,
  isPayPalSubscriptionId,
  type RecurringSubscription,
} from '@/lib/recurring-billing';

type ConfirmResult = { subscription?: RecurringSubscription; recordedPayments?: number };

type View = { state: 'loading' } | { state: 'done'; result: ConfirmResult } | { state: 'error'; message: string };

/** PayPal sends the buyer back here (`subscription_id`) after approving automatic renewal. */
function PayPalSubscriptionReturnContent() {
  const params = useSearchParams();
  const subscriptionId = params.get('subscription_id');
  const [view, setView] = useState<View>({ state: 'loading' });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!isPayPalSubscriptionId(subscriptionId)) {
      setView({
        state: 'error',
        message: 'We could not read your PayPal confirmation. Please return to billing and check your subscription there.',
      });
      return;
    }
    (async () => {
      try {
        const res = await csrfFetch(`/api/atina/payments/paypal/subscriptions/confirm/${encodeURIComponent(subscriptionId)}`, {
          method: 'POST',
        });
        const json = (await res.json()) as { ok?: boolean; error?: string; data?: ConfirmResult };
        if (!res.ok || !json.ok || !json.data?.subscription) {
          setView({
            state: 'error',
            message:
              "We couldn't confirm your subscription automatically. If you approved it in PayPal, it is confirmed within a few minutes — check billing.",
          });
          return;
        }
        setView({ state: 'done', result: json.data });
      } catch {
        setView({
          state: 'error',
          message: 'We could not reach the server. If you approved the subscription, it is confirmed automatically — check billing in a few minutes.',
        });
      }
    })();
  }, [subscriptionId]);

  if (view.state === 'loading') {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center" data-testid="paypal-subscription-return" data-state="loading">
        <Loader2 className="mx-auto h-12 w-12 animate-spin text-violet-400" />
        <h1 className="mt-4 font-display text-2xl font-bold text-white">Confirming PayPal subscription…</h1>
        <p className="mt-2 text-slate-400">Please wait — do not close this page.</p>
      </div>
    );
  }

  if (view.state === 'error') {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center" data-testid="paypal-subscription-return" data-state="error">
        <AlertCircle className="mx-auto h-14 w-14 text-amber-300" />
        <h1 className="mt-4 font-display text-2xl font-bold text-white">Subscription not confirmed yet</h1>
        <p className="mt-2 text-slate-400">{view.message}</p>
        <Link href="/dashboard/billing" className="btn-primary mt-8 inline-block text-sm">
          Back to billing
        </Link>
      </div>
    );
  }

  const sub = view.result.subscription!;
  const price = `${formatRecurringMoney(sub.amount, sub.currency)} / ${sub.interval === 'YEAR' ? 'year' : 'month'}`;
  const paidThrough = formatRecurringDate(sub.paidThrough);
  const paid = sub.paidPeriods > 0;
  const copy =
    sub.state === 'active' || sub.state === 'past_due'
      ? {
          Icon: CheckCircle2,
          iconClass: 'text-emerald-400',
          title: 'Automatic renewal is on',
          body: paid
            ? `First payment received${paidThrough ? ` — paid through ${paidThrough}` : ''}. Your invoice is on the way by email and this period's work has started. PayPal charges ${price} until you cancel in Billing.`
            : `PayPal charges ${price} until you cancel in Billing. We confirm the first payment, email the invoice and start the work as soon as PayPal reports it — usually within minutes.`,
        }
      : sub.state === 'pending_approval'
        ? {
            Icon: Clock3,
            iconClass: 'text-amber-300',
            title: 'Waiting for PayPal',
            body: 'PayPal has not activated the subscription yet. This usually takes a moment; billing shows the status as soon as it changes.',
          }
        : {
            Icon: XCircle,
            iconClass: 'text-slate-400',
            title: 'Subscription not active',
            body: 'This subscription is not active in PayPal, so nothing renews. You can start it again from billing or pay a single period instead.',
          };
  const { Icon } = copy;

  return (
    <div className="mx-auto max-w-lg px-4 py-20 text-center" data-testid="paypal-subscription-return" data-state={sub.state}>
      <Icon className={`mx-auto h-14 w-14 ${copy.iconClass}`} />
      <h1 className="mt-4 font-display text-2xl font-bold text-white">{copy.title}</h1>
      <p className="mt-2 text-slate-400">{copy.body}</p>
      <p className="mt-3 font-mono text-xs text-slate-500">
        {[sub.name, price, sub.paypalSubscriptionId].filter(Boolean).join(' · ')}
      </p>
      <Link href="/dashboard/billing" className="btn-primary mt-8 inline-block text-sm">
        Back to billing
      </Link>
    </div>
  );
}

export default function PayPalSubscriptionReturnPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-lg px-4 py-20 text-center text-slate-400">Loading…</div>}>
      <PayPalSubscriptionReturnContent />
    </Suspense>
  );
}
