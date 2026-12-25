"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Stars } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";

function WireGlobe() {
  const group = useRef<THREE.Group>(null);
  const points = useMemo(() => {
    const geo = new THREE.IcosahedronGeometry(1.85, 2);
    const pos = geo.attributes.position;
    const verts: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i += 2) {
      verts.push(new THREE.Vector3().fromBufferAttribute(pos, i));
    }
    return verts;
  }, []);

  useFrame((_, delta) => {
    if (group.current) {
      group.current.rotation.y += delta * 0.12;
    }
  });

  return (
    <group ref={group}>
      <mesh>
        <icosahedronGeometry args={[1.85, 1]} />
        <meshBasicMaterial
          color="#22d3ee"
          wireframe
          transparent
          opacity={0.35}
        />
      </mesh>
      <mesh>
        <icosahedronGeometry args={[1.78, 1]} />
        <meshBasicMaterial
          color="#3b82f6"
          wireframe
          transparent
          opacity={0.15}
        />
      </mesh>
      {points.map((v, i) => (
        <mesh key={i} position={v}>
          <sphereGeometry args={[0.025, 5, 5]} />
          <meshBasicMaterial color="#67e8f9" />
        </mesh>
      ))}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.35, 0.01, 8, 128]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.5} />
      </mesh>
      <mesh rotation={[Math.PI / 3, 0.4, 0]}>
        <torusGeometry args={[2.55, 0.008, 8, 128]} />
        <meshBasicMaterial color="#3b82f6" transparent opacity={0.35} />
      </mesh>
    </group>
  );
}

function Cityscape() {
  const buildings = useMemo(() => {
    const rng = (n: number) => {
      const x = Math.sin(n * 127.1) * 43758.5453;
      return x - Math.floor(x);
    };
    return Array.from({ length: 18 }, (_, i) => ({
      x: (i - 14) * 0.22 + (rng(i) - 0.5) * 0.08,
      h: 0.35 + rng(i + 50) * 0.85,
      w: 0.12 + rng(i + 99) * 0.08,
      glow: 0.4 + rng(i + 7) * 0.6,
    }));
  }, []);

  return (
    <group position={[0, -2.1, 0]}>
      {buildings.map((b, i) => (
        <group key={i} position={[b.x, b.h / 2, 0]}>
          <mesh>
            <boxGeometry args={[b.w, b.h, 0.18]} />
            <meshStandardMaterial
              color="#0f172a"
              emissive="#0ea5e9"
              emissiveIntensity={b.glow * 0.25}
              metalness={0.6}
              roughness={0.4}
            />
          </mesh>
          <mesh position={[0, b.h * 0.15, 0.1]}>
            <boxGeometry args={[b.w * 0.85, b.h * 0.08, 0.02]} />
            <meshBasicMaterial color="#22d3ee" transparent opacity={0.7} />
          </mesh>
        </group>
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <planeGeometry args={[8, 2]} />
        <meshStandardMaterial
          color="#020617"
          metalness={0.9}
          roughness={0.2}
        />
      </mesh>
    </group>
  );
}

function Scene() {
  return (
    <>
      <ambientLight intensity={0.35} />
      <pointLight position={[4, 3, 4]} intensity={1.2} color="#22d3ee" />
      <pointLight position={[-3, -1, 2]} intensity={0.6} color="#3b82f6" />
      <Stars radius={80} depth={40} count={350} factor={2} fade speed={0.3} />
      <WireGlobe />
      <Cityscape />
      <OrbitControls
        enableZoom={false}
        enablePan={false}
        autoRotate
        autoRotateSpeed={0.4}
        maxPolarAngle={Math.PI / 1.8}
        minPolarAngle={Math.PI / 3}
      />
    </>
  );
}

export function GlobeCanvas() {
  return (
    <div
      className="h-[280px] w-full overflow-hidden rounded-2xl border border-cyan-500/15 bg-gradient-to-b from-slate-950/80 to-transparent sm:h-[380px] lg:h-[480px]"
      role="img"
      aria-label="Animated wireframe globe above a futuristic city skyline"
    >
      <Canvas
        camera={{ position: [0, 0.5, 5.5], fov: 42 }}
        gl={{ antialias: true, alpha: true }}
        dpr={[1, 1.25]}
      >
        <Scene />
      </Canvas>
    </div>
  );
}