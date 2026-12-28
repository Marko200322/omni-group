'use client';

import { formatPlanMoney, getCheckoutPlanPrice } from '@/lib/saas-plans';
import { foundingDiscountedAmount } from '@/lib/founding-client-promo';
import { isRegulatedIndustryCategory } from '@/lib/regulated-founding-partner';
import { useFoundingPromoStatus } from '@/hooks/useFoundingPromoStatus';

type Props = {
  industryCategory?: string;
  currency?: 'EUR' | 'USD';
};

export function FoundingClientPromoBanner({ industryCategory, currency = 'USD' }: Props) {
  const { status } = useFoundingPromoStatus();
  // The banner quotes founding prices, so it waits for the server's promo status instead of the build flag.
  if (!status?.enabled) return null;

  const { maxSlots, lockMonths, discountPct, remaining } = status;
  const soldOut = !status.active;
  const regulated = Boolean(industryCategory && isRegulatedIndustryCategory(industryCategory));
  const list = getCheckoutPlanPrice('pro', 'monthly', currency);
  const founding = foundingDiscountedAmount(list, discountPct);

  return (
    <section
      id="founding-client-promo"
      className="mt-8 rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/10 to-violet-500/5 p-5 md:p-6"
      aria-label="Founding client promotion"
    >
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-emerald-300">
        SaaS founding promo (subscriptions only)
      </p>
      {regulated ? (
        <p className="mt-2 text-sm text-slate-300">
          Subscription founding discount applies to non-regulated industries. Your category uses{' '}
          <strong className="text-white">regulated founding partner</strong> pricing below.
        </p>
      ) : soldOut ? (
        <>
          <p className="mt-2 font-display text-xl font-bold text-white">Founding slots are full</p>
          <p className="mt-1 text-sm text-slate-400">
            Checkout now uses the published list: Launch, Growth, and Scale.
          </p>
        </>
      ) : (
        <>
          <p className="mt-2 font-display text-xl font-bold text-white">
            {discountPct}% off for the first {lockMonths} months
          </p>
          <p className="mt-1 text-sm text-slate-300">
            Applies to platform subscriptions only (Launch / Growth / Scale) — not to expert packages below. Growth is{' '}
            {formatPlanMoney(founding, currency)}/mo for {lockMonths} months, then the list{' '}
            {formatPlanMoney(list, currency)}/mo. Same for Launch and Scale. Yearly is {discountPct}% off the first
            year, then list. Separate from the package intro (-18%) promo.
          </p>
          <p className="mt-2 text-sm text-emerald-200/90">
            {typeof remaining === 'number'
              ? `${remaining} of ${maxSlots} founding slots left.`
              : `${maxSlots} founding slots total.`}
          </p>
        </>
      )}
    </section>
  );
}
