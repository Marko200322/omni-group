'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { ModulesSection } from '@/components/ModulesSection';
import { EnterpriseHero, type EnterpriseHeroStat } from '@/components/marketing/EnterpriseHero';
import {
  Server,
  Bot,
  Zap,
  Shield,
  LineChart,
  Layers,
  Globe2,
} from 'lucide-react';
import { getPublicCatalogStats } from '@/lib/client-offers';
import { formatPlanMoney, getSaaSPlanPrice } from '@/lib/saas-plans';

export type HomeCatalogStats = {
  industryGroups: number;
  verticalLandings: number;
};

type Props = {
  catalogStats: HomeCatalogStats;
};

export function HomePageClient({ catalogStats }: Props) {
  const publicCatalog = getPublicCatalogStats();
  const starterUsd = formatPlanMoney(getSaaSPlanPrice('starter', 'monthly', 'USD'), 'USD');
  const starterEur = formatPlanMoney(getSaaSPlanPrice('starter', 'monthly', 'EUR'), 'EUR');
  const stats: EnterpriseHeroStat[] = [
    {
      label: 'Industries',
      value: String(publicCatalog.industryGroups),
      icon: 'industries',
    },
    {
      label: 'Industry packages',
      value: publicCatalog.sellablePackages.toLocaleString('en-US'),
      icon: 'packages',
    },
    {
      label: 'Capabilities',
      value: String(publicCatalog.basePackages),
      icon: 'capabilities',
    },
    {
      label: 'Niche landings',
      value: String(catalogStats.verticalLandings),
      icon: 'landings',
    },
  ];

  return (
    <div className="enterprise-home">
      <EnterpriseHero
        lede={
          <>
            <Link href="/products" className="text-slate-200 hover:text-white">
              {publicCatalog.sellablePackages.toLocaleString('en-US')} premium business solutions
            </Link>
            {'. '}
            <Link href="/solutions" className="text-slate-200 hover:text-white">
              {publicCatalog.industryGroups} industries
            </Link>
            .
          </>
        }
        detail={
          <Link href="/products" className="hover:text-[#7ee0e6]">
            {publicCatalog.basePackages} capabilities × {publicCatalog.industryGroups} industries
          </Link>
        }
        priceNote={
          <>
            Workspace plans from {starterUsd} / {starterEur} a month.{' '}
            <Link href="/pricing" className="text-slate-400 underline-offset-2 hover:text-[#7ee0e6] hover:underline">
              Compare plans
            </Link>
            .
          </>
        }
        stats={stats}
      />

      <section className="px-4 py-24">
        <div className="mx-auto max-w-6xl">
          <motion.div
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            className="mb-12 text-center"
          >
            <h2 className="font-display text-3xl font-bold text-white md:text-4xl">
              Three pillars of <span className="text-[#7ee0e6]">one platform</span>
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-slate-400">
              Customer operations, delivery, and optional expert help — connected around one source of truth.
            </p>
          </motion.div>
          <div className="grid gap-6 md:grid-cols-3">
            {[
              {
                icon: Server,
                title: 'CRM & operations',
                body: 'Contacts, projects, documents, billing, and delivery status in one secured workspace.',
                href: '/products',
              },
              {
                icon: Bot,
                title: 'AI workspace',
                body: 'Contextual assistance, memory, workflows, and notifications tied to real business activity.',
                href: '/login',
              },
              {
                icon: Zap,
                title: 'Expert delivery',
                body: 'Add setup, integrations, websites, audits, or retainers with transparent fixed scope.',
                href: '/services',
              },
            ].map(({ icon: Icon, title, body, href }, i) => (
              <motion.div
                key={title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                whileHover={{ y: -6 }}
              >
                <Link
                  href={href}
                  className="glass-strong group block h-full border-[#3ec6ff]/15 p-8 transition hover:border-[#3ec6ff]/40 hover:shadow-glow"
                >
                  <Icon className="mb-5 h-9 w-9 text-[#3ec6ff] transition group-hover:scale-110" />
                  <h3 className="font-display text-xl font-semibold text-white">{title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-400">{body}</p>
                </Link>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <ModulesSection />

      <section className="border-t border-white/[0.06] px-4 py-24">
        <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl font-bold text-white">
              Everything you need in <span className="text-[#7ee0e6]">one client portal</span>
            </h2>
            <ul className="mt-8 space-y-4">
              {[
                { icon: Layers, text: 'Projects, orders, and delivery status in real time.' },
                { icon: Shield, text: 'Secure sign-in — billing, documents, and support behind your account.' },
                { icon: LineChart, text: 'Transparent pricing and industry-specific packages.' },
                { icon: Globe2, text: 'Video consultations, AI support, and professional onboarding.' },
              ].map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-3 text-slate-300">
                  <span className="mt-0.5 rounded-lg bg-white/5 p-2">
                    <Icon className="h-4 w-4 text-[#7ee0e6]" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
            <div className="mt-10 flex flex-wrap gap-4">
              <Link href="/login" className="btn-primary">
                Client portal
              </Link>
              <Link href="/pricing" className="btn-glass">
                View pricing
              </Link>
            </div>
          </div>
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            className="glass-strong relative overflow-hidden p-8"
          >
            <div className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-[#3ec6ff]/15 blur-3xl" />
            <p className="relative text-sm text-slate-400">Delivery process</p>
            <ol className="relative mt-6 space-y-6">
              {['Discovery & architecture', 'Implementation with test gates', 'Staging preview & launch sign-off'].map(
                (step, i) => (
                  <li key={step} className="flex gap-4">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#3ec6ff] font-display text-sm font-bold text-[#041018]">
                      {i + 1}
                    </span>
                    <div>
                      <p className="font-medium text-white">{step}</p>
                      <p className="mt-1 text-xs text-slate-500">Phase {i + 1} · tracked and documented</p>
                    </div>
                  </li>
                ),
              )}
            </ol>
          </motion.div>
        </div>
      </section>

      <section className="px-4 pb-28">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="mx-auto max-w-4xl rounded-3xl border border-[#3ec6ff]/25 bg-gradient-to-br from-[#3ec6ff]/12 via-transparent to-transparent p-10 text-center md:p-14"
        >
          <h2 className="font-display text-3xl font-bold text-white md:text-4xl">
            Ready for the next level?
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-slate-300">
            Create your workspace, or compare the three plans before you begin.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link href="/register" className="btn-primary">
              Create workspace
            </Link>
            <Link href="/pricing" className="btn-glass">
              Compare plans
            </Link>
          </div>
        </motion.div>
      </section>
    </div>
  );
}
