'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Clock3, Loader2, XCircle } from 'lucide-react';
import { csrfFetch } from '@/lib/csrf-fetch';

type CaptureStatus = 'completed' | 'pending' | 'not_approved' | 'failed';

type CaptureResult = {
  status?: CaptureStatus;
  purchaseType?: 'deliverable' | 'platform_plan';
  amount?: number;
  currency?: string;
  reference?: string | null;
};

type View = { state: 'loading' } | { state: 'done'; result: CaptureResult } | { state: 'error'; message: string };

const ERROR_MESSAGES: Record<string, string> = {
  paypal_instrument_declined:
    'PayPal declined the card or funding source. Start the checkout again and choose another one, or pay by bank transfer.',
  paypal_unavailable:
    'PayPal is not responding right now. If you completed the payment, it will be confirmed automatically within a few minutes.',
};

function formatMoney(amount?: number, currency?: string): string | null {
  if (typeof amount !== 'number' || !currency) return null;
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function PayPalReturnContent() {
  const params = useSearchParams();
  const token = params.get('token');
  const isPackage = Boolean(params.get('deliverable'));
  const [view, setView] = useState<View>({ state: 'loading' });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!token) {
      setView({
        state: 'error',
        message: 'We could not read your PayPal confirmation. Please return to billing and try again.',
      });
      return;
    }
    (async () => {
      try {
        const res = await csrfFetch(`/api/atina/payments/paypal/capture/${encodeURIComponent(token)}`, {
          method: 'POST',
        });
        const json = (await res.json()) as { ok?: boolean; error?: string; data?: CaptureResult };
        if (!res.ok || !json.ok || !json.data?.status) {
          setView({
            state: 'error',
            message:
              (json.error && ERROR_MESSAGES[json.error]) ||
              "We couldn't confirm your PayPal payment automatically. If you completed the payment, it will be confirmed shortly — contact support if it doesn't appear in billing.",
          });
          return;
        }
        setView({ state: 'done', result: json.data });
      } catch {
        setView({
          state: 'error',
          message:
            'We could not reach the server. If you completed the payment, it will be confirmed automatically — check billing in a few minutes.',
        });
      }
    })();
  }, [token]);

  if (view.state === 'loading') {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center" data-testid="paypal-return" data-state="loading">
        <Loader2 className="mx-auto h-12 w-12 animate-spin text-violet-400" />
        <h1 className="mt-4 font-display text-2xl font-bold text-white">Confirming PayPal payment…</h1>
        <p className="mt-2 text-slate-400">Please wait — do not close this page.</p>
      </div>
    );
  }

  if (view.state === 'error') {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center" data-testid="paypal-return" data-state="error">
        <AlertCircle className="mx-auto h-14 w-14 text-amber-300" />
        <h1 className="mt-4 font-display text-2xl font-bold text-white">Payment not confirmed</h1>
        <p className="mt-2 text-slate-400">{view.message}</p>
        <Link href="/dashboard/billing" className="btn-primary mt-8 inline-block text-sm">
          Back to billing
        </Link>
      </div>
    );
  }

  const { result } = view;
  const forPackage = result.purchaseType ? result.purchaseType === 'deliverable' : isPackage;
  const total = formatMoney(result.amount, result.currency);
  const copy: Record<CaptureStatus, { Icon: typeof CheckCircle2; iconClass: string; title: string; body: string }> = {
    completed: {
      Icon: CheckCircle2,
      iconClass: 'text-emerald-400',
      title: 'PayPal payment successful',
      body: forPackage
        ? 'Order confirmed. Your invoice and order contract are on the way by email, and production starts now — follow it in your dashboard.'
        : 'Plan activated. Your invoice is on the way by email.',
    },
    pending: {
      Icon: Clock3,
      iconClass: 'text-amber-300',
      title: 'PayPal is reviewing the payment',
      body: 'PayPal is holding this payment for a short review. We confirm the order and email the invoice as soon as PayPal releases it — nothing else to do.',
    },
    not_approved: {
      Icon: XCircle,
      iconClass: 'text-slate-400',
      title: 'Payment not approved',
      body: 'The payment was not approved in PayPal, so nothing was charged. You can start the checkout again.',
    },
    failed: {
      Icon: XCircle,
      iconClass: 'text-rose-400',
      title: 'Payment not completed',
      body: 'PayPal did not complete this payment and nothing was charged. Try again or pay by bank transfer.',
    },
  };
  const status = result.status ?? 'failed';
  const { Icon, iconClass, title, body } = copy[status];

  return (
    <div className="mx-auto max-w-lg px-4 py-20 text-center" data-testid="paypal-return" data-state={status}>
      <Icon className={`mx-auto h-14 w-14 ${iconClass}`} />
      <h1 className="mt-4 font-display text-2xl font-bold text-white">{title}</h1>
      <p className="mt-2 text-slate-400">{body}</p>
      {(total || result.reference) && (
        <p className="mt-3 font-mono text-xs text-slate-500">
          {[total, result.reference].filter(Boolean).join(' · ')}
        </p>
      )}
      <Link href="/dashboard/billing" className="btn-primary mt-8 inline-block text-sm">
        Back to billing
      </Link>
    </div>
  );
}

export default function PayPalSuccessPage() {
  return (
    <Suspense
      fallback={<div className="mx-auto max-w-lg px-4 py-20 text-center text-slate-400">Loading…</div>}
    >
      <PayPalReturnContent />
    </Suspense>
  );
}
