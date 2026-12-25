import { BetaBanner } from "@/components/BetaBanner";
import { Header } from "@/components/Header";
import { HeroVisual } from "@/components/HeroVisual";
import { StatsRow } from "@/components/StatsRow";
import { TrustSection } from "@/components/TrustSection";
import { CATALOG_STATS } from "@/lib/catalog-stats";
import { ArrowRight, Play } from "lucide-react";

export default function BetaHomePage() {
  const sellableLabel = CATALOG_STATS.sellableSkus.toLocaleString();

  return (
    <>
      <BetaBanner />
      <div className="beta-page-bg min-h-dvh">
        <Header />
        <main>
          <section className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:gap-8 lg:px-8 lg:py-16">
            <div className="max-w-xl">
              <p className="mb-3 text-xs font-semibold tracking-[0.25em] text-cyan-400 uppercase">
                Global AI Business Ecosystem
              </p>
              <h1 className="glow-text text-4xl leading-tight font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
                <span className="block">OMNI</span>
                <span className="bg-gradient-to-r from-cyan-300 via-white to-blue-200 bg-clip-text text-transparent">
                  GROUP TECH
                </span>
              </h1>
              <p className="mt-4 text-lg text-slate-200 sm:text-xl">
                Powering the Next Generation of Business Intelligence
              </p>
              <p className="mt-3 text-sm leading-relaxed text-text-muted sm:text-base">
                {sellableLabel}+ industry-tailored business solutions across{" "}
                {CATALOG_STATS.industryCategories} industries. Built from{" "}
                {CATALOG_STATS.basePackages} core platform offerings.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  className="btn-primary inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold text-slate-950"
                >
                  Explore Platform
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  className="btn-ghost inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-medium text-white"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full border border-cyan-500/50">
                    <Play
                      className="h-3.5 w-3.5 fill-current pl-0.5"
                      aria-hidden
                    />
                  </span>
                  Watch Video
                </button>
              </div>
            </div>
            <HeroVisual />
          </section>
          <StatsRow />
          <TrustSection />
        </main>
        <footer className="border-t border-white/5 px-4 py-6 text-center text-xs text-slate-500">
          © {new Date().getFullYear()} Omni Group Tech · Beta homepage mockup
          only
        </footer>
      </div>
    </>
  );
}