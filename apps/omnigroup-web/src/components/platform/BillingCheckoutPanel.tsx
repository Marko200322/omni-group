'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import type { AtinaPlanSummary } from '@/lib/atina';
import { IndustryCategorySelect } from '@/components/marketing/IndustryCategorySelect';
import { getIndustryCategory, type PlanSlug } from '@/lib/category-pricing';
import {
  formatPlanMoney,
  getCheckoutPlanPrice,
  getSaaSPlan,
  type BillingCurrency,
} from '@/lib/saas-plans';
import { describeAtinaError } from '@/lib/atina-errors';
import { CHECKOUT_SELECT_CLASS } from '@/lib/checkout-select-class';
import { InvoiceHistoryPanel } from '@/components/platform/InvoiceHistoryPanel';
import { foundingDiscountedAmount } from '@/lib/founding-client-promo';
import { useFoundingPromoStatus } from '@/hooks/useFoundingPromoStatus';
import { isSubscriptionCurrentlyActive, saasPlanLabel } from '@/lib/billing-status';
import { csrfFetch } from '@/lib/csrf-fetch';
import { transferInstructionRows } from '@/lib/transfer-instructions';
import { B2bBuyerFields, useB2bBuyerForm } from '@/components/platform/B2bBuyerFields';
import {
  PAYPAL_COUNTRY_NOTE,
  checkoutMethodsFrom,
  payPalAllowedForCountry,
  recurringPlanOffered,
  type PaymentMethodInfo,
} from '@/lib/payment-methods';
import { RecurringSubscriptionsPanel } from '@/components/platform/RecurringSubscriptionsPanel';

function atinaCheckoutError(json: { error?: string; detail?: string }, fallback: string): string {
  return describeAtinaError(json.error ?? fallback);
}

type PaymentMethod = PaymentMethodInfo & { label: string; description: string };

type ManualCheckout = {
  paymentId: string;
  reference: string;
  amount: number;
  currency: string;
  instructions: Record<string, string>;
};

type KriptomanCheckout = {
  paymentId: string;
  invoiceId: string;
  paymentUrl: string;
  payAddress?: string;
  cryptoAmount?: string;
  cryptoCurrency?: string;
  amount: number;
  currency: string;
};

type WiseCheckout = ManualCheckout;

type BillingSummary = {
  subscription: {
    plan_name?: string;
    plan_slug?: string;
    billing_cycle?: string;
    status?: string;
    current_period_end?: string;
  } | null;
  latestInvoice: {
    invoice_number?: string;
    total_amount?: number | string;
    currency?: string;
    status?: string;
    line_items?: Array<{ description?: string; amount?: number }>;
    created_at?: string;
  } | null;
};

function formatCycle(cycle?: string) {
  return cycle === 'yearly' ? 'Annual subscription' : 'Monthly subscription';
}

function formatDate(iso?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US');
}

type Props = {
  plans: AtinaPlanSummary[];
  disabled?: boolean;
};

