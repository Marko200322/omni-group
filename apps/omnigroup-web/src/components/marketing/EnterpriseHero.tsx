'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRight, Building2, Globe2, Layers, Package } from 'lucide-react';
import { NetworkGlobe } from '@/components/marketing/NetworkGlobe';

const ICONS = {
  industries: Building2,
  packages: Package,
  capabilities: Layers,
  landings: Globe2,
} as const;

export type EnterpriseHeroStat = {
  label: string;
  value: string;
  icon: keyof typeof ICONS;
};

type Props = {
  lede: ReactNode;
  detail: ReactNode;
  priceNote: ReactNode;
  stats: EnterpriseHeroStat[];
};

const SKYLINE = [48, 78, 56, 112, 70, 140, 52, 96, 40, 124, 74, 88, 46, 150, 62, 100, 44, 82, 54, 118, 68, 42, 104, 58, 86, 50, 132, 76, 38, 92];

function CityHorizon() {
  const slot = 640 / SKYLINE.length;
  return (
    <svg viewBox="0 0 640 168" className="relative z-10 -mt-14 block h-24 w-full sm:-mt-16 sm:h-28" aria-hidden>
      <defs>
        <linearGradient id="enterprise-skyline" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#05070b" />
          <stop offset="40%" stopColor="#122433" />
          <stop offset="100%" stopColor="#2a536e" />
        </linearGradient>
      </defs>
      {SKYLINE.map((height, index) => {
        const width = slot * 0.62;
        const x = index * slot + (slot - width) / 2;
        const y = 160 - height;
        return (
          <g key={index}>
            <rect x={x} y={y} width={width} height={height + 8} rx="1" fill="url(#enterprise-skyline)" />
            {Array.from({ length: Math.max(2, Math.floor(height / 16)) }, (_, row) => (
              <rect
                key={row}
                x={x + width * 0.22}
                y={y + 6 + row * 12}
                width={Math.max(1.5, width * 0.16)}
                height="2.2"
                fill="#7ee0e6"
                opacity={index % 2 === 0 ? 0.75 : 0.35}
              />
            ))}
          </g>
        );
      })}
      <rect x="0" y="160" width="640" height="2" fill="#3ec6ff" opacity="0.55" />
    </svg>
  );
}

export function EnterpriseHero({ lede, detail, priceNote, stats }: Props) {
  return (
    <section className="relative overflow-hidden bg-[#05070b]">
      <div className="pointer-events-none absolute inset-0 mesh-grid opacity-50" />
      <div className="pointer-events-none absolute right-0 top-0 h-[80%] w-[58%] bg-[radial-gradient(circle_at_center,rgba(62,198,255,0.16),transparent_62%)]" />
      <div className="relative z-10 mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-2 px-4 pb-8 pt-10 sm:gap-6 sm:pt-14 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:pb-12 lg:pt-16">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#7ee0e6] sm:text-xs sm:tracking-[0.22em]">
            Global AI business ecosystem
          </p>
          <h1 className="mt-4 font-display font-extrabold tracking-tight">
            <span className="block text-[clamp(1.85rem,7.6vw,3.25rem)] leading-[0.95] tracking-[-0.03em] text-[#3ec6ff]">
              OMNI GROUP TECH
            </span>
            <span className="mt-3 block max-w-xl text-[clamp(1.35rem,3.2vw,2.55rem)] font-semibold leading-[1.15] text-[#e7eef3]">
              Powering the Next Generation of Business Intelligence
            </span>
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">{lede}</p>
          <p className="mt-2 max-w-xl text-sm text-slate-500">{detail}</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/products" className="btn-primary inline-flex items-center gap-2 px-6 py-3 text-[15px]">
              Explore the catalog
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/portfolio"
              className="btn-glass inline-flex items-center gap-2 rounded-full border-[#3ec6ff]/35 px-6 py-3 text-[15px]"
            >
              See the work
            </Link>
          </div>
          <ul className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-4">
            {stats.map((stat) => {
              const Icon = ICONS[stat.icon];
              return (
                <li key={stat.label} className="flex min-w-0 items-center gap-2.5 bg-[#0b1016]/95 px-3 py-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[#3ec6ff]/25 bg-[#3ec6ff]/10 text-[#7ee0e6]">
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-display text-lg font-bold leading-none text-white">{stat.value}</span>
                    <span className="mt-1 block text-[10px] uppercase leading-tight tracking-wide text-slate-400">
                      {stat.label}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 max-w-xl text-xs text-slate-500">{priceNote}</p>
        </div>
        <div className="min-w-0">
          <div className="relative mx-auto aspect-square w-full max-w-[240px] sm:max-w-[420px] lg:max-w-[520px]">
            <div className="pointer-events-none absolute inset-[12%] rounded-full bg-[radial-gradient(circle,rgba(62,198,255,0.22),transparent_68%)] blur-2xl" />
            <NetworkGlobe />
          </div>
          <CityHorizon />
        </div>
      </div>
    </section>
  );
}
