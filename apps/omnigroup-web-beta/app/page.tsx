import { Header } from "@/components/Header";
import { HeroCopy } from "@/components/HeroCopy";
import { HeroVisual } from "@/components/HeroVisual";
import { StatsRow } from "@/components/StatsRow";
import { TrustSection } from "@/components/TrustSection";

export default function BetaHomePage() {
  return (
    <div className="beta-page-bg min-h-dvh">
      <p className="sr-only">
        BETA design preview only. Isolated from production. Partner logos are
        placeholders.
      </p>
      <span
        className="font-display pointer-events-none fixed top-3 right-3 z-[60] rounded-full border border-cyan-400/30 bg-slate-950/80 px-2.5 py-1 text-[10px] tracking-widest text-cyan-200 uppercase"
        aria-hidden
      >
        Beta
      </span>
      <main>
        <section className="hero-stage">
          <Header />
          <div className="relative grid min-h-[100dvh] lg:grid-cols-[minmax(0,44%)_minmax(0,56%)]">
            <HeroCopy />
            <div className="relative min-h-[360px] lg:min-h-0">
              <div className="hero-visual-bleed">
                <HeroVisual />
              </div>
            </div>
          </div>
          <StatsRow />
        </section>
        <TrustSection />
      </main>
    </div>
  );
}