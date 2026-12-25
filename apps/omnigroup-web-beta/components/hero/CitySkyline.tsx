"use client";

import { useMemo } from "react";
import * as THREE from "three";

type BuildingSpec = {
  x: number;
  h: number;
  w: number;
  d: number;
  seed: number;
};

function rng(n: number) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function Building({ spec, mirror = false }: { spec: BuildingSpec; mirror?: boolean }) {
  const yScale = mirror ? -1 : 1;
  const opacity = mirror ? 0.28 : 1;

  const windows = useMemo(() => {
    const rows = Math.max(4, Math.floor(spec.h * 16));
    const cols = Math.max(3, Math.floor(spec.w * 22));
    const lights: { x: number; y: number }[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rng(spec.seed + r * 17 + c * 31) > 0.32) {
          lights.push({
            x: (c / cols - 0.5) * spec.w * 0.82,
            y: (r / rows) * spec.h * 0.86 + spec.h * 0.06,
          });
        }
      }
    }
    return lights;
  }, [spec]);

  const bars = useMemo(() => {
    const count = 4 + Math.floor(rng(spec.seed + 9) * 3);
    return Array.from({ length: count }, (_, i) => ({
      x: (rng(spec.seed + i + 1) - 0.5) * spec.w * 0.55,
      h: 0.06 + rng(spec.seed + i + 40) * (spec.h * 0.55),
      w: 0.02 + rng(spec.seed + i + 80) * 0.025,
    }));
  }, [spec]);

  return (
    <group
      position={[spec.x, (spec.h / 2) * yScale, 0]}
      scale={[1, yScale, 1]}
    >
      <mesh>
        <boxGeometry args={[spec.w, spec.h, spec.d]} />
        <meshStandardMaterial
          color="#060b14"
          metalness={0.82}
          roughness={0.28}
          emissive="#0c4a6e"
          emissiveIntensity={mirror ? 0.04 : 0.1}
          transparent={mirror}
          opacity={opacity}
        />
      </mesh>
      {!mirror &&
        windows.map((w, i) =>
          rng(spec.seed + i) > 0.22 ? (
            <mesh key={i} position={[w.x, w.y - spec.h / 2, spec.d / 2 + 0.008]}>
              <planeGeometry args={[0.022, 0.032]} />
              <meshBasicMaterial
                color="#9ae6ff"
                transparent
                opacity={0.45 + rng(spec.seed + i) * 0.5}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
              />
            </mesh>
          ) : null,
        )}
      {!mirror &&
        bars.map((bar, i) => (
          <mesh
            key={i}
            position={[bar.x, -spec.h / 2 + bar.h / 2 + 0.015, spec.d / 2 + 0.015]}
          >
            <boxGeometry args={[bar.w, bar.h, 0.012]} />
            <meshStandardMaterial
              color="#2ee7ff"
              emissive="#2ee7ff"
              emissiveIntensity={1.65}
              toneMapped={false}
            />
          </mesh>
        ))}
    </group>
  );
}

export function CitySkyline() {
  const buildings = useMemo<BuildingSpec[]>(() => {
    return Array.from({ length: 44 }, (_, i) => {
      const centerBoost = 1 - Math.min(1, Math.abs(i - 22) / 22);
      return {
        x: (i - 22) * 0.17 + (rng(i + 5) - 0.5) * 0.05,
        h: 0.22 + rng(i + 50) * (0.95 + centerBoost * 0.75),
        w: 0.08 + rng(i + 99) * 0.12 + centerBoost * 0.04,
        d: 0.12 + rng(i + 7) * 0.1,
        seed: i * 19,
      };
    });
  }, []);

  return (
    <group position={[0.35, -2.05, 1.15]} rotation={[0.02, 0, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, -0.2]}>
        <planeGeometry args={[14, 4.5]} />
        <meshStandardMaterial
          color="#01040a"
          metalness={0.95}
          roughness={0.12}
          emissive="#0ea5e9"
          emissiveIntensity={0.06}
        />
      </mesh>
      {buildings.map((b, i) => (
        <Building key={`b-${i}`} spec={b} />
      ))}
      {buildings.map((b, i) => (
        <Building key={`m-${i}`} spec={b} mirror />
      ))}
    </group>
  );
}