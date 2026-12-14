'use client';

import { useEffect, useRef } from 'react';
import { useReducedMotion } from '@/lib/use-reduced-motion';

type Dot = { x: number; y: number; z: number; land: boolean };

/** Coarse continent outlines, [lon, lat]. Enough to read as Earth, not a map product. */
const LAND: Array<Array<[number, number]>> = [
  [
    [-168, 71], [-156, 71], [-140, 70], [-128, 71], [-140, 66], [-166, 64], [-165, 60], [-152, 59],
    [-140, 60], [-130, 54], [-124, 49], [-124, 40], [-117, 32], [-110, 24], [-105, 21], [-97, 16],
    [-90, 14], [-87, 21], [-81, 25], [-80, 31], [-76, 35], [-70, 42], [-67, 45], [-60, 47], [-56, 53],
    [-64, 60], [-70, 63], [-82, 66], [-95, 72], [-110, 74], [-128, 71], [-150, 72],
  ],
  [
    [-73, 78], [-62, 76], [-52, 72], [-44, 70], [-20, 78], [-30, 83], [-55, 83], [-68, 82], [-73, 78],
  ],
  [
    [-80, 9], [-75, 6], [-70, 0], [-68, -8], [-70, -18], [-72, -30], [-74, -42], [-72, -52], [-68, -55],
    [-66, -48], [-62, -40], [-56, -34], [-48, -26], [-40, -20], [-36, -8], [-35, -2], [-42, 0], [-50, 2],
    [-60, 8], [-70, 11], [-77, 8],
  ],
  [
    [-10, 35], [-8, 43], [-6, 52], [-2, 51], [2, 51], [6, 53], [10, 58], [18, 60], [24, 65], [28, 70],
    [30, 62], [24, 56], [20, 50], [28, 46], [36, 45], [29, 41], [20, 40], [12, 38], [0, 36], [-6, 36],
  ],
  [
    [-17, 15], [-16, 21], [-10, 32], [-6, 35], [0, 32], [10, 33], [25, 32], [33, 30], [43, 12], [51, 12],
    [42, -2], [40, -15], [35, -22], [32, -29], [28, -33], [20, -35], [16, -28], [12, -18], [13, -6],
    [9, 4], [8, 13], [-5, 5], [-10, 6], [-16, 12],
  ],
  [
    [40, 41], [48, 42], [60, 45], [80, 50], [100, 52], [130, 55], [160, 62], [178, 66], [170, 60],
    [155, 50], [145, 44], [140, 35], [132, 34], [126, 34], [122, 30], [110, 20], [104, 2], [100, 13],
    [96, 20], [88, 22], [80, 22], [72, 26], [66, 25], [55, 26], [48, 30], [44, 36], [40, 37],
  ],
  [
    [68, 24], [72, 21], [77, 8], [80, 10], [82, 16], [88, 22], [92, 24], [80, 26], [73, 24],
  ],
  [
    [130, 31], [132, 34], [136, 35], [140, 36], [142, 41], [145, 43], [142, 39], [139, 35], [136, 34], [132, 31],
  ],
  [
    [113, -22], [124, -16], [132, -12], [142, -11], [146, -16], [153, -25], [150, -36], [146, -39],
    [140, -38], [130, -32], [124, -33], [115, -34], [114, -28],
  ],
  [
    [-5, 50], [-4, 54], [-3, 58], [-1, 58], [1, 51], [-2, 50], [-5, 50],
  ],
];

const CITIES: Dot[] = [
  latLon(40.7, -74),
  latLon(51.5, -0.1),
  latLon(25.2, 55.3),
  latLon(35.7, 139.7),
  latLon(1.3, 103.8),
  latLon(-33.9, 151.2),
  latLon(-23.5, -46.6),
  latLon(37.8, -122.4),
].map((p) => ({ ...p, land: true }));

const ARCS: Array<[Dot, Dot]> = [
  [CITIES[0], CITIES[1]],
  [CITIES[1], CITIES[2]],
  [CITIES[2], CITIES[3]],
  [CITIES[3], CITIES[4]],
  [CITIES[4], CITIES[5]],
  [CITIES[6], CITIES[0]],
  [CITIES[7], CITIES[3]],
];

function latLon(latDeg: number, lonDeg: number): { x: number; y: number; z: number } {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const cos = Math.cos(lat);
  return { x: cos * Math.cos(lon), y: Math.sin(lat), z: cos * Math.sin(lon) };
}

function pointInRing(lon: number, lat: number, ring: Array<[number, number]>) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 0.0000001) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isLand(lat: number, lon: number) {
  if (lat < -68) return true;
  return LAND.some((ring) => pointInRing(lon, lat, ring));
}

function fibonacciSphere(count: number): Dot[] {
  const pts: Dot[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const x = Math.cos(theta) * radius;
    const z = Math.sin(theta) * radius;
    const lat = (Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI;
    const lon = (Math.atan2(z, x) * 180) / Math.PI;
    pts.push({ x, y, z, land: isLand(lat, lon) });
  }
  return pts;
}

function rotY(p: Dot, angle: number): Dot {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c, land: p.land };
}

