'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRight, Box, Building2, Globe2, Play, Zap } from 'lucide-react';
import { CitySkyline } from '@/components/marketing/CitySkyline';
import { NetworkGlobe } from '@/components/marketing/NetworkGlobe';

const ICONS = {
  industries: Building2,
  packages: Box,
  coverage: Globe2,
  capabilities: Zap,
} as const;

export type EnterpriseHeroStat = {
  label: string;
  value: string;
  icon: keyof typeof ICONS;
};

type Props = {
  lede: ReactNode;
  detail: ReactNode;
  stats: EnterpriseHeroStat[];
};

export function EnterpriseHero({ lede, detail, stats }: Props) {
  return (
    <section className="relative isolate min-h-[calc(100svh-4rem)] overflow-hidden bg-[#01040a]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_72%_38%,rgba(36,132,210,0.42),transparent_58%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_18%_70%,rgba(1,4,10,0.2),transparent_40%)]" />
      <div className="pointer-events-none absolute -right-[6%] top-[-8%] h-[88%] w-[min(860px,72vw)]">
        <div className="absolute inset-[8%] rounded-full bg-[radial-gradient(circle,rgba(62,198,255,0.28),transparent_68%)] blur-2xl" />
        <NetworkGlobe />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-[48%] sm:h-[46%]">
        <CitySkyline />
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 z-[2] w-[min(680px,62%)] bg-gradient-to-r from-[#01040a] via-[#01040a]/88 to-transparent" />

      <div className="relative z-10 mx-auto flex min-h-[calc(100svh-4rem)] w-full max-w-7xl items-center px-5 pb-28 pt-10 sm:px-8 lg:pb-36">
        <div className="w-full max-w-[620px]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-[#5ec8ee] sm:text-xs">
            Global AI business ecosystem
          </p>
          <h1 className="mt-4 font-display font-extrabold tracking-[-0.045em] text-[#2ec6ff]">
            <span className="block text-[clamp(1.85rem,4.5vw,3.7rem)] leading-[0.92] sm:whitespace-nowrap">
              OMNI GROUP TECH
            </span>
          </h1>
          <p className="mt-4 max-w-[540px] font-display text-[clamp(1.35rem,2.5vw,2.15rem)] font-semibold leading-[1.15] tracking-tight text-white">
            Powering the Next Generation of Business Intelligence
          </p>
          <p className="mt-4 max-w-[460px] text-sm leading-relaxed text-slate-300 sm:text-base">{lede}</p>
          <p className="mt-1 max-w-[460px] text-sm text-slate-400">{detail}</p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link href="/products" className="btn-primary inline-flex items-center gap-2 px-6 py-3 text-[15px]">
              Explore Platform
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/portfolio"
              className="inline-flex items-center gap-3 rounded-full border border-white/10 bg-[#071018]/80 py-1.5 pl-1.5 pr-5 text-[15px] font-semibold text-white shadow-[0_0_0_1px_rgba(62,198,255,0.08)] backdrop-blur transition hover:border-[#3ec6ff]/40"
            >
              <span className="grid h-10 w-10 place-items-center rounded-full bg-[#3ec6ff] text-[#041018]">
                <Play className="ml-0.5 h-4 w-4 fill-current" />
              </span>
              Watch Video
            </Link>
          </div>

          <ul className="mt-8 flex flex-wrap gap-x-7 gap-y-4">
            {stats.map((stat) => {
              const Icon = ICONS[stat.icon];
              return (
                <li key={stat.label} className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-lg border border-[#3ec6ff]/25 bg-[#3ec6ff]/10 text-[#7ee0e6]">
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold leading-tight text-white">{stat.value}</span>
                    <span className="block text-[11px] leading-tight text-slate-400">{stat.label}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
