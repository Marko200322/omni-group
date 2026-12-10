import { writeFileSync, mkdirSync } from 'fs';
const urls = [
  'https://omnigrouptech.com/pricing',
  'https://omnigrouptech.com/services',
  'https://omnigrouptech.com/products',
  'https://omnigrouptech.com/solutions',
  'https://omnigrouptech.com/',
];
const out = [];
for (const url of urls) {
  const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
  const html = await res.text();
  const fffd = (html.match(/\uFFFD/g) || []).length;
  const latin1Em = (html.match(/â€”|â€“|â€˜|â€™|ï¿½/g) || []).length;
  const pdfCtx = [];
  let i = 0;
  while ((i = html.indexOf('PDF report', i)) !== -1 && pdfCtx.length < 3) {
    pdfCtx.push(html.slice(Math.max(0, i - 10), i + 80));
    i += 10;
  }
  // any span with replacement
  const badSpans = [...html.matchAll(/<span>([^<]*\uFFFD[^<]*)<\/span>/g)].map(m => m[1]).slice(0, 20);
  out.push({ url, status: res.status, len: html.length, fffd, latin1Em, pdfCtx, badSpans });
  console.log(url, 'fffd', fffd, 'latin1Em', latin1Em, 'pdf', pdfCtx[0] || 'none');
}
mkdirSync('docs/evidence/_marko-1.2-public-fix-20261025', { recursive: true });
writeFileSync('docs/evidence/_marko-1.2-public-fix-20261025/public-fffd-scan.json', JSON.stringify(out, null, 2));
