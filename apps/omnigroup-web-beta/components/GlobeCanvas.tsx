"use client";

import { Canvas } from "@react-three/fiber";
import { HeroScene } from "./hero/HeroScene";

type GlobeCanvasProps = {
  onReady?: () => void;
};

export function GlobeCanvas({ onReady }: GlobeCanvasProps) {
  return (
    <Canvas
      className="touch-none"
      camera={{ position: [0.15, 0.42, 5.05], fov: 34 }}
      gl={{
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      }}
      dpr={[1, 1.5]}
    >
      <HeroScene onTexturesReady={onReady} />
    </Canvas>
  );
}