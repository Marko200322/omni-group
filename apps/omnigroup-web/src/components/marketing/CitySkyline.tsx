'use client';

import { useEffect, useRef } from 'react';

type Tower = { x: number; w: number; h: number; z: number; antenna: boolean };

function towers(): Tower[] {
  const rows: Tower[] = [];
  let seed = 17;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed & 2147483647) / 2147483647;
  };
  let x = 1.5;
  while (x < 98) {
    const w = 2.1 + rand() * 3.4;
    const center = Math.abs(x - 62) / 62;
    const peak = x > 38 ? 1 : 0.45;
    const h = (46 + rand() * 150) * peak * (1.15 - center * 0.35);
    rows.push({
      x,
      w,
      h: Math.max(28, h),
      z: rand(),
      antenna: rand() > 0.72 && h > 90,
    });
    x += w + 0.35 + rand() * 1.1;
  }
  return rows.sort((a, b) => b.z - a.z);
}

const BLOCKS = towers();

export function CitySkyline() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (cssW < 2 || cssH < 2) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(cssW * dpr);
      const h = Math.round(cssH * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const ground = cssH * 0.78;
      const paint = (alpha: number, mirror: boolean) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        if (mirror) {
          ctx.translate(0, ground * 2);
          ctx.scale(1, -1);
        }
        for (const tower of BLOCKS) {
          const depth = 1 - tower.z * 0.42;
          const bw = (tower.w / 100) * cssW * depth;
          const bh = tower.h * depth * (cssH / 210);
          const bx = (tower.x / 100) * cssW;
          const by = ground - bh;
          const face = mirror ? 'rgba(8, 22, 36, 0.9)' : `rgba(${10 + tower.z * 20}, ${28 + tower.z * 40}, ${48 + tower.z * 30}, 0.96)`;
          ctx.fillStyle = face;
          ctx.fillRect(bx, by, bw, bh);
          ctx.fillStyle = mirror ? 'rgba(4, 16, 28, 0.8)' : 'rgba(3, 14, 24, 0.85)';
          ctx.fillRect(bx + bw * 0.82, by + bh * 0.04, bw * 0.18, bh);
          if (tower.antenna && !mirror) {
            ctx.strokeStyle = 'rgba(126, 224, 230, 0.8)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(bx + bw * 0.5, by);
            ctx.lineTo(bx + bw * 0.5, by - 16 * depth);
            ctx.stroke();
          }
          const lit = mirror ? 0.25 : 0.85;
          for (let row = 7; row < bh - 6; row += 7) {
            for (let col = 3; col < bw - 3; col += 5) {
              const n = Math.abs(Math.sin(tower.x * 12.3 + row * 0.37 + col * 0.91));
              if (n < 0.38) continue;
              ctx.fillStyle = n > 0.72 ? `rgba(190, 236, 255, ${lit})` : `rgba(255, 214, 150, ${lit * 0.8})`;
              ctx.fillRect(bx + col, by + row, 2, 2.2);
            }
          }
        }
        ctx.restore();
      };

      paint(0.38, true);
      const fade = ctx.createLinearGradient(0, ground, 0, cssH);
      fade.addColorStop(0, 'rgba(1, 6, 12, 0)');
      fade.addColorStop(0.45, 'rgba(1, 6, 12, 0.55)');
      fade.addColorStop(1, 'rgba(1, 6, 12, 0.92)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, ground, cssW, cssH - ground);

      paint(1, false);
      const haze = ctx.createLinearGradient(0, ground - 30, 0, ground + 8);
      haze.addColorStop(0, 'rgba(62, 198, 255, 0)');
      haze.addColorStop(1, 'rgba(62, 198, 255, 0.28)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, ground - 30, cssW, 38);
    };

    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="block h-full w-full" />;
}
