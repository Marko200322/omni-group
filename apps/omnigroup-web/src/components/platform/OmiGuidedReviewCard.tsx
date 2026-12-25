'use client';

import Link from 'next/link';
import { formatEur } from '@/lib/category-pricing';
import { buildDashboardQuoteHref, buildLoginNextForQuote } from '@/lib/checkout-navigation';

export type OmiGuidedReviewLine = {
  deliverableId: string;
  name: string;
  industrySlug?: string;
  listPriceEur: number;
  chargeEur: number;
  includes: string[];
  notIncluded: string[];
};

export type OmiGuidedBillingDisclosure = {
  invoiceCount: number;
  summary: string;
  multiIndustry?: boolean;
  noBundleDiscount?: boolean;
};

export type OmiGuidedReviewCardData = {
  lines: OmiGuidedReviewLine[];
  totalListEur: number;
  totalChargeEur: number;
  currency: 'EUR';
  usesComboSku?: boolean;
  comboDeliverableId?: string;
  comboParts?: string[];
  requestedPackageCount?: number;
  billingDisclosure?: OmiGuidedBillingDisclosure;
};

type Props = {
  card: OmiGuidedReviewCardData;
  audience: 'public' | 'portal';
  phase?: string;
};

export function OmiGuidedReviewCard({ card, audience, phase }: Props) {
  const primary = card.lines[0];
  const checkoutParams = primary
    ? {
        service: card.comboDeliverableId ?? primary.deliverableId,
        category: primary.industrySlug,
      }
    : null;

  return (
    <div className="mt-3 rounded-xl border border-violet-500/35 bg-violet-950/40 p-3 text-sm text-violet-50">
      <p className="font-medium text-violet-100">Review before payment</p>
      <p className="mt-1 text-xs text-violet-200/80">
        {card.lines.length} package(s) — total is the sum of server checkout prices; no invented bundle discount.
      </p>
      {card.billingDisclosure?.summary ? (
        <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-950/30 p-2 text-xs text-amber-100">
          {card.billingDisclosure.summary}
        </p>
      ) : null}
      <ul className="mt-3 max-h-52 space-y-2 overflow-y-auto pr-1">
        {card.lines.map((line, index) => (
          <li key={`${line.deliverableId}-${index}`} className="rounded-lg bg-black/25 p-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">
                {index + 1}. {line.name}
              </span>
              <span>{formatEur(line.chargeEur)}</span>
            </div>
            <p className="text-[11px] text-violet-300/70">{line.deliverableId}</p>
            {line.industrySlug ? (
              <p className="text-xs text-violet-300/70">Industry: {line.industrySlug}</p>
            ) : null}
            {line.includes.length ? (
              <p className="mt-1 text-xs text-emerald-200/90">
                You get: {line.includes.slice(0, 3).join(' · ')}
              </p>
            ) : null}
            {line.notIncluded.length ? (
              <p className="mt-1 text-xs text-amber-200/80">
                Not included: {line.notIncluded.slice(0, 3).join(' · ')}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-base font-semibold text-white">
        Total: {formatEur(card.totalChargeEur)} {card.currency}
        {card.usesComboSku ? ' (custom-combo when catalog supports it)' : ''}
      </p>
      {checkoutParams ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href={
              audience === 'portal'
                ? buildDashboardQuoteHref(checkoutParams)
                : buildLoginNextForQuote(checkoutParams)
            }
            className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
          >
            Open checkout workspace
          </Link>
        </div>
      ) : null}
      {phase === 'await_confirm' ? (
        <p className="mt-2 text-xs text-amber-100">
          Read the billing note above, then reply <strong>yes</strong> in chat to create the invoice(s), or{' '}
          <strong>no</strong> to cancel.
        </p>
      ) : null}
    </div>
  );
}