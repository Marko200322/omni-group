"use client";

import { EffectComposer, Bloom, Vignette } from "@react-three/postprocessing";
import { Stars } from "@react-three/drei";
import { Suspense, useEffect } from "react";
import { CitySkyline } from "./CitySkyline";
import { EarthGroup } from "./Earth";
import { GlobeRings } from "./GlobeRings";

export function HeroScene({ onTexturesReady }: { onTexturesReady?: () => void }) {
  useEffect(() => {
    onTexturesReady?.();
  }, [onTexturesReady]);

  return (
    <>
      <fog attach="fog" args={["#01040a", 8, 22]} />
      <ambientLight intensity={0.18} />
      <directionalLight position={[6, 4, 5]} intensity={1} color="#bfe9ff" />
      <pointLight position={[-5, 2, 4]} intensity={0.8} color="#1d8cff" />
      <pointLight position={[3, -1, 2]} intensity={0.45} color="#2ee7ff" />
      <Stars radius={95} depth={40} count={220} factor={2.2} fade speed={0.12} />
      <Suspense fallback={null}>
        <EarthGroup />
        <GlobeRings />
      </Suspense>
      <CitySkyline />
      <EffectComposer multisampling={0}>
        <Bloom
          luminanceThreshold={0.12}
          luminanceSmoothing={0.75}
          intensity={1.15}
          mipmapBlur
        />
        <Vignette offset={0.2} darkness={0.55} />
      </EffectComposer>
    </>
  );
}