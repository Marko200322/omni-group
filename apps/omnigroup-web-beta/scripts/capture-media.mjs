import { chromium, devices } from "playwright";
import { mkdir } from "node:fs/promises";

const outDir =
  process.env.BETA_MEDIA_DIR ||
  "/cursor/stores/bc-96f5fb16-df61-45ba-b64b-79040b940896/media/beta-design";
const baseUrl = process.env.BETA_URL || "http://localhost:3020/";

await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();

const desktop = await browser.newPage({
  viewport: { width: 1440, height: 900 },
});
await desktop.goto(baseUrl, { waitUntil: "networkidle" });
await desktop.waitForTimeout(2500);
await desktop.screenshot({
  path: `${outDir}/desktop.png`,
  fullPage: true,
});

const iphone = devices["iPhone 13"];
const mobile = await browser.newContext({ ...iphone });
const mobilePage = await mobile.newPage();
await mobilePage.goto(baseUrl, { waitUntil: "networkidle" });
await mobilePage.waitForTimeout(2500);
await mobilePage.screenshot({
  path: `${outDir}/mobile.png`,
  fullPage: true,
});

const recordPage = await browser.newPage({
  viewport: { width: 1440, height: 900 },
});
await recordPage.goto(baseUrl, { waitUntil: "networkidle" });
const video = await recordPage.video();
await recordPage.waitForTimeout(4000);
await recordPage.close();
if (video) {
  await video.saveAs(`${outDir}/beta.webm`);
}

await browser.close();
console.log("Saved media to", outDir);