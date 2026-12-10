import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dest = __dirname;

const shots = [
  { url: 'https://omnigrouptech.com/', file: 'real-01-home.png' },
  { url: 'https://omnigrouptech.com/pricing', file: 'real-02-pricing.png', scrollY: 420 },
  { url: 'https://omnigrouptech.com/solutions', file: 'real-03-solutions.png' },
  { url: 'https://omnigrouptech.com/products', file: 'real-04-products.png' },
  {
    url: 'https://omnigrouptech.com/sites/education-studio-33029db401ff-mvmwz5zn',
    file: 'real-05-live-site.png',
  },
];

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});

async function dismissCookies() {
  const accept = page.getByRole('button', { name: /Accept analytics|Essential only/i });
  if ((await accept.count()) > 0) {
    await accept.first().click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.evaluate(() => {
    document.querySelector('[aria-label="Cookie notice"]')?.remove();
  }).catch(() => {});
}

for (const shot of shots) {
  console.log('goto', shot.url);
  await page.goto(shot.url, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(1200);
  await dismissCookies();
  if (shot.scrollY) {
    await page.evaluate((y) => window.scrollTo(0, y), shot.scrollY);
    await page.waitForTimeout(600);
  }
  const out = path.join(dest, shot.file);
  await page.screenshot({ path: out, type: 'png' });
  console.log('wrote', out, fs.statSync(out).size);
}

// Dedicated Omi panel shot on home
console.log('omi panel shot');
await page.goto('https://omnigrouptech.com/', { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForTimeout(1000);
await dismissCookies();
const omiBtn = page.getByRole('button', { name: /Ask Omi/i });
if ((await omiBtn.count()) > 0) {
  await omiBtn.first().click({ force: true });
  await page.waitForTimeout(2000);
}
const omiOut = path.join(dest, 'real-06-omi.png');
await page.screenshot({ path: omiOut, type: 'png' });
console.log('wrote', omiOut, fs.statSync(omiOut).size);

await browser.close();
console.log('done');