export function BillingCheckoutPanel({ plans, disabled }: Props) {
  const searchParams = useSearchParams();
  const initialCategory = searchParams.get('category') ?? '';
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [methodsLoaded, setMethodsLoaded] = useState(false);
  const [methodsNote, setMethodsNote] = useState<string | null>(null);
  const [planSlug, setPlanSlug] = useState(
    ['starter', 'pro', 'enterprise'].includes(searchParams.get('plan') ?? '')
      ? (searchParams.get('plan') as string)
      : 'pro',
  );
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>(
    searchParams.get('cycle') === 'yearly' ? 'yearly' : 'monthly',
  );
  const [currency, setCurrency] = useState<BillingCurrency>(
    searchParams.get('currency')?.toUpperCase() === 'EUR' ? 'EUR' : 'USD',
  );
  const [industryCategory, setIndustryCategory] = useState(initialCategory);
  const [checkout, setCheckout] = useState<ManualCheckout | null>(null);
  const [kriptomanCheckout, setKriptomanCheckout] = useState<KriptomanCheckout | null>(null);
  const [wiseCheckout, setWiseCheckout] = useState<WiseCheckout | null>(null);
  const [cryptoCurrency, setCryptoCurrency] = useState('USDT');
  const b2bBuyer = useB2bBuyerForm();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [purchase, setPurchase] = useState<BillingSummary | null>(null);
  const { status: foundingStatus } = useFoundingPromoStatus();

  const quotedAmount = useMemo(() => {
    const slug = (['starter', 'pro', 'enterprise'].includes(planSlug) ? planSlug : 'pro') as PlanSlug;
    return getCheckoutPlanPrice(slug, billingCycle, currency);
  }, [planSlug, billingCycle, currency]);

  const categoryMeta = getIndustryCategory(industryCategory);
  const foundingActive = Boolean(foundingStatus?.active) && categoryMeta?.tier !== 'regulated';
  const dueNow = foundingActive
    ? foundingDiscountedAmount(quotedAmount, foundingStatus?.discountPct)
    : quotedAmount;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await csrfFetch('/api/atina/billing/summary');
        const json = (await res.json()) as { ok?: boolean; data?: BillingSummary };
        if (!cancelled && json.ok && json.data) setPurchase(json.data);
      } catch {
        /* optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sent]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await csrfFetch('/api/atina/payments/methods');
        const json = (await res.json()) as {
          ok?: boolean;
          data?: { mode?: string; methods?: PaymentMethod[]; note?: string };
        };
        if (cancelled || !json.ok || !json.data) return;
        setMethods(json.data.methods ?? []);
        setMethodsNote(typeof json.data.note === 'string' ? json.data.note : null);
      } catch {
        if (!cancelled) setError('Unable to load payment methods.');
      } finally {
        if (!cancelled) setMethodsLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const { payload: buyerBillingPayload } = b2bBuyer;

  const startKriptomanCheckout = useCallback(async () => {
    const buyer = buyerBillingPayload();
    if (!buyer) return;
    setLoading(true);
    setError(null);
    setKriptomanCheckout(null);
    try {
      const res = await csrfFetch('/api/atina/payments/kriptoman/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planSlug,
          billingCycle,
          currency,
          cryptoCurrency,
          ...(industryCategory ? { industryCategory } : {}),
          ...buyer,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; data?: KriptomanCheckout; error?: string; detail?: string };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(atinaCheckoutError(json, 'kriptoman_checkout_failed'));
      }
      setKriptomanCheckout(json.data);
      if (json.data.paymentUrl?.startsWith('http')) {
        window.open(json.data.paymentUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kriptoman checkout failed.');
    } finally {
      setLoading(false);
    }
  }, [planSlug, billingCycle, currency, cryptoCurrency, industryCategory, buyerBillingPayload]);

  const syncKriptoman = useCallback(async () => {
    if (!kriptomanCheckout?.paymentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await csrfFetch(`/api/atina/payments/kriptoman/sync/${kriptomanCheckout.paymentId}`, {
        method: 'POST',
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { activated?: boolean };
        error?: string;
        detail?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(atinaCheckoutError(json, 'sync_failed'));
      }
      if (json.data?.activated) setSent(true);
      else setError('Payment is not confirmed on the network yet. Wait a few minutes and try again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to verify payment.');
    } finally {
      setLoading(false);
    }
  }, [kriptomanCheckout?.paymentId]);

  /** Plan checkout body, or null while the B2B buyer details are incomplete (the form shows what is missing). */
  const checkoutPayload = useCallback(() => {
    const buyer = buyerBillingPayload();
    if (!buyer) return null;
    return {
      planSlug,
      billingCycle,
      currency,
      ...(industryCategory ? { industryCategory } : {}),
      ...buyer,
    };
  }, [planSlug, billingCycle, currency, industryCategory, buyerBillingPayload]);

  const startStripeCheckout = useCallback(async () => {
    const body = checkoutPayload();
    if (!body) return;
    setLoading(true);
    setError(null);
    try {
      const res = await csrfFetch('/api/atina/payments/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { ok?: boolean; data?: { url?: string | null }; detail?: string; error?: string };
      if (!res.ok || !json.ok || !json.data?.url) {
        throw new Error(atinaCheckoutError(json, 'stripe_checkout_failed'));
      }
      window.location.href = json.data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stripe checkout failed.');
    } finally {
      setLoading(false);
    }
  }, [checkoutPayload]);

  const startPayPalCheckout = useCallback(async () => {
    const body = checkoutPayload();
    if (!body) return;
    setLoading(true);
    setError(null);
    try {
      const res = await csrfFetch('/api/atina/payments/paypal/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { approveUrl?: string };
        detail?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data?.approveUrl) {
        throw new Error(atinaCheckoutError(json, 'paypal_order_failed'));
      }
      window.location.href = json.data.approveUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PayPal checkout failed.');
    } finally {
      setLoading(false);
    }
  }, [checkoutPayload]);

  /** Same plan through PayPal Subscriptions: PayPal charges every period until cancelled in Billing. */
  const startPayPalSubscription = useCallback(async () => {
    const body = checkoutPayload();
    if (!body) return;
    const { planSlug: variant, billingCycle: cycle, ...rest } = body;
    setLoading(true);
    setError(null);
    try {
      const res = await csrfFetch('/api/atina/payments/paypal/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planKey: 'saas-plan', variant, interval: cycle === 'yearly' ? 'YEAR' : 'MONTH', ...rest }),
      });
      const json = (await res.json()) as { ok?: boolean; data?: { approveUrl?: string }; detail?: string; error?: string };
      if (!res.ok || !json.ok || !json.data?.approveUrl) {
        throw new Error(atinaCheckoutError(json, 'paypal_subscription_failed'));
      }
      window.location.href = json.data.approveUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PayPal automatic renewal failed.');
    } finally {
      setLoading(false);
    }
  }, [checkoutPayload]);

  const startWiseCheckout = useCallback(async () => {
    const body = checkoutPayload();
    if (!body) return;
    setLoading(true);
    setError(null);
    setWiseCheckout(null);
    setCheckout(null);
    setKriptomanCheckout(null);
    try {
      const res = await csrfFetch('/api/atina/payments/wise/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { ok?: boolean; data?: WiseCheckout; detail?: string; error?: string };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(atinaCheckoutError(json, 'wise_transfer_failed'));
      }
      setWiseCheckout(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wise transfer failed.');
    } finally {
      setLoading(false);
    }
  }, [checkoutPayload]);

  const startManualCheckout = useCallback(async () => {
    const body = checkoutPayload();
    if (!body) return;
    setLoading(true);
    setError(null);
    setSent(false);
    setKriptomanCheckout(null);
    try {
      const res = await csrfFetch('/api/atina/payments/manual/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { ok?: boolean; data?: ManualCheckout; error?: string; detail?: string };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(atinaCheckoutError(json, 'checkout_failed'));
      }
      setCheckout(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create payment.');
    } finally {
      setLoading(false);
    }
  }, [checkoutPayload]);

  const markSent = useCallback(async () => {
    if (!checkout?.paymentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await csrfFetch(`/api/atina/payments/manual/mark-sent/${checkout.paymentId}`, {
        method: 'POST',
      });
      const json = (await res.json()) as { ok?: boolean; detail?: string; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(atinaCheckoutError(json, 'mark_sent_failed'));
      }
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm submission.');
    } finally {
      setLoading(false);
    }
  }, [checkout?.paymentId]);

  const stripeAvailable = methods.some((m) => m.id === 'stripe' && m.available);
  const paypalMethods = checkoutMethodsFrom(methods);
  const paypalAvailable = payPalAllowedForCountry(paypalMethods, b2bBuyer.buyer.country);
  const paypalBlockedByCountry = paypalMethods.paypal && !paypalAvailable;
  const paypalRenewal = recurringPlanOffered(paypalMethods, b2bBuyer.buyer.country, 'saas-plan');
  const wiseAvailable = methods.some((m) => m.id === 'wise' && m.available);
  const kriptomanAvailable = methods.some((m) => m.id === 'kriptoman' && m.available);
  const manualAvailable = !stripeAvailable && methods.some((m) => m.id === 'manual' && m.available);
  const stripePrimary = stripeAvailable;
  const subscriptionActive = isSubscriptionCurrentlyActive(purchase?.subscription);
  const subscriptionExpired =
    Boolean(purchase?.subscription) && !subscriptionActive;

  return (
    <motion.div className="mt-4 space-y-4">
      {!methodsLoaded && (
        <p className="flex items-center gap-2 text-sm text-slate-400" aria-live="polite">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-violet-400/30 border-t-violet-400" />
          Loading payment options…
        </p>
      )}
      {subscriptionActive && purchase?.subscription && (
        <motion.div
          className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4 text-sm text-slate-200"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <p className="font-medium text-white">Your subscription is active</p>
          <ul className="mt-3 space-y-1 text-sm">
            <li>
              <span className="text-slate-500">Plan:</span>{' '}
              {saasPlanLabel(purchase.subscription.plan_slug, purchase.subscription.plan_name)}
            </li>
            <li>
              <span className="text-slate-500">Type:</span> {formatCycle(purchase.subscription.billing_cycle)}
            </li>
            <li>
              <span className="text-slate-500">Renews:</span>{' '}
              {formatDate(purchase.subscription.current_period_end)}
            </li>
          </ul>
        </motion.div>
      )}

      {subscriptionExpired && purchase?.subscription && (
        <motion.div
          className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-slate-200"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <p className="font-medium text-white">Your subscription ended</p>
          <ul className="mt-3 space-y-1 text-sm">
            <li>
              <span className="text-slate-500">Last plan:</span>{' '}
              {saasPlanLabel(purchase.subscription.plan_slug, purchase.subscription.plan_name)}
            </li>
            <li>
              <span className="text-slate-500">Ended:</span>{' '}
              {formatDate(purchase.subscription.current_period_end)}
            </li>
          </ul>
          <p className="mt-3 text-xs text-amber-100/80">Choose a plan below to start a new subscription.</p>
        </motion.div>
      )}

      <InvoiceHistoryPanel />

      <B2bBuyerFields form={b2bBuyer} disabled={disabled || loading} />

      <RecurringSubscriptionsPanel
        methods={paypalMethods}
        buyerCountry={b2bBuyer.buyer.country}
        buyerPayload={buyerBillingPayload}
        disabled={disabled || loading}
      />

      {stripePrimary && (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
          <span className="font-medium text-white">Active payment method: Card (Stripe)</span>
          <span className="mt-1 block text-emerald-200/90">
            {methodsNote ?? 'Pay by card. Bank transfer (IBAN) is not required.'}
          </span>
        </p>
      )}

      {!stripeAvailable && manualAvailable && (
        <p className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-200">
          Card checkout is not configured yet. Bank transfer is available as a temporary fallback.
        </p>
      )}

      <IndustryCategorySelect
        value={industryCategory}
        onChange={(slug) => {
          setIndustryCategory(slug);
          setCheckout(null);
          setKriptomanCheckout(null);
          setSent(false);
        }}
        showTierHint={false}
        emptyLabel="Not specified"
        className="rounded-xl border border-white/5 bg-white/[0.02] p-3"
      />

      <motion.div className="grid gap-3 sm:grid-cols-3" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <label className="block text-sm">
          <span className="text-slate-400">Plan</span>
          <select
            className={CHECKOUT_SELECT_CLASS}
            value={planSlug}
            onChange={(e) => setPlanSlug(e.target.value)}
            disabled={disabled || loading}
          >
            {plans.map((p) => {
              const slug = (p.slug ?? 'pro') as PlanSlug;
              const price = getCheckoutPlanPrice(slug, billingCycle, currency);
              return (
                <option key={p.slug ?? p.name} value={p.slug ?? 'pro'}>
                  {getSaaSPlan(slug).name} — {formatPlanMoney(price, currency)}
                  {billingCycle === 'yearly' ? '/yr' : '/mo'}
                </option>
              );
            })}
            {!plans.length && (
              <>
                <option value="starter">Starter</option>
                <option value="pro">Pro</option>
                <option value="enterprise">Enterprise</option>
              </>
            )}
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-slate-400">Billing cycle</span>
          <select
            className={CHECKOUT_SELECT_CLASS}
            value={billingCycle}
            onChange={(e) => setBillingCycle(e.target.value as 'monthly' | 'yearly')}
            disabled={disabled || loading}
          >
            <option value="monthly">Monthly</option>
            <option value="yearly">Annual</option>
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-slate-400">Billing currency</span>
          <select
            className={CHECKOUT_SELECT_CLASS}
            value={currency}
            onChange={(e) => setCurrency(e.target.value as BillingCurrency)}
            disabled={disabled || loading}
          >
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
          </select>
        </label>
      </motion.div>

      <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-sm text-emerald-100">
        Amount due:{' '}
        <span className="font-semibold text-white">{formatPlanMoney(dueNow, currency)}</span>
        {billingCycle === 'yearly' ? ' / year' : ' / month'}
        {foundingActive
          ? ` · founding ${foundingStatus?.discountPct ?? 15}% for ${foundingStatus?.lockMonths ?? 12} months, then ${formatPlanMoney(quotedAmount, currency)} list`
          : ''}
        {categoryMeta ? ` · ${categoryMeta.name} workspace profile` : ''}
      </p>

      {kriptomanAvailable && (
        <div className="space-y-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
          <p className="text-xs font-medium text-amber-100">Kriptoman — crypto payment</p>
          <label className="block text-sm">
            <span className="text-slate-400">Currency</span>
            <select
              className={CHECKOUT_SELECT_CLASS}
              value={cryptoCurrency}
              onChange={(e) => setCryptoCurrency(e.target.value)}
              disabled={disabled || loading}
            >
              <option value="USDT">USDT</option>
              <option value="BTC">BTC</option>
              <option value="ETH">ETH</option>
            </select>
          </label>
          <button
            type="button"
            className="btn-glass w-full text-sm disabled:opacity-50"
            onClick={startKriptomanCheckout}
            disabled={disabled || loading}
          >
            {loading ? 'Kriptoman…' : 'Pay with Kriptoman'}
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {stripeAvailable && (
          <button
            type="button"
            className="btn-primary text-sm disabled:opacity-50"
            onClick={startStripeCheckout}
            disabled={disabled || loading}
          >
            Pay with card (Stripe)
          </button>
        )}
        {paypalAvailable && (
          <button
            type="button"
            className="btn-glass text-sm disabled:opacity-50"
            onClick={startPayPalCheckout}
            disabled={disabled || loading}
            data-testid="plan-pay-paypal"
          >
            {paypalMethods.paypalMode === 'sandbox' ? 'PayPal (sandbox)' : 'PayPal'}
          </button>
        )}
        {paypalRenewal && (
          <button
            type="button"
            className="btn-glass text-sm disabled:opacity-50"
            onClick={startPayPalSubscription}
            disabled={disabled || loading}
            data-testid="plan-subscribe-paypal"
          >
            PayPal — renews automatically
          </button>
        )}
        {wiseAvailable && (
          <button
            type="button"
            className="btn-glass text-sm disabled:opacity-50"
            onClick={startWiseCheckout}
            disabled={disabled || loading}
          >
            International transfer (Wise)
          </button>
        )}
        {manualAvailable && (
          <button
            type="button"
            className="btn-glass text-sm disabled:opacity-50"
            onClick={startManualCheckout}
            disabled={disabled || loading}
          >
            {loading ? 'Generating…' : 'Bank transfer'}
          </button>
        )}
      </div>

      {paypalRenewal && (
        <p className="text-xs text-slate-400" data-testid="plan-subscribe-note">
          Automatic renewal charges {formatPlanMoney(quotedAmount, currency)}
          {billingCycle === 'yearly' ? ' every year' : ' every month'} through PayPal until you cancel in Billing
          {foundingActive ? ' (the founding discount applies to single-period payments only)' : ''}. Each paid period is
          invoiced automatically.
        </p>
      )}

      {paypalBlockedByCountry && (
        <p className="text-xs text-slate-400" data-testid="paypal-country-note">
          {PAYPAL_COUNTRY_NOTE}
        </p>
      )}

      {methodsLoaded &&
        !stripeAvailable &&
        !paypalAvailable &&
        !wiseAvailable &&
        !manualAvailable &&
        !kriptomanAvailable && (
          <p className="text-sm text-amber-400/90">
            Online payment is being set up. Please contact us and we&apos;ll send you payment
            instructions to complete your order.
          </p>
        )}

      {error && <p className="text-sm text-red-400">{error}</p>}

      {kriptomanCheckout && (
        <motion.div
          className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-slate-200"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <p className="font-medium text-white">Kriptoman checkout</p>
          <ul className="mt-3 space-y-1 font-mono text-xs">
            <li>Payment ID: {kriptomanCheckout.paymentId}</li>
            <li>
              Amount: {kriptomanCheckout.amount.toFixed(2)} {kriptomanCheckout.currency}
            </li>
            {kriptomanCheckout.cryptoAmount && (
              <li>
                Crypto: {kriptomanCheckout.cryptoAmount} {kriptomanCheckout.cryptoCurrency}
              </li>
            )}
            {kriptomanCheckout.payAddress && <li>Address: {kriptomanCheckout.payAddress}</li>}
          </ul>
          {kriptomanCheckout.paymentUrl && (
            <a
              href={kriptomanCheckout.paymentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-block text-xs text-amber-300 underline"
            >
              Reopen checkout
            </a>
          )}
          {!sent ? (
            <button
              type="button"
              className="btn-glass mt-4 text-sm disabled:opacity-50"
              onClick={syncKriptoman}
              disabled={loading}
            >
              Check if payment arrived
            </button>
          ) : (
            <p className="mt-4 text-emerald-300">Payment confirmed — plan activated.</p>
          )}
        </motion.div>
      )}

      {wiseCheckout && (
        <motion.div
          className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4 text-sm text-slate-200"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <p className="font-medium text-white">International transfer instructions</p>
          <ul className="mt-3 space-y-1 font-mono text-xs">
            <li>Reference: {wiseCheckout.reference}</li>
            <li>
              Amount: {Number(wiseCheckout.amount).toFixed(2)} {wiseCheckout.currency}
            </li>
            {transferInstructionRows(wiseCheckout.instructions).map((row) => (
              <li key={row.key}>
                {row.label}: {row.value}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-slate-400">
            Send the transfer using the details above. An admin confirms payment after verifying it on the bank
            statement — same process as IBAN checkout.
          </p>
        </motion.div>
      )}

      {checkout && (
        <motion.div
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm text-slate-200"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <p className="font-medium text-white">Bank transfer (IBAN) instructions</p>
          <p className="mt-2 text-xs text-slate-400">
            Purchasing: <span className="text-white">{saasPlanLabel(planSlug)}</span> · {formatCycle(billingCycle)}
            {categoryMeta ? ` · ${categoryMeta.name}` : ''}
          </p>
          <ul className="mt-3 space-y-1 font-mono text-xs">
            <li>Reference: {checkout.reference}</li>
            <li>
              Amount: {Number(checkout.amount).toFixed(2)} {checkout.currency}
            </li>
            {transferInstructionRows(checkout.instructions).map((row) => (
              <li key={row.key}>
                {row.label}: {row.value}
              </li>
            ))}
          </ul>
          {!sent ? (
            <button
              type="button"
              className="btn-glass mt-4 text-sm disabled:opacity-50"
              onClick={markSent}
              disabled={loading}
            >
              I have sent the payment
            </button>
          ) : (
            <p className="mt-4 text-emerald-300">
              Thank you — an admin will confirm payment and activate your plan (usually within 24 hours).
            </p>
          )}
        </motion.div>
      )}
    </motion.div>
  );
}
