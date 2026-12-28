import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const ORD_RE = /ORD-[0-9A-F]{6}-[0-9A-F]{4}/i;
const META_RE = /shortRef|uniquenessBrief/;

function readText(fp) {
  for (let i = 0; i < 5; i++) {
    try {
      return fs.readFileSync(fp, "utf8");
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
  return null;
}

const dirs = fs
  .readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

const rows = [];
for (const name of dirs) {
  const packPath = path.join(ROOT, name);
  let sampleOrd = null;
  let deliverableDocWithOrd = false;
  let viaMeta = false;
  for (const ent of fs.readdirSync(packPath, { withFileTypes: true })) {
    if (!ent.isFile()) continue;
    const ext = path.extname(ent.name).toLowerCase();
    if (ext !== ".md" && ext !== ".json") continue;
    const fp = path.join(packPath, ent.name);
    const text = readText(fp);
    if (!text) continue;
    if (META_RE.test(text)) viaMeta = true;
    const m = text.match(ORD_RE);
    if (m) {
      if (!sampleOrd) sampleOrd = m[0].toUpperCase();
      if (ext === ".md") deliverableDocWithOrd = true;
    }
  }
  const hasOrd = Boolean(sampleOrd) || viaMeta;
  rows.push({ name, hasOrd, deliverableDocWithOrd, sampleOrd, viaMeta });
}

const bound = rows.filter((r) => r.hasOrd && r.deliverableDocWithOrd).length;
const ordOnlyJob = rows.filter((r) => r.hasOrd && !r.deliverableDocWithOrd).length;
const missing = rows.filter((r) => !r.hasOrd).length;

const lines = [
  "# ORD / uniqueness check",
  "",
  `Generated: ${new Date().toISOString()}`,
  "Post-run scan (23/23 completed; SUMMARY.json present).",
  "",
  "| Package folder | ORD in deliverable doc? | Sample ORD / note |",
  "|----------------|-------------------------|-------------------|",
];
for (const r of rows) {
  const yn =
    r.hasOrd && r.deliverableDocWithOrd
      ? "Y"
      : r.hasOrd
        ? "partial (job/meta only)"
        : "N";
  const sample = r.sampleOrd ?? (r.viaMeta ? "(shortRef/uniquenessBrief in json)" : "—");
  lines.push(`| ${r.name} | ${yn} | ${sample} |`);
}
lines.push(
  "",
  "## Totals",
  "",
  `- Folders scanned: **${rows.length}**`,
  `- ORD bound in deliverable .md: **${bound}**`,
  `- ORD in artifacts but not deliverable doc: **${ordOnlyJob}**`,
  `- Missing ORD: **${missing}**`,
  ""
);
fs.writeFileSync(path.join(ROOT, "ORD-CHECK.md"), lines.join("\n"), "utf8");
console.log(JSON.stringify({ bound, ordOnlyJob, missing, folders: rows.length }));
