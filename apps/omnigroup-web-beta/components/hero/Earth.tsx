"use client";

import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import {
  atmosphereFragmentShader,
  atmosphereVertexShader,
  earthFragmentShader,
  earthVertexShader,
} from "./shaders";

const SUN = new THREE.Vector3(0.75, 0.18, 0.62).normalize();

function OrbitRings() {
  const rings = useMemo(
    () => [
      { r: 1.02, rot: [1.2, 0.15, 0.55] as [number, number, number], opacity: 0.7 },
      { r: 1.12, rot: [0.35, 0.8, 0.25] as [number, number, number], opacity: 0.45 },
      { r: 1.22, rot: [0.9, 0.2, 1.1] as [number, number, number], opacity: 0.3 },
    ],
    [],
  );

  return (
    <group>
      {rings.map((ring, i) => (
        <mesh key={i} rotation={ring.rot} scale={1.78}>
          <torusGeometry args={[ring.r, 0.006, 6, 128]} />
          <meshBasicMaterial
            color="#2ee7ff"
            transparent
            opacity={ring.opacity}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

export function EarthGroup() {
  const group = useRef<THREE.Group>(null);
  const [dayMap, nightMap] = useTexture([
    "/textures/earth-day.jpg",
    "/textures/earth-night.jpg",
  ]);

  dayMap.colorSpace = THREE.SRGBColorSpace;
  nightMap.colorSpace = THREE.SRGBColorSpace;
  dayMap.anisotropy = 8;
  nightMap.anisotropy = 8;

  const earthUniforms = useMemo(
    () => ({
      dayTexture: { value: dayMap },
      nightTexture: { value: nightMap },
      sunDirection: { value: SUN.clone() },
    }),
    [dayMap, nightMap],
  );

  useFrame((_, delta) => {
    if (group.current) group.current.rotation.y += delta * 0.035;
  });

  return (
    <group ref={group} position={[0.65, 0.82, 0]} rotation={[0.06, 2.35, 0]}>
      <mesh scale={2.05}>
        <sphereGeometry args={[1, 72, 72]} />
        <shaderMaterial
          uniforms={earthUniforms}
          vertexShader={earthVertexShader}
          fragmentShader={earthFragmentShader}
        />
      </mesh>
      <mesh scale={1.98}>
        <sphereGeometry args={[1, 56, 56]} />
        <shaderMaterial
          vertexShader={atmosphereVertexShader}
          fragmentShader={atmosphereFragmentShader}
          transparent
          blending={THREE.AdditiveBlending}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>
      <mesh scale={2.05}>
        <sphereGeometry args={[1, 48, 48]} />
        <meshBasicMaterial
          color="#1d8cff"
          transparent
          opacity={0.06}
          blending={THREE.AdditiveBlending}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>
      <OrbitRings />
    </group>
  );
}