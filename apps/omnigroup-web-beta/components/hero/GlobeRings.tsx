"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import ThreeGlobe from "three-globe";
import * as THREE from "three";

const ARC_PAIRS: Array<{ startLat: number; startLng: number; endLat: number; endLng: number }> = [
  { startLat: 35, startLng: 105, endLat: 1, endLng: 103 },
  { startLat: 35, startLng: 139, endLat: 37, endLng: -122 },
  { startLat: -33, startLng: 151, endLat: 51, endLng: 0 },
  { startLat: 22, startLng: 114, endLat: 25, endLng: 55 },
  { startLat: 13, startLng: 100, endLat: -23, endLng: -46 },
  { startLat: 48, startLng: 2, endLat: 40, endLng: -74 },
];

export function GlobeRings() {
  const group = useRef<THREE.Group>(null);
  const globe = useMemo(() => {
    const g = new ThreeGlobe({ animateIn: false });
    g.showGlobe(false);
    g.showAtmosphere(false);
    g.arcsData(ARC_PAIRS)
      .arcColor(() => ["#67e8f9", "#2ee7ff"])
      .arcAltitude(0.22)
      .arcStroke(0.35)
      .arcDashLength(0.45)
      .arcDashGap(2.2)
      .arcDashAnimateTime(2800);
    g.ringsData([
      { lat: 20, lng: 115 },
      { lat: 35, lng: 95 },
      { lat: -10, lng: 140 },
    ])
      .ringColor(() => "#2ee7ff")
      .ringMaxRadius(3.2)
      .ringPropagationSpeed(2.4)
      .ringRepeatPeriod(1200)
      .ringAltitude(0.005);
    return g;
  }, []);

  useFrame((_, delta) => {
    if (group.current) group.current.rotation.y += delta * 0.06;
  });

  return (
    <group ref={group} position={[0.65, 0.82, 0]} scale={2.45} rotation={[0.08, 2.35, 0]}>
      <primitive object={globe} />
    </group>
  );
}