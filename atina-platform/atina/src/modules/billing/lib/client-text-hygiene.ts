import fs from 'fs';
import path from 'path';
import type { FulfillmentArtifact } from './deliverable-handlers/types';

export type ClientTextFinding = {
  file: string;
  rule: string;
  sample: string;
};

type Rule = {
  id: string;
  re: RegExp;
  /** Files where the pattern is expected content (e.g. env maps in an integration config). */
  allowFile?: RegExp;
};

const TEXT_EXTENSIONS = new Set(['.md', '.txt', '.json', '.html', '.htm', '.csv']);
const MAX_SCAN_BYTES = 2 * 1024 * 1024;

const RULES: Rule[] = [
  { id: 'placeholder', re: /\bTODO\b|\bFIXME\b|\bTBD\b|lorem ipsum|\[(?:insert|placeholder|your company)[^\]]*\]/i },
  { id: 'unrendered_value', re: /\[object Object\]|(?:[:=]\s*|\$\{)undefined\b|\bNaN\b|\$\{[^}\n]{1,60}\}/ },
  { id: 'mojibake', re: /Ã[\u0080-\u00BF]|Â[\u0080-\u00BF]|â€[\u0080-\u00BF™œ“”˜]|\uFFFD|Ä[\u0080-\u0091]|Å[\u0080-\u00BE]/ },
  {
    id: 'internal_note',
    re: /research_data|verticalSlug|deterministic baseline|Quality gates used|Outreach hooks validated|no platform resale|Task rows alone|Titanis|proxy warm-?up|Math\.random|\((?:client-hunter|titanis|craftor|scraper|proxy-rotation|omnitube|template-engine|deal-offer|ai-rag|ai-memory)\)/i,
  },
  {
    id: 'env_flag',
    re: /\b[A-Z][A-Z0-9]+_[A-Z0-9_]*\*|\b[A-Z][A-Z0-9]*_(?:API_KEY|SECRET|ACCESS_TOKEN|LIVE_SYNC|ENABLED|ROLLOUT_PHASE)\b/,
    allowFile: /integration-config|integration-onboarding|software_handoff|\.env|scaffold|readme/i,
  },
  { id: 'brand', re: /\bAtina\b|\bOmni Group(?! Tech)\b|\bOmnigroup\b|\bOmni Grupa\b/ },
  {
    id: 'wrong_language',
    re: /\b(?:nakon plaćanja|nakon placanja|mesečni|mesecni|nedeljni izveštaj|izveštaj|usluge za|podrška|uključeno|klijenta)\b/i,
  },
];

export function scanClientText(text: string, filename = ''): ClientTextFinding[] {
  const findings: ClientTextFinding[] = [];
  for (const rule of RULES) {
    if (rule.allowFile?.test(filename)) continue;
    const m = text.match(rule.re);
    if (!m) continue;
    const at = m.index ?? 0;
    const sample = text.slice(Math.max(0, at - 30), at + m[0].length + 30).replace(/\s+/g, ' ').trim();
    findings.push({ file: filename, rule: rule.id, sample });
  }
  return findings;
}

export function scanArtifactsForClientHygiene(artifacts: FulfillmentArtifact[]): {
  scannedFiles: number;
  findings: ClientTextFinding[];
} {
  let scannedFiles = 0;
  const findings: ClientTextFinding[] = [];
  for (const a of artifacts) {
    const ext = path.extname(a.filename).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext) || !a.storagePath) continue;
    let text: string;
    try {
      const stat = fs.statSync(a.storagePath);
      if (!stat.isFile() || stat.size > MAX_SCAN_BYTES) continue;
      text = fs.readFileSync(a.storagePath, 'utf8');
    } catch {
      continue;
    }
    scannedFiles += 1;
    findings.push(...scanClientText(text, a.filename));
  }
  return { scannedFiles, findings };
}
