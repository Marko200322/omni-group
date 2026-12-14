'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, X } from 'lucide-react';
import { publicOfferWhen, type ClientOffer } from '@/lib/client-offers';
import { formatEur } from '@/lib/category-pricing';
import { useReducedMotion } from '@/lib/use-reduced-motion';

function badgeClass(tone: ClientOffer['availability']['badgeTone']): string {
  switch (tone) {
    case 'available':
      return 'border border-emerald-300/30 bg-emerald-300/10 text-emerald-200';
    case 'upcoming':
      return 'border border-amber-300/30 bg-amber-300/10 text-amber-100';
    default:
      return 'border border-white/15 bg-white/[0.04] text-[#e7e8ea]/80';
  }
}

type Props = {
  offer: ClientOffer;
  /** Highlight / scroll target id */
  id?: string;
  compact?: boolean;
};

const primaryActionClass =
  'block rounded-md bg-[#e7e8ea] px-4 py-2.5 text-center text-sm font-medium text-[#101216] transition-colors duration-200 hover:bg-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 motion-reduce:transition-none';

const secondaryActionClass =
  'block rounded-md border border-white/15 bg-transparent px-4 py-2.5 text-center text-sm font-medium text-[#e7e8ea] transition-colors duration-200 hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 motion-reduce:transition-none';

export function OfferCard({ offer, id, compact }: Props) {
  const [open, setOpen] = useState(false);
  const reducedMotion = useReducedMotion();
  const ready = offer.saleStatus === 'READY_TO_BUY';
  const quoteOnly = offer.saleStatus === 'REQUEST_QUOTE';
  const when = publicOfferWhen(offer.when, offer.saleStatus, offer.billing);
  const priceSuffix =
    offer.billing === 'monthly' ? '/ mo' : offer.billing === 'yearly' ? '/ yr' : ' once';
  const domId = !id ? `offer-${offer.id}` : id.startsWith('offer-') ? id : `offer-${id}`;

  return (
    <article
      id={domId}
      className="flex h-full flex-col rounded-lg border border-white/10 bg-[#101216] p-6 text-[#e7e8ea] transition-[border-color,transform] duration-200 ease-out hover:border-cyan-300 motion-safe:hover:-translate-y-1 motion-reduce:transition-none"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-cyan-300">{offer.categoryLabel}</p>
        <div className="flex flex-wrap justify-end gap-1.5">
          {offer.industryRecommended && (
            <span className="rounded-sm border border-cyan-300/40 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-cyan-300">
              Top for your industry
            </span>
          )}
          <span
            className={`rounded-sm px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${badgeClass(offer.availability.badgeTone)}`}
          >
            {offer.availability.badge}
          </span>
          <span className="rounded-sm border border-white/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#e7e8ea]/70">
            {offer.automationLevel === 'AUTOMATED'
              ? 'Automated'
              : offer.automationLevel === 'HUMAN_DELIVERY'
                ? 'Human delivery'
                : 'Partly automated'}
          </span>
        </div>
      </div>

      <h3 className="mt-4 font-display text-xl font-semibold tracking-tight text-[#e7e8ea]">{offer.name}</h3>
      <p className="mt-1.5 text-sm font-medium text-[#e7e8ea]">{offer.promise}</p>
      {offer.bestFor ? (
        <p className="mt-2 text-sm text-[#e7e8ea]/75">
          <span className="font-medium text-[#e7e8ea]">Best for:</span> {offer.bestFor}
        </p>
      ) : null}
      <p className="mt-3 text-sm leading-relaxed text-[#e7e8ea]/70">{offer.summary}</p>
      {quoteOnly ? (
        <p className="mt-3 border-l-2 border-cyan-300 bg-white/[0.03] px-3 py-2 text-sm leading-relaxed text-[#e7e8ea]">
          Sold via quote. Tell us the scope and we send a written proposal — there is no self-serve Buy now for this
          package.
        </p>
      ) : !ready ? (
        <p className="mt-3 border-l-2 border-amber-300/80 bg-amber-300/[0.06] px-3 py-2 text-sm leading-relaxed text-amber-100">
          Currently under construction. This package is not for sale yet — contact us if you want early access and we
          will notify you when checkout opens.
        </p>
      ) : null}

      {!compact && offer.solvesProblems?.length > 0 && (
        <div className="mt-5 space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#e7e8ea]/45">
            Problems this package attacks
          </p>
          <ul className="space-y-1.5">
            {offer.solvesProblems.slice(0, 6).map((line) => (
              <li key={line} className="flex gap-2 text-sm text-[#e7e8ea]/80">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!compact && (
        <div className="mt-5 space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#e7e8ea]/45">You get</p>
          <ul className="space-y-1.5">
            {offer.youGet.map((line) => (
              <li key={line} className="flex gap-2 text-sm text-[#e7e8ea]/80">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-4 text-xs text-[#e7e8ea]/55">{when}</p>
      <p className="mt-1 text-xs text-[#e7e8ea]/55">{offer.deliveryLabel}</p>
      {offer.prePurchaseWarning ? (
        <p className="mt-2 border-l-2 border-amber-300/80 bg-amber-300/[0.06] px-3 py-2 text-xs leading-relaxed text-amber-100">
          {offer.prePurchaseWarning}
        </p>
      ) : null}

      <div className="mt-auto border-t border-white/10 pt-5">
        <p>
          <span className="font-display text-3xl font-semibold tracking-tight text-[#e7e8ea] tabular-nums">
            {formatEur(offer.priceEur)}
          </span>
          <span className="text-sm text-[#e7e8ea]/55">{priceSuffix}</span>
          <span className="mt-1 block text-xs leading-relaxed text-[#e7e8ea]/50">
            Regular list price. First 50 package clients get -18% at package checkout while slots last — then this full
            price (separate from SaaS founding promo).
          </span>
        </p>

        <div className="mt-4 flex flex-col gap-2">
          {ready ? (
            <Link href={offer.buyHref} className={primaryActionClass}>
              Buy now
            </Link>
          ) : (
            <Link href={offer.contactHref} className={primaryActionClass}>
              {quoteOnly ? 'Request a quote' : 'Notify me when ready'}
            </Link>
          )}
          {ready && (
            <Link href={offer.contactHref} className={secondaryActionClass}>
              Ask a question
            </Link>
          )}
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-3 inline-flex items-center gap-1 text-left text-sm text-cyan-300 transition-colors duration-200 hover:text-[#e7e8ea] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 motion-reduce:transition-none"
          aria-expanded={open}
        >
          {open ? 'Show less' : 'Read more'}
          <ChevronDown className={`h-4 w-4 transition motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              initial={reducedMotion ? false : { height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={reducedMotion ? { height: 'auto', opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.2, ease: 'easeOut' }}
              className="overflow-hidden"
            >
              <div className="mt-3 space-y-3 border-t border-white/10 pt-3 text-sm leading-relaxed text-[#e7e8ea]/70">
                <p>{offer.readMore}</p>
                {offer.notIncluded.length > 0 && (
                  <div>
                    <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.14em] text-amber-100/80">
                      Not included
                    </p>
                    <ul className="space-y-1">
                      {offer.notIncluded.map((line) => (
                        <li key={line} className="flex gap-2 text-[#e7e8ea]/55">
                          <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-200/80" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </article>
  );
}
