'use client';

import Link from 'next/link';
import { getPublicCatalogStats } from '@/lib/public-catalog';

type Props = {
  /** Compact strip under a section title */
  compact?: boolean;
  /** Extra CTA under the counts */
  ctaHref?: string;
  ctaLabel?: string;
};

/**
 * Catalog scale from the live public stats: capabilities, industries, sellable packages.
 */
export function PublicCatalogOverview({ compact, ctaHref = '/products', ctaLabel = 'Browse by industry' }: Props) {
  const s = getPublicCatalogStats();
  const packagesPerIndustry = s.basePackages;

  return (
    <div
      className={
        compact
          ? 'rounded-lg border border-white/10 bg-[#101216] px-4 py-4 text-[#e7e8ea]'
          : 'rounded-lg border border-white/10 bg-[#101216] px-5 py-5 text-[#e7e8ea] md:px-6 md:py-6'
      }
    >
      <dl className="grid grid-cols-1 gap-0 sm:grid-cols-3">
        <Stat value={String(s.basePackages)} label="Delivery capabilities" />
        <Stat value={String(s.industryGroups)} label="Industries" divided />
        <Stat value={s.sellablePackages.toLocaleString('en-US')} label="Industry packages" divided />
      </dl>

      <p className={`max-w-3xl leading-relaxed text-[#e7e8ea]/70 ${compact ? 'mt-3 text-xs' : 'mt-5 text-sm'}`}>
        Each industry gets the same {packagesPerIndustry} capabilities (setup, landing, website, audit, retainers,
        bundles, and more) — tailored problems and extras for that niche. Pick your industry to browse; we do not dump{' '}
        {s.sellablePackages.toLocaleString('en-US')} cards at once.
        {s.readyToBuyCount > 0 ? (
          <>
            {' '}
            <span className="text-emerald-200">
              {s.readyToBuyCount.toLocaleString('en-US')} marked Ready to buy
            </span>
            {s.comingSoonCount > 0
              ? `; ${s.comingSoonCount.toLocaleString('en-US')} still under construction.`
              : '.'}
          </>
        ) : null}
      </p>

      {!compact && (
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Link
            href={ctaHref}
            className="inline-flex rounded-md border border-white/15 px-4 py-2 text-sm font-medium text-[#e7e8ea] transition-colors duration-200 hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 motion-reduce:transition-none"
          >
            {ctaLabel}
          </Link>
          <Link
            href="/pricing"
            className="text-sm text-cyan-300 underline-offset-4 transition-colors duration-200 hover:text-[#e7e8ea] hover:underline motion-reduce:transition-none"
          >
            See prices &amp; intro offer
          </Link>
        </div>
      )}
    </div>
  );
}

function Stat({ value, label, divided }: { value: string; label: string; divided?: boolean }) {
  return (
    <div
      className={
        divided
          ? 'border-t border-white/10 pt-4 sm:border-l sm:border-t-0 sm:px-6 sm:pt-0'
          : 'sm:pr-6'
      }
    >
      <dt className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#e7e8ea]/45">{label}</dt>
      <dd className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#e7e8ea] tabular-nums">{value}</dd>
    </div>
  );
}
