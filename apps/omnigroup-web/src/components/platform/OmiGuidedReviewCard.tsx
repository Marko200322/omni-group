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

export type OmiGuidedReviewCardData = {
  lines: OmiGuidedReviewLine[];
  totalListEur: number;
  totalChargeEur: number;
  currency: 'EUR';
  usesComboSku?: boolean;
  comboDeliverableId?: string;
  comboParts?: string[];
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
        Omi assembled this from the live catalog — nothing is charged until you confirm in chat or complete checkout.
      </p>
      <ul className="mt-3 space-y-2">
        {card.lines.map((line) => (
          <li key={line.deliverableId} className="rounded-lg bg-black/25 p-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{line.name}</span>
              <span>{formatEur(line.chargeEur)}</span>
            </div>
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
        {card.usesComboSku ? ' (combo sum from server)' : ''}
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
          <Link
            href={`/products#offer-${primary?.deliverableId.split('__')[0] ?? primary?.deliverableId}`}
            className="rounded-lg border border-violet-400/40 px-3 py-1.5 text-xs text-violet-100 hover:bg-violet-900/50"
          >
            View on catalog
          </Link>
        </div>
      ) : null}
      {phase === 'await_confirm' ? (
        <p className="mt-2 text-xs text-amber-100">
          Reply <strong>yes</strong> in chat to issue checkout, or <strong>no</strong> to cancel.
        </p>
      ) : null}
    </div>
  );
}