"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

const GlobeCanvas = dynamic(
  () => import("./GlobeCanvas").then((m) => m.GlobeCanvas),
  {
    ssr: false,
    loading: () => <HeroVisualPlaceholder />,
  },
);

function HeroVisualPlaceholder() {
  return (
    <div
      className="flex h-[280px] w-full items-center justify-center rounded-2xl border border-cyan-500/20 bg-slate-900/40 sm:h-[380px] lg:h-[480px]"
      aria-hidden
    >
      <span className="text-sm text-cyan-400/70">Loading globe preview…</span>
    </div>
  );
}

export function HeroVisual() {
  const ref = useRef<HTMLDivElement>(null);
  const [showGlobe, setShowGlobe] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setShowGlobe(true);
          obs.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div ref={ref} className="relative mx-auto w-full max-w-xl lg:max-w-none">
      <div
        className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-cyan-500/20 blur-[80px]"
        aria-hidden
      />
      {showGlobe ? <GlobeCanvas /> : <HeroVisualPlaceholder />}
    </div>
  );
}