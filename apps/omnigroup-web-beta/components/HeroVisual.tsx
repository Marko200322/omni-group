"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useState } from "react";

const GlobeCanvas = dynamic(
  () => import("./GlobeCanvas").then((m) => m.GlobeCanvas),
  { ssr: false },
);

export function HeroVisual() {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [mount3d, setMount3d] = useState(false);
  const [canvasVisible, setCanvasVisible] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("enable3d") === "1") {
      setMount3d(true);
    }

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReducedMotion(mq.matches);
    apply();
    mq.addEventListener("change", apply);

    if (mq.matches) {
      return () => mq.removeEventListener("change", apply);
    }

    const enable = () => setMount3d(true);
    const onInteract = () => {
      enable();
      cleanup();
    };

    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "scroll",
      "keydown",
    ];

    let idleId: number | undefined;
    const cleanup = () => {
      events.forEach((e) => window.removeEventListener(e, onInteract));
      window.clearTimeout(fallbackTimer);
      if (idleId !== undefined) window.cancelIdleCallback(idleId);
    };

    events.forEach((e) =>
      window.addEventListener(e, onInteract, { once: true, passive: true }),
    );
    if ("requestIdleCallback" in window) {
      idleId = window.requestIdleCallback(enable, { timeout: 12000 });
    }
    const fallbackTimer = window.setTimeout(enable, 12000);

    return () => {
      mq.removeEventListener("change", apply);
      cleanup();
    };
  }, []);

  return (
    <div
      className="relative h-full min-h-[360px] w-full lg:min-h-[calc(100dvh-5rem)]"
      aria-label="Glowing Earth with night city skyline"
    >
      <Image
        src="/hero-fallback.webp"
        alt=""
        fill
        priority
        sizes="(max-width: 1024px) 100vw, 58vw"
        className="object-cover object-[62%_42%]"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#01040a] via-[#01040a]/70 to-transparent"
        aria-hidden
      />
      {!reducedMotion && mount3d && (
        <div
          className="absolute inset-0 transition-opacity duration-1000 ease-out"
          style={{ opacity: canvasVisible ? 1 : 0 }}
        >
          <GlobeCanvas onReady={() => setCanvasVisible(true)} />
        </div>
      )}
    </div>
  );
}