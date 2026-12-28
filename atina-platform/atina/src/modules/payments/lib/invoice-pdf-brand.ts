/** Omni Group Tech brand palette for printed documents (site accents: violet #8b5cf6, cyan #22d3ee). */
export const INVOICE_COLORS = {
  violet: '#8b5cf6',
  violetDeep: '#6d28d9',
  violetLight: '#a78bfa',
  violetTint: '#f5f3ff',
  cyan: '#22d3ee',
  cyanDeep: '#0891b2',
  cyanTint: '#ecfeff',
  green: '#34d399',
  ink: '#0f172a',
  text: '#1e293b',
  muted: '#64748b',
  border: '#e2e8f0',
  zebra: '#faf8ff',
} as const;

/**
 * Static vector copy of the navbar mark (`apps/omnigroup-web/src/components/brand/OmniGroupLogoMark.tsx`,
 * 48×48 viewBox): gradient "O" ring + three module dots. Keep the geometry in sync with that component.
 */
export function drawOmniLogoMark(doc: PDFKit.PDFDocument, x: number, y: number, size: number): void {
  const c = INVOICE_COLORS;
  doc.save();
  doc.translate(x, y).scale(size / 48);

  const glow = doc.radialGradient(24, 24, 0, 24, 24, 23);
  glow.stop(0, c.violet, 0.18).stop(0.7, c.cyan, 0.05).stop(1, '#ffffff', 0);
  doc.circle(24, 24, 23).fill(glow);

  const ring = doc.linearGradient(4, 0, 44, 48);
  ring.stop(0, c.violetLight).stop(0.45, c.violet).stop(1, c.cyan);

  // SVG strokeDasharray "72 28" on r=17 leaves one ~94° gap starting at 243° (clockwise from 3 o'clock).
  const r = 17;
  const point = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return `${(24 + Math.cos(rad) * r).toFixed(3)} ${(24 + Math.sin(rad) * r).toFixed(3)}`;
  };
  doc.lineCap('round').lineWidth(3.5);
  doc.path(`M ${point(-23)} A ${r} ${r} 0 1 1 ${point(243)}`).stroke(ring);

  doc.lineWidth(1.25).strokeOpacity(0.45);
  doc.circle(24, 24, 11).stroke(c.cyan);
  doc.strokeOpacity(1);

  const modules = [
    { angle: -90, color: c.violet },
    { angle: 30, color: c.cyan },
    { angle: 150, color: c.green },
  ];
  for (const m of modules) {
    const rad = (m.angle * Math.PI) / 180;
    const mx = 24 + Math.cos(rad) * r;
    const my = 24 + Math.sin(rad) * r;
    doc.lineWidth(0.75).strokeOpacity(0.35);
    doc.moveTo(24, 24).lineTo(mx, my).stroke(m.color);
    doc.strokeOpacity(1);
    doc.circle(mx, my, 2.8).fill(m.color);
  }

  const core = doc.linearGradient(4, 0, 44, 48);
  core.stop(0, c.violetLight).stop(0.45, c.violet).stop(1, c.cyan);
  doc.lineWidth(1.5);
  doc.circle(24, 24, 5.5).fillAndStroke('#0a0e18', core);

  doc.restore();
}
