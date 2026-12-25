import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(root, "..");
const out = path.join(appRoot, "public", "hero-fallback.webp");
const baseUrl = process.env.BETA_URL || "http://localhost:3020/";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.mouse.click(700, 450);
await page.waitForTimeout(6000);
const hero = page.locator(".hero-visual-bleed").first();
await mkdir(path.dirname(out), { recursive: true });
await hero.screenshot({ path: out, type: "webp", quality: 82 });
await browser.close();
console.log("Wrote", out);