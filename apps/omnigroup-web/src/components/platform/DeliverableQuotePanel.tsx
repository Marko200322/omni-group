'use client';
import { csrfFetch } from '@/lib/csrf-fetch';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { IndustryCategorySelect } from '@/components/marketing/IndustryCategorySelect';
import { deliverableLabel } from '@/lib/display-text';
import { applyPackagePriceFloor, formatEur, isGlobalPricePackage, packagePriceFloorEur } from '@/lib/category-pricing';
import { BASE_DELIVERABLE_CATALOG, getDeliverable } from '@/lib/deliverable-catalog';
import { CHECKOUT_SELECT_CLASS } from '@/lib/checkout-select-class';
import {
  canCheckoutPackage,
  listCheckoutPackages,
} from '@/lib/package-delivery-spec';
import { getClientOffer, getPublicListPriceEur } from '@/lib/client-offers';
import {
  fetchDeliverableIntroPromoStatus,
  fetchDeliverablePriceQuote,
  introDisplayPriceEur,
  type DeliverableIntroPromoPublic,
  type DeliverablePriceQuote,
} from '@/lib/deliverable-intro-promo-public';
import { buildIndustryPackageId, parseIndustryPackageId } from '@/lib/thousand-package-catalog';
import {
  COMBO_MAX_PARTS,
  COMBO_MIN_PARTS,
  isCustomComboDeliverable,
  listComboPartOptions,
  resolveCustomComboPricing,
} from '@/lib/custom-combo-checkout';
import { transferInstructionRows } from '@/lib/transfer-instructions';
import { isLeanProdMode } from '@/lib/prod-mode';
import { formatBillingLabel } from '@/lib/dynamic-pricing';
import { describeAtinaError } from '@/lib/atina-errors';
import { b2bClientErrorCode, normalizeCountryCode } from '@/lib/b2b-buyer';
import { applyCountryPriceIndex, getCountryPriceGroup } from '@/lib/country-pricing';
import { B2bBuyerFields, useB2bBuyerForm } from '@/components/platform/B2bBuyerFields';
import { buildSeoAuditPayload, needsSeoAuditIntake, SEO_MAX_COMPETITORS } from '@/lib/seo-audit-intake';
import { buildAccessibilityAuditPayload, needsAccessibilityAuditIntake } from '@/lib/accessibility-audit-intake';
import { buildLocalGrowthPayload, LOCAL_GROWTH_MAX_PHRASES, needsLocalGrowthIntake } from '@/lib/local-growth-intake';
import {
  NO_CHECKOUT_METHODS,
  PAYPAL_COUNTRY_NOTE,
  checkoutMethodsFrom,
  selectableCheckoutMethods,
  type CheckoutMethodId,
  type CheckoutMethods,
  type PaymentMethodInfo,
} from '@/lib/payment-methods';
import { recurringPlanForDeliverable } from '@/lib/recurring-billing';

type ManualCheckout = {
  paymentId: string;
  reference: string;
  amount: number;
  currency: string;
  instructions: Record<string, string>;
};

type MaintenanceTier = {
  id: string;
  label: string;
  monthlyEur: number;
  includes: string[];
  slaHours: number;
  changeHoursPerMonth?: number;
};

type PackageIndustryContext = {
  primaryProblem: string;
  secondaryProblems: string[];
  businessOutcome: string;
  industrySolutionPitch: string;
  industryPainPoints: string[];
  recommendedForIndustry: boolean;
  maintenanceIncludedInPrice: boolean;
  optionalMaintenanceTiers: MaintenanceTier[] | null;
};

type Props = {
  disabled?: boolean;
};

const PAYMENT_METHOD_LABELS: Record<CheckoutMethodId, string> = {
  manual: 'Bank transfer (IBAN)',
  stripe: 'Card (Stripe)',
  paypal: 'PayPal',
};

const PAYMENT_METHOD_HINTS: Record<CheckoutMethodId, string> = {
  manual: 'Pay by bank transfer — activation after admin confirms your payment.',
  stripe: 'Pay by card — fulfillment starts automatically after Stripe confirms payment.',
  paypal: 'Pay with PayPal (account or card) — fulfillment starts automatically after PayPal confirms payment.',
};

