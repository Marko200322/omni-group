import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const OUT =
  '/cursor/stores/bc-96f5fb16-df61-45ba-b64b-79040b940896/media/omi-guided-checkout/ask-omi-with-cookie-banner.png';
const BASE = process.env.OMNI_WEB_BASE || 'http://127.0.0.1:3012';

async function main() {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    storageState: undefined,
  });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    try {
      localStorage.removeItem('ogt_cookie_consent');
    } catch {
      /* ignore */
    }
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('dialog', { name: 'Cookie notice' }).waitFor({ timeout: 15000 });
  const ask = page.getByRole('button', { name: /^Ask / });
  await ask.click({ timeout: 10000 });
  await page.getByRole('dialog', { name: /Omi chat/i }).waitFor({ timeout: 15000 });
  await page.screenshot({ path: OUT, fullPage: false });
  console.log('Saved', OUT);
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});