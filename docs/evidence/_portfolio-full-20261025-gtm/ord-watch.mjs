import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const POLL_MS = 3 * 60 * 1000;
const MAX_MS = 45 * 60 * 1000;
const TARGET_PACKS = 23;
const MOST_THRESHOLD = 20;

const ORD_RE = /ORD-[0-9A-F]{6}-[0-9A-F]{4}/gi;
const META_RE = /shortRef|uniquenessBrief/;

function listPackDirs() {
  return fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

function scanPack(dirName) {
  const packPath = path.join(ROOT, dirName);
  const files = [];
  for (const ent of fs.readdirSync(packPath, { withFileTypes: true })) {
    if (!ent.isFile()) continue;
    const ext = path.extname(ent.name).toLowerCase();
    if (ext !== ".md" && ext !== ".json") continue;
    files.push(path.join(packPath, ent.name));
  }
  let sampleOrd = null;
  let viaMeta = false;
  let deliverableDocWithOrd = false;
  for (const fp of files) {
    let text;
    try {
      text = fs.readFileSync(fp, "utf8");
    } catch {
      continue;
    }
    if (META_RE.test(text)) viaMeta = true;
    const hits = text.match(ORD_RE);
    if (hits?.length) {
      if (!sampleOrd) sampleOrd = hits[0].toUpperCase();
      if (fp.endsWith(".md")) deliverableDocWithOrd = true;
    }
  }
  const hasOrd = Boolean(sampleOrd) || viaMeta;
  return { files: files.length, hasOrd, deliverableDocWithOrd, sampleOrd, viaMeta };
}

function writeReport(rows, note) {
  const bound = rows.filter((r) => r.hasOrd && r.deliverableDocWithOrd).length;
  const ordOnlyJob = rows.filter((r) => r.hasOrd && !r.deliverableDocWithOrd).length;
  const missing = rows.filter((r) => !r.hasOrd).length;
  const lines = [
    "# ORD / uniqueness check",
    "",
    `Generated: ${new Date().toISOString()}`,
    note,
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
}

const start = Date.now();
let lastCount = 0;

while (Date.now() - start < MAX_MS) {
  const hasSummary = fs.existsSync(path.join(ROOT, "SUMMARY.json"));
  const dirs = listPackDirs();
  const rows = dirs.map((name) => ({ name, ...scanPack(name) }));
  const withArtifacts = rows.filter((r) => r.files > 0).length;
  const ready =
    hasSummary ||
    withArtifacts >= MOST_THRESHOLD ||
    (withArtifacts >= TARGET_PACKS && rows.length >= TARGET_PACKS);

  writeReport(
    rows,
    `Poll: folders=${dirs.length}, with md/json=${withArtifacts}, SUMMARY=${hasSummary ? "yes" : "no"}`
  );

  if (ready && withArtifacts >= MOST_THRESHOLD) {
    console.log("STOP: ready");
    break;
  }
  if (ready && hasSummary) {
    console.log("STOP: summary");
    break;
  }
  if (withArtifacts === lastCount && withArtifacts >= TARGET_PACKS) {
    console.log("STOP: stable full set");
    break;
  }
  lastCount = withArtifacts;
  const remain = MAX_MS - (Date.now() - start);
  if (remain <= 0) break;
  console.log(`sleep ${POLL_MS / 1000}s (${withArtifacts}/${TARGET_PACKS} packs with files)`);
  await new Promise((r) => setTimeout(r, Math.min(POLL_MS, remain)));
}

// final pass
const dirs = listPackDirs();
const rows = dirs.map((name) => ({ name, ...scanPack(name) }));
writeReport(rows, `Final scan after ${Math.round((Date.now() - start) / 1000)}s`);