const CHECKOUT_ENDPOINTS: Record<CheckoutMethodId, string> = {
  manual: '/api/atina/payments/manual/deliverable-checkout',
  stripe: '/api/atina/payments/stripe/deliverable-checkout',
  paypal: '/api/atina/payments/paypal/deliverable-order',
};

function buyerErrorMessage(code: string | undefined): string | null {
  if (code === 'industry_required' || code === 'industry_unknown') {
    return 'Choose your industry first — the delivered content is written for it.';
  }
  if (code?.startsWith('paypal_')) return describeAtinaError(code);
  return b2bClientErrorCode(code) ? describeAtinaError(code) : null;
}

export function DeliverableQuotePanel({ disabled }: Props) {
  const searchParams = useSearchParams();
  const initialService = searchParams.get('service') ?? '';
  const parsedIndustry = parseIndustryPackageId(initialService);
  const initialCategory =
    searchParams.get('category') ?? parsedIndustry?.industrySlug ?? '';
  const initialVertical = searchParams.get('vertical') ?? '';
  const leanDefault = listCheckoutPackages()[0] ?? 'setup-quick';
  const resolvedInitial = initialService && getDeliverable(initialService) ? initialService : leanDefault;

  const [industryCategory, setIndustryCategory] = useState(initialCategory);
  const verticalSlug = initialVertical;
  const [deliverableId, setDeliverableId] = useState(resolvedInitial);
  const [checkout, setCheckout] = useState<ManualCheckout | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [methods, setMethods] = useState<CheckoutMethods>(NO_CHECKOUT_METHODS);
  const [chosenMethod, setChosenMethod] = useState<CheckoutMethodId | null>(null);
  const [packageContext, setPackageContext] = useState<PackageIndustryContext | null>(null);
  const [maintenanceTierId, setMaintenanceTierId] = useState<string>('');
  const [autoRenew, setAutoRenew] = useState(false);
  const b2bBuyer = useB2bBuyerForm();
  const { payload: buyerPayload } = b2bBuyer;
  const selectableMethods = selectableCheckoutMethods(methods, b2bBuyer.buyer.country);
  const method: CheckoutMethodId =
    chosenMethod && selectableMethods.includes(chosenMethod) ? chosenMethod : selectableMethods[0];
  const paypalBlockedByCountry = methods.paypal && !selectableMethods.includes('paypal');
  // Monthly packages on a recurring plan can renew through PayPal Subscriptions instead of one order per month.
  const renewalPlan = method === 'paypal' ? recurringPlanForDeliverable(methods.paypalRecurringPlans, deliverableId) : null;
  const subscribe = Boolean(renewalPlan) && autoRenew;
  const careRenewsByPayPal = Boolean(methods.paypalRecurringPlans?.some((p) => p.key === 'care-plan'));
  const [introPromo, setIntroPromo] = useState<DeliverableIntroPromoPublic | null>(null);
  const [serverPrice, setServerPrice] = useState<DeliverablePriceQuote | null>(null);
  const [comboParts, setComboParts] = useState<string[]>([]);
  const [seoSiteText, setSeoSiteText] = useState('');
  const [seoCompetitorText, setSeoCompetitorText] = useState('');
  const [a11ySiteText, setA11ySiteText] = useState('');
  const [localBusinessText, setLocalBusinessText] = useState('');
  const [localCityText, setLocalCityText] = useState('');
  const [localSiteText, setLocalSiteText] = useState('');
  const [localPhraseText, setLocalPhraseText] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/atina/payments/methods');
        const json = (await res.json()) as {
          ok?: boolean;
          data?: { mode?: string; methods?: PaymentMethodInfo[] };
        };
        if (!cancelled && json.ok && json.data?.methods) {
          setMethods(checkoutMethodsFrom(json.data.methods));
        }
      } catch {
        /* keep manual default */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const promo = await fetchDeliverableIntroPromoStatus();
      if (!cancelled) setIntroPromo(promo);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const deliverable = getDeliverable(deliverableId);
  const clientOffer = getClientOffer(deliverableId);
  const checkoutAllowed = canCheckoutPackage(deliverableId);
  // Delivered content is written for one industry: an industry SKU locks it, otherwise the buyer picks.
  const industryMissing = !parseIndustryPackageId(deliverableId)?.industrySlug && !industryCategory;
  const checkoutIds = listCheckoutPackages();
  const catalogOrdered = [
    ...BASE_DELIVERABLE_CATALOG.filter((d) => checkoutIds.includes(d.id)),
    ...BASE_DELIVERABLE_CATALOG.filter((d) => !checkoutIds.includes(d.id)),
  ];
  // Keep deep-linked industry SKUs selectable even though the dropdown lists base templates.
  if (deliverable?.isIndustryPackage && !catalogOrdered.some((d) => d.id === deliverable.id)) {
    catalogOrdered.unshift(deliverable);
  }

  const isCombo = isCustomComboDeliverable(deliverableId);
  const seoIntakeNeeded = needsSeoAuditIntake(deliverableId, isCombo ? comboParts : null);
  // A combo with the SEO audit tests the same site, so its URL field is enough.
  const a11yIntakeNeeded = needsAccessibilityAuditIntake(deliverableId, isCombo ? comboParts : null) && !seoIntakeNeeded;
  const localGrowthIntakeNeeded = needsLocalGrowthIntake(deliverableId);
  // A combo is priced as the sum of its parts' industry SKUs, so it needs 2–5 parts and an industry.
  const comboPricing = useMemo(() => {
    if (!isCombo) return null;
    try {
      return resolveCustomComboPricing({ deliverableId, industryCategory: industryCategory || null, comboParts });
    } catch {
      return null;
    }
  }, [isCombo, deliverableId, industryCategory, comboParts]);
  const comboQuoteKey = comboPricing ? `${comboPricing.industrySlug}|${comboPricing.partBaseIds.join(',')}` : '';

  // Expert packages are priced for the buyer's company country (same rule as checkout); the Care plan is flat.
  const buyerCountry = normalizeCountryCode(b2bBuyer.buyer.country);
  const flatPrice = isGlobalPricePackage(deliverableId);
  const countryGroup = getCountryPriceGroup(buyerCountry);
  // A base package bought for a chosen industry costs the same as that industry SKU (same rule as checkout).
  const industrySku =
    !isCombo && industryCategory && !parseIndustryPackageId(deliverableId)
      ? getDeliverable(buildIndustryPackageId(deliverableId, industryCategory))
      : undefined;
  const pricedDeliverable = industrySku?.anchorEur && industrySku.anchorEur > 0 ? industrySku : deliverable;
  const localListPriceEur = isCombo
    ? (comboPricing?.lineItems.reduce((sum, l) => sum + applyCountryPriceIndex(l.listPriceEur, buyerCountry), 0) ?? 0)
    : applyPackagePriceFloor(
        deliverableId,
        applyCountryPriceIndex(
          pricedDeliverable?.anchorEur && pricedDeliverable.anchorEur > 0
            ? pricedDeliverable.anchorEur
            : getPublicListPriceEur(parseIndustryPackageId(deliverableId)?.baseId ?? deliverableId),
          flatPrice ? null : buyerCountry,
        ),
      );
  // Care tiers are flat: the same monthly price in every country, as the API returns them.
  const careTiers = packageContext?.optionalMaintenanceTiers ?? null;
  // The web phase/anchor env can drift from the API's; the server quote is what checkout will charge.
  const listPriceEur = serverPrice?.listPriceEur ?? localListPriceEur;
  const chargePriceEur =
    serverPrice?.chargeEur ??
    (flatPrice ? localListPriceEur : introDisplayPriceEur(localListPriceEur, introPromo, packagePriceFloorEur(deliverableId)));
  const comboIncomplete = isCombo && !comboPricing;

  useEffect(() => {
    let cancelled = false;
    setServerPrice(null);
    if (!deliverableId) return;
    if (isCombo && !comboQuoteKey) return;
    const [comboIndustry, comboPartList] = comboQuoteKey.split('|');
    (async () => {
      const quote = await fetchDeliverablePriceQuote(
        deliverableId,
        isCombo
          ? { comboParts: comboPartList.split(','), industryCategory: comboIndustry }
          : { industryCategory: industryCategory || null },
        buyerCountry,
      );
      if (!cancelled) setServerPrice(quote);
    })();
    return () => {
      cancelled = true;
    };
  }, [deliverableId, isCombo, comboQuoteKey, industryCategory, buyerCountry]);

  useEffect(() => {
    setCheckout(null);
    setSent(false);
  }, [deliverableId, industryCategory, verticalSlug, comboQuoteKey]);

  useEffect(() => {
    if (!industryCategory || !deliverableId) {
      setPackageContext(null);
      setMaintenanceTierId('');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const qs = new URLSearchParams({ deliverableId, industryCategory });
        const res = await fetch(`/api/atina/billing/package-context?${qs.toString()}`);
        const json = (await res.json()) as { ok?: boolean; data?: PackageIndustryContext };
        if (!cancelled && json.ok && json.data?.primaryProblem) {
          setPackageContext(json.data);
          setMaintenanceTierId('');
        } else if (!cancelled) {
          setPackageContext(null);
        }
      } catch {
        if (!cancelled) setPackageContext(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deliverableId, industryCategory]);

  const startCheckout = useCallback(async () => {
    if (!checkoutAllowed) {
      setError('This package is currently available by request — use “Ask before buying” or Contact and our team will set it up for you.');
      return;
    }
    if (industryMissing) {
      setError('Choose your industry first — the delivered content is written for it.');
      return;
    }
    if (isCombo && !comboPricing) {
      setError(`Pick ${COMBO_MIN_PARTS}–${COMBO_MAX_PARTS} packages and your industry to price the combo.`);
      return;
    }
    const buyer = buyerPayload();
    if (!buyer) return;
    let seoAudit = {};
    if (seoIntakeNeeded) {
      const seo = buildSeoAuditPayload(seoSiteText, seoCompetitorText);
      if (!seo.ok) {
        setError(seo.error);
        return;
      }
      seoAudit = seo.payload;
    }
    let accessibilityAudit = {};
    if (a11yIntakeNeeded) {
      const a11y = buildAccessibilityAuditPayload(a11ySiteText);
      if (!a11y.ok) {
        setError(a11y.error);
        return;
      }
      accessibilityAudit = a11y.payload;
    }
    let localGrowth = {};
    if (localGrowthIntakeNeeded) {
      const local = buildLocalGrowthPayload(localBusinessText, localCityText, localSiteText, localPhraseText);
      if (!local.ok) {
        setError(local.error);
        return;
      }
      localGrowth = local.payload;
    }
    const comboBody = comboPricing
      ? { comboParts: comboPricing.partBaseIds, industryCategory: comboPricing.industrySlug }
      : {};
    setLoading(true);
    setError(null);
    try {
      const res = subscribe
        ? await csrfFetch('/api/atina/payments/paypal/subscriptions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deliverableId, industryCategory: industryCategory || undefined, ...buyer, ...localGrowth }),
          })
        : await csrfFetch(CHECKOUT_ENDPOINTS[method], { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deliverableId,
          industryCategory: industryCategory || undefined,
          ...comboBody,
          ...(method === 'manual' ? { paymentProvider: 'manual' } : {}),
          ...(maintenanceTierId ? { maintenanceTierId } : {}),
          ...buyer,
          ...seoAudit,
          ...accessibilityAudit,
          ...localGrowth,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: ManualCheckout & { url?: string | null; approveUrl?: string | null };
        error?: string;
        detail?: string;
      };
      const human = json.detail && /\s/.test(json.detail) ? json.detail : null;
      if (method !== 'manual') {
        const redirect = method === 'stripe' ? json.data?.url : json.data?.approveUrl;
        if (!res.ok || !json.ok || !redirect) {
          throw new Error(
            buyerErrorMessage(json.error) ??
              human ??
              (method === 'stripe'
                ? 'Card checkout is unavailable right now. Try again or contact us.'
                : 'PayPal checkout is unavailable right now. Try again or pay by bank transfer.'),
          );
        }
        window.location.href = redirect;
        return;
      }
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(
          buyerErrorMessage(json.error) ??
            human ??
            'We couldn\u2019t create your payment instructions right now. Please try again shortly.',
        );
      }
      setCheckout(json.data);
    } catch (err) {
      setError(
        err instanceof Error && /\s/.test(err.message)
          ? err.message
          : 'We couldn\u2019t create your payment instructions right now. Please try again shortly.',
      );
    } finally {
      setLoading(false);
    }
  }, [
    deliverableId,
    industryCategory,
    industryMissing,
    checkoutAllowed,
    isCombo,
    comboPricing,
    method,
    subscribe,
    maintenanceTierId,
    buyerPayload,
    seoIntakeNeeded,
    seoSiteText,
    seoCompetitorText,
    a11yIntakeNeeded,
    a11ySiteText,
    localGrowthIntakeNeeded,
    localBusinessText,
    localCityText,
    localSiteText,
    localPhraseText,
  ]);

  const markSent = useCallback(async () => {
    if (!checkout?.paymentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await csrfFetch(`/api/atina/payments/manual/mark-sent/${checkout.paymentId}`, { method: 'POST',
      });
      const json = (await res.json()) as { ok?: boolean; detail?: string; error?: string };
      if (!res.ok || !json.ok) {
        const human = json.detail && /\s/.test(json.detail) ? json.detail : null;
        throw new Error(human ?? 'We couldn\u2019t record your payment just now. Please try again shortly.');
      }
      setSent(true);
    } catch (err) {
      setError(
        err instanceof Error && /\s/.test(err.message)
          ? err.message
          : 'We couldn\u2019t record your payment just now. Please try again shortly.',
      );
    } finally {
      setLoading(false);
    }
  }, [checkout?.paymentId]);

  if (!deliverable || (!isCombo && listPriceEur <= 0)) return null;

  return (
    <motion.div className="mt-4 space-y-4">
      <p className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-200">
        You&apos;re buying a deliverable the platform produces — scope is listed below. Not platform access.
        {isLeanProdMode() && (
          <span className="mt-1 block text-amber-200/90">
            Some packages are currently available by request — use “Ask before buying” and our team will set them up for you.
          </span>
        )}
      </p>

      <label className="block text-sm">
        <span className="text-slate-400">Deliverable</span>
        <select
          className={CHECKOUT_SELECT_CLASS}
          value={deliverableId}
          onChange={(e) => setDeliverableId(e.target.value)}
          disabled={disabled || loading}
        >
          {catalogOrdered.map((d) => {
            const ok = canCheckoutPackage(d.id);
            return (
              <option key={d.id} value={d.id}>
                {deliverableLabel(d)}
                {!ok ? ' (not open yet)' : ''}
              </option>
            );
          })}
        </select>
      </label>

      {clientOffer && (
        <div className="rounded-lg border border-white/10 bg-black/20 p-3 text-sm text-slate-400">
          <p className="font-medium text-emerald-300">{clientOffer.promise}</p>
          <p className="mt-1 text-xs leading-relaxed">{clientOffer.summary}</p>
          <ul className="mt-2 space-y-1 text-xs">
            {clientOffer.youGet.map((line) => (
              <li key={line}>✓ {line}</li>
            ))}
          </ul>
          {clientOffer.notIncluded.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-slate-500">
              {clientOffer.notIncluded.map((line) => (
                <li key={line}>✕ {line}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-slate-500">{clientOffer.when}</p>
        </div>
      )}

      <IndustryCategorySelect
        value={industryCategory}
        onChange={setIndustryCategory}
        className="rounded-xl border border-white/5 bg-white/[0.02] p-3"
        label="Your industry (required)"
        emptyLabel="Choose your industry…"
      />
      {industryMissing && (
        <p className="text-xs text-amber-200/90" data-testid="industry-required-hint">
          Choose your industry to continue — the package content is written for it.
        </p>
      )}

      {isCombo && (
        <fieldset className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3 text-sm">
          <legend className="px-1 text-xs font-medium text-slate-300">
            Pick {COMBO_MIN_PARTS}–{COMBO_MAX_PARTS} packages to combine ({comboParts.length} selected)
          </legend>
          {!industryCategory && !parsedIndustry && (
            <p className="text-xs text-amber-200/90">Choose your industry above — combo parts are priced per industry.</p>
          )}
          <div className="grid gap-1 sm:grid-cols-2">
            {listComboPartOptions().map((part) => {
              const checked = comboParts.includes(part.id);
              const full = !checked && comboParts.length >= COMBO_MAX_PARTS;
              const line = comboPricing?.lineItems.find((l) => parseIndustryPackageId(l.deliverableId)?.baseId === part.id);
              return (
                <label
                  key={part.id}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1 ${full ? 'opacity-40' : 'hover:bg-white/5'}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled || loading || full}
                    onChange={() =>
                      setComboParts((prev) =>
                        prev.includes(part.id) ? prev.filter((id) => id !== part.id) : [...prev, part.id],
                      )
                    }
                  />
                  <span className="text-slate-200">{part.name}</span>
                  {line ? <span className="ml-auto text-xs text-slate-400">{formatEur(line.listPriceEur)}</span> : null}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {packageContext && industryCategory && (
        <div className="rounded-lg border border-white/10 bg-black/25 p-3 text-sm text-slate-300">
          <p className="text-xs font-medium uppercase tracking-wide text-violet-300/90">
            Problem → solution for your industry
            {packageContext.recommendedForIndustry ? (
              <span className="ml-2 text-emerald-400">Recommended</span>
            ) : null}
          </p>
          <p className="mt-2 font-medium text-white">{packageContext.primaryProblem}</p>
          <ul className="mt-2 space-y-1 text-xs text-slate-400">
            {packageContext.secondaryProblems.map((p) => (
              <li key={p}>• {p}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-emerald-200/90">Outcome: {packageContext.businessOutcome}</p>
          {packageContext.industrySolutionPitch ? (
            <p className="mt-2 text-xs text-slate-400">{packageContext.industrySolutionPitch}</p>
          ) : null}
          {packageContext.maintenanceIncludedInPrice ? (
            <p className="mt-2 text-xs text-amber-200/90">
              Maintenance, monitoring, and support are included in this monthly subscription — no separate Care
              plan is needed.
            </p>
          ) : careTiers && careTiers.length > 0 ? (
            <div className="mt-3 space-y-2">
              <p className="text-xs text-slate-400">Optional Care plan after delivery (cancel any month):</p>
              <select
                className={CHECKOUT_SELECT_CLASS}
                value={maintenanceTierId}
                onChange={(e) => setMaintenanceTierId(e.target.value)}
                disabled={disabled || loading}
              >
                <option value="">No Care plan</option>
                {careTiers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {`${t.label} — ${formatEur(t.monthlyEur)}/mo (response target ${t.slaHours}h${
                      t.changeHoursPerMonth ? `, ${t.changeHoursPerMonth}h of changes a month` : ''
                    })`}
                  </option>
                ))}
              </select>
              {maintenanceTierId ? (
                <ul className="space-y-1 text-xs text-slate-500">
                  {careTiers
                    .find((t) => t.id === maintenanceTierId)
                    ?.includes.map((line) => (
                      <li key={line}>✓ {line}</li>
                    ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {seoIntakeNeeded && (
        <div className="space-y-3 rounded-xl border border-white/5 bg-white/[0.02] p-3 text-sm">
          <label className="block">
            <span className="text-slate-400">Website to audit (required)</span>
            <input
              type="url"
              inputMode="url"
              autoComplete="url"
              className={CHECKOUT_SELECT_CLASS}
              placeholder="https://yourcompany.com"
              value={seoSiteText}
              onChange={(e) => setSeoSiteText(e.target.value)}
              disabled={disabled || loading}
              maxLength={300}
              data-testid="seo-site-url"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">Competitor websites (optional, up to {SEO_MAX_COMPETITORS}, one per line)</span>
            <textarea
              className={`${CHECKOUT_SELECT_CLASS} min-h-[4.5rem]`}
              placeholder={'https://competitor-one.com\nhttps://competitor-two.com'}
              value={seoCompetitorText}
              onChange={(e) => setSeoCompetitorText(e.target.value)}
              disabled={disabled || loading}
              data-testid="seo-competitor-urls"
            />
          </label>
          <p className="text-xs text-slate-500">
            After payment we crawl this site, measure its speed on mobile and compare it with these competitors. The report
            shows each number with the date it was measured.
          </p>
        </div>
      )}

      {a11yIntakeNeeded && (
        <div className="space-y-3 rounded-xl border border-white/5 bg-white/[0.02] p-3 text-sm">
          <label className="block">
            <span className="text-slate-400">Website to test for accessibility (required)</span>
            <input
              type="url"
              inputMode="url"
              autoComplete="url"
              className={CHECKOUT_SELECT_CLASS}
              placeholder="https://yourcompany.com"
              value={a11ySiteText}
              onChange={(e) => setA11ySiteText(e.target.value)}
              disabled={disabled || loading}
              maxLength={300}
              data-testid="accessibility-site-url"
            />
          </label>
          <p className="text-xs text-slate-500">
            After payment we check up to 20 public pages of this site against WCAG 2.2 AA and run a browser test on key
            pages. Pages behind a login are not tested.
          </p>
        </div>
      )}

      {localGrowthIntakeNeeded && (
        <div className="space-y-3 rounded-xl border border-white/5 bg-white/[0.02] p-3 text-sm">
          <label className="block">
            <span className="text-slate-400">Business name as shown on Google (required)</span>
            <input
              type="text"
              autoComplete="organization"
              className={CHECKOUT_SELECT_CLASS}
              placeholder="Your business name"
              value={localBusinessText}
              onChange={(e) => setLocalBusinessText(e.target.value)}
              disabled={disabled || loading}
              maxLength={120}
              data-testid="local-business-name"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">City or area where your customers are (required)</span>
            <input
              type="text"
              autoComplete="address-level2"
              className={CHECKOUT_SELECT_CLASS}
              placeholder="Berlin"
              value={localCityText}
              onChange={(e) => setLocalCityText(e.target.value)}
              disabled={disabled || loading}
              maxLength={80}
              data-testid="local-city"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">Website (optional)</span>
            <input
              type="url"
              inputMode="url"
              autoComplete="url"
              className={CHECKOUT_SELECT_CLASS}
              placeholder="https://yourcompany.com"
              value={localSiteText}
              onChange={(e) => setLocalSiteText(e.target.value)}
              disabled={disabled || loading}
              maxLength={300}
              data-testid="local-site-url"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">
              Phrases customers search for (optional, up to {LOCAL_GROWTH_MAX_PHRASES}, one per line)
            </span>
            <textarea
              className={`${CHECKOUT_SELECT_CLASS} min-h-[4.5rem]`}
              placeholder={'emergency plumber\nboiler repair'}
              value={localPhraseText}
              onChange={(e) => setLocalPhraseText(e.target.value)}
              disabled={disabled || loading}
              data-testid="local-search-phrases"
            />
          </label>
          <p className="text-xs text-slate-500">
            After each monthly payment we look up your Google profile and check where you appear on Google Maps for these
            phrases in your city. Without phrases we use the most common searches for your industry. You publish the posts
            and ask for reviews; we never log into your Google profile.
          </p>
        </div>
      )}

      <B2bBuyerFields
        form={b2bBuyer}
        disabled={disabled || loading}
        hint="Printed on your proforma and invoice."
      />

      <div
        className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-sm text-emerald-100"
        data-testid="package-payment-method"
      >
        <span className="text-slate-400">Payment method: </span>
        {selectableMethods.length > 1 ? (
          <span className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-label="Payment method">
            {selectableMethods.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={method === id}
                data-testid={`payment-method-${id}`}
                className={`rounded-md border px-3 py-1 text-sm transition ${
                  method === id
                    ? 'border-emerald-400 bg-emerald-500/20 font-medium text-white'
                    : 'border-slate-600 text-slate-300 hover:border-slate-400'
                }`}
                onClick={() => setChosenMethod(id)}
                disabled={disabled || loading}
              >
                {PAYMENT_METHOD_LABELS[id]}
              </button>
            ))}
          </span>
        ) : (
          <span className="font-medium text-white">{PAYMENT_METHOD_LABELS[method]}</span>
        )}
        <span className="mt-1 block text-xs text-emerald-200/80">
          {PAYMENT_METHOD_HINTS[method]}
          {method === 'paypal' && methods.paypalMode === 'sandbox' ? ' PayPal SANDBOX — test accounts only.' : ''}
        </span>
        {paypalBlockedByCountry && (
          <span className="mt-1 block text-xs text-slate-400" data-testid="paypal-country-note">
            {PAYPAL_COUNTRY_NOTE}
          </span>
        )}
        {renewalPlan && (
          <label className="mt-2 flex items-start gap-2 text-xs text-emerald-100" data-testid="paypal-auto-renew">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={autoRenew}
              onChange={(e) => setAutoRenew(e.target.checked)}
              disabled={disabled || loading}
            />
            <span>
              Renew automatically every month with PayPal — cancel any time in Billing. Each paid month is invoiced and
              delivered; renewals are charged at the regular list price. Leave unticked to pay one month at a time.
            </span>
          </label>
        )}
      </div>

      <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-3 text-sm">
        {comboIncomplete ? (
          <span className="text-slate-300">
            Pick {COMBO_MIN_PARTS}–{COMBO_MAX_PARTS} packages and your industry to see the combo total.
          </span>
        ) : introPromo?.active && chargePriceEur < listPriceEur ? (
          <>
            <span className="text-xs font-semibold uppercase tracking-wide text-amber-200/90">
              First {introPromo.maxSlots} clients only
            </span>
            <span className="mt-1 block">
              <span className="text-slate-400">You pay now: </span>
              <span className="text-xl font-bold text-white">{formatEur(chargePriceEur)}</span>
              <span className="ml-2 text-sm text-slate-500 line-through">{formatEur(listPriceEur)}</span>
            </span>
            <span className="mt-1 block text-xs text-emerald-200/90">
              After the first {introPromo.maxSlots} paying clients, price returns to regular{' '}
              <span className="font-semibold text-white">{formatEur(listPriceEur)}</span>
              {formatBillingLabel(deliverable.billing) ? ` ${formatBillingLabel(deliverable.billing)}` : ''}.{' '}
              {introPromo.remaining} of {introPromo.maxSlots} intro slots left (-{introPromo.discountPct}%).
            </span>
          </>
        ) : (
          <>
            <span className="text-slate-400">Regular list price: </span>
            <span className="text-xl font-bold text-white">{formatEur(listPriceEur)}</span>
          </>
        )}
        {!comboIncomplete && !(introPromo?.active && chargePriceEur < listPriceEur) ? (
          <span className="text-slate-500"> {formatBillingLabel(deliverable.billing)}</span>
        ) : null}
        <span className="mt-1 block text-xs text-slate-500">
          {clientOffer?.when ?? 'After payment confirmation'}
        </span>
        {countryGroup && !comboIncomplete ? (
          <span className="mt-1 block text-xs text-emerald-200/80">
            {countryGroup.label} pricing ({Math.round(countryGroup.index * 100)}% of the EU/US list price), based on
            your company country. The same amount goes on your invoice.
          </span>
        ) : null}
        {maintenanceTierId && careTiers ? (
          <span className="mt-1 block text-xs text-amber-200/80">
            + Care plan{' '}
            {formatEur(careTiers.find((t) => t.id === maintenanceTierId)?.monthlyEur ?? 0)}
            /mo —{' '}
            {method === 'stripe'
              ? 'Stripe subscription line item at checkout (starts after delivery payment)'
              : careRenewsByPayPal
                ? 'not charged now; after this order, start its monthly PayPal payment in Billing (renews until you cancel)'
                : 'recorded with your order; invoiced monthly after delivery'}
          </span>
        ) : null}
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary text-sm disabled:opacity-50"
          onClick={startCheckout}
          disabled={disabled || loading || !checkoutAllowed || industryMissing || comboIncomplete}
        >
          {loading
            ? method === 'manual'
              ? 'Generating…'
              : 'Redirecting…'
            : checkoutAllowed
              ? method === 'stripe'
                ? 'Pay with card'
                : method === 'paypal'
                  ? subscribe
                    ? 'Subscribe with PayPal'
                    : 'Pay with PayPal'
                  : 'Generate payment instructions'
              : 'Available on request'}
        </button>
        <Link
          href={`/contact?service=${encodeURIComponent(deliverableId)}${industryCategory ? `&category=${encodeURIComponent(industryCategory)}` : ''}`}
          className="btn-glass text-sm"
        >
          Ask before buying
        </Link>
        <Link href="/pricing" className="btn-glass text-sm">
          All pricing
        </Link>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      {checkout && (
        <motion.div
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm text-slate-200"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <p className="font-medium text-white">Instructions — {deliverableLabel(deliverable)}</p>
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
              I&apos;ve sent the payment
            </button>
          ) : (
            <p className="mt-4 text-emerald-300">Thanks — delivery is confirmed after admin reviews the payment.</p>
          )}
        </motion.div>
      )}
    </motion.div>
  );
}