function rotX(p: Dot, angle: number): Dot {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: p.x, y: p.y * c - p.z * s, z: p.y * s + p.z * c, land: p.land };
}

function slerp(a: Dot, b: Dot, t: number): Dot {
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  const omega = Math.acos(dot);
  if (omega < 1e-4) return { ...a };
  const sin = Math.sin(omega);
  const p = Math.sin((1 - t) * omega) / sin;
  const q = Math.sin(t * omega) / sin;
  return {
    x: a.x * p + b.x * q,
    y: a.y * p + b.y * q,
    z: a.z * p + b.z * q,
    land: true,
  };
}

const TILT = -0.42;
const FACING = -1.15;

export function NetworkGlobe() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionOff =
      prefersReduced || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dots = fibonacciSphere(980);
    const arcs = ARCS.map(([a, b]) => {
      const samples: Dot[] = [];
      for (let i = 0; i <= 42; i++) samples.push(slerp(a, b, i / 42));
      return samples;
    });

    let raf = 0;
    let stopped = false;
    let angle = FACING;
    let last = performance.now();

    const project = (p: Dot, cx: number, cy: number, radius: number) => {
      const spun = rotX(rotY(p, angle), TILT);
      const depth = 2.15 / (2.15 - spun.z);
      return {
        x: cx + spun.x * radius * depth,
        y: cy - spun.y * radius * depth,
        z: spun.z,
        land: p.land,
      };
    };

    const draw = () => {
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (cssW < 2 || cssH < 2) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const bufferW = Math.round(cssW * dpr);
      const bufferH = Math.round(cssH * dpr);
      if (canvas.width !== bufferW || canvas.height !== bufferH) {
        canvas.width = bufferW;
        canvas.height = bufferH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const cx = cssW / 2;
      const cy = cssH * 0.46;
      const radius = Math.min(cssW, cssH) * 0.38;

      const atmosphere = ctx.createRadialGradient(cx, cy, radius * 0.55, cx, cy, radius * 1.28);
      atmosphere.addColorStop(0, 'rgba(62, 198, 255, 0.05)');
      atmosphere.addColorStop(0.62, 'rgba(62, 198, 255, 0.16)');
      atmosphere.addColorStop(0.82, 'rgba(126, 224, 230, 0.12)');
      atmosphere.addColorStop(1, 'rgba(62, 198, 255, 0)');
      ctx.fillStyle = atmosphere;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.28, 0, Math.PI * 2);
      ctx.fill();

      const sphere = ctx.createRadialGradient(cx - radius * 0.32, cy - radius * 0.38, radius * 0.1, cx, cy, radius);
      sphere.addColorStop(0, 'rgba(28, 78, 104, 0.55)');
      sphere.addColorStop(0.55, 'rgba(8, 24, 38, 0.72)');
      sphere.addColorStop(1, 'rgba(3, 10, 16, 0.92)');
      ctx.fillStyle = sphere;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      const projected = dots
        .map((dot) => project(dot, cx, cy, radius))
        .sort((a, b) => a.z - b.z);

      for (const dot of projected) {
        const front = dot.z > -0.08;
        const alpha = dot.land
          ? front
            ? 0.55 + Math.max(0, dot.z) * 0.45
            : 0.12
          : front
            ? 0.22 + Math.max(0, dot.z) * 0.45
            : 0.05;
        ctx.fillStyle = dot.land ? `rgba(214, 246, 255, ${alpha})` : `rgba(90, 198, 230, ${alpha})`;
        const size = dot.land ? (front ? 2.15 + dot.z * 0.8 : 0.9) : front ? 1.15 : 0.65;
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.shadowColor = 'rgba(62, 198, 255, 0.85)';
      ctx.shadowBlur = 10;
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = 'rgba(126, 224, 230, 0.9)';
      for (const samples of arcs) {
        const line = samples.map((sample) => project(sample, cx, cy, radius * 1.01));
        ctx.beginPath();
        let drawing = false;
        for (const point of line) {
          if (point.z <= -0.05) {
            drawing = false;
            continue;
          }
          if (!drawing) {
            ctx.moveTo(point.x, point.y);
            drawing = true;
          } else {
            ctx.lineTo(point.x, point.y);
          }
        }
        ctx.stroke();
      }
      ctx.restore();

      for (const city of CITIES) {
        const point = project(city, cx, cy, radius);
        if (point.z < 0.05) continue;
        ctx.fillStyle = '#7ee0e6';
        ctx.beginPath();
        ctx.arc(point.x, point.y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = 'rgba(126, 224, 230, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
    };

    const tick = (now: number) => {
      if (stopped || document.hidden) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      angle += dt * 0.16;
      draw();
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      draw();
      if (motionOff || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else start();
    };

    const observer = new ResizeObserver(() => {
      draw();
    });
    observer.observe(canvas);
    start();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [prefersReduced]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="block h-full w-full"
    />
  );
}
