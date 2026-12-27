import fs from 'fs';
import path from 'path';
import { crawlSite, type SeoCrawlResult } from '../seo-audit/seo-crawler';
import { seoHttpFetch, type SeoFetcher } from '../seo-audit/seo-http';
import { normalizeSeoSiteUrl } from '../seo-audit/seo-url-guard';
import { A11Y_HTML_RULES, checkPageHtml, type A11yPageResult, type A11ySeverity, type WcagLevel } from './a11y-html-checks';
import { measureAccessibilityLighthouse, type A11yLighthouseResult } from './a11y-lighthouse';

export type AccessibilityAuditIntake = { siteUrl: string };

export type A11yIssue = {
  id: string;
  source: 'html' | 'lighthouse';
  title: string;
  wcag: string[];
  level: WcagLevel;
  severity: A11ySeverity;
  /** Failing elements across all checked pages. */
  occurrences: number;
  pages: string[];
  examples: string[];
  impact: string;
  fix: string;
};

export type AccessibilityAuditMeasurement = {
  version: 1;
  intake: AccessibilityAuditIntake;
  startedAt: string;
  finishedAt: string;
  crawl: {
    startUrl: string;
    origin: string;
    reachable: boolean;
    error: string | null;
    pageLimit: number;
    pageLimitReached: boolean;
    pagesFetched: number;
  };
  pages: A11yPageResult[];
  lighthouse: A11yLighthouseResult[];
  issues: A11yIssue[];
  /** True only when pages were checked and at least one browser (Lighthouse) test ran. */
  complete: boolean;
};

export type A11yMeasurementDeps = {
  fetcher?: SeoFetcher;
  lighthouse?: (url: string) => Promise<A11yLighthouseResult>;
  now?: () => Date;
  maxPages?: number;
  lighthousePages?: number;
};

export const A11Y_DEFAULT_MAX_PAGES = 20;
export const A11Y_DEFAULT_LIGHTHOUSE_PAGES = 3;

/** Reads `metadata.accessibilityAudit` written at checkout; re-normalizes so stored garbage cannot reach the crawler. */
export function readAccessibilityAuditIntake(metadata: unknown): AccessibilityAuditIntake | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = (metadata as Record<string, unknown>).accessibilityAudit;
  if (!raw || typeof raw !== 'object') return null;
  const siteUrl = (raw as Record<string, unknown>).siteUrl;
  if (typeof siteUrl !== 'string' || !siteUrl.trim()) return null;
  try {
    return { siteUrl: normalizeSeoSiteUrl(siteUrl) };
  } catch {
    return null;
  }
}

export async function loadAccessibilityAuditIntake(paymentId: string): Promise<AccessibilityAuditIntake | null> {
  const { query } = await import('../../../../database/connection');
  const { rows } = await query<{ metadata: unknown }>('SELECT metadata FROM payments WHERE id = $1', [paymentId]);
  const meta = rows[0]?.metadata;
  return readAccessibilityAuditIntake(typeof meta === 'string' ? JSON.parse(meta) : meta);
}

const SEVERITY_RANK: Record<A11ySeverity, number> = { high: 0, medium: 1, low: 2 };

function lighthouseSeverity(level: WcagLevel, id: string): A11ySeverity {
  if (level === 'best-practice') return 'low';
  if (['color-contrast', 'image-alt', 'label', 'button-name', 'link-name', 'meta-viewport', 'input-image-alt', 'select-name'].includes(id)) {
    return 'high';
  }
  return 'medium';
}

const LIGHTHOUSE_ONLY_FIX: Record<string, { impact: string; fix: string }> = {
  'color-contrast': {
    impact: 'Visitors with low vision or on a phone in sunlight cannot read the text.',
    fix: 'Raise text contrast to at least 4.5:1 (3:1 for large text); darken the text or lighten the background on the elements listed.',
  },
  'target-size': {
    impact: 'Small tap targets are hard to hit for people with tremors and on phones.',
    fix: 'Make buttons and links at least 24 by 24 CSS pixels, or space them apart.',
  },
  'link-in-text-block': {
    impact: 'Links that differ from text only by colour are invisible to colour-blind visitors.',
    fix: 'Underline links inside paragraphs or give them another non-colour cue.',
  },
  'label-content-name-mismatch': {
    impact: 'Voice-control users say the visible label and nothing happens.',
    fix: 'Make the accessible name start with the visible label text.',
  },
};

/** Merges HTML findings (every crawled page) with Lighthouse failures (key pages) into one ranked list. */
export function buildA11yIssues(pages: A11yPageResult[], lighthouse: A11yLighthouseResult[]): A11yIssue[] {
  const byId = new Map<string, A11yIssue>();
  for (const page of pages) {
    for (const f of page.findings) {
      const rule = A11Y_HTML_RULES[f.ruleId];
      if (!rule) continue;
      const issue =
        byId.get(rule.id) ??
        ({
          id: rule.id,
          source: 'html',
          title: rule.title,
          wcag: rule.wcag,
          level: rule.level,
          severity: rule.severity,
          occurrences: 0,
          pages: [],
          examples: [],
          impact: rule.impact,
          fix: rule.fix,
        } satisfies A11yIssue);
      issue.occurrences += f.count;
      if (!issue.pages.includes(page.url)) issue.pages.push(page.url);
      for (const e of f.examples) if (issue.examples.length < 5 && !issue.examples.includes(e)) issue.examples.push(e);
      byId.set(rule.id, issue);
    }
  }
  const htmlEquivalent: Record<string, string> = {
    'image-alt': 'image-alt',
    'input-image-alt': 'input-image-alt',
    'link-name': 'link-name',
    'button-name': 'button-name',
    label: 'form-label',
    'frame-title': 'frame-title',
    'html-has-lang': 'html-lang',
    'html-lang-valid': 'html-lang',
    'document-title': 'document-title',
    'meta-viewport': 'meta-viewport-zoom',
    'meta-refresh': 'meta-refresh',
    bypass: 'bypass-blocks',
    'heading-order': 'heading-order',
    'empty-heading': 'empty-heading',
    'aria-hidden-focus': 'aria-hidden-focus',
    'video-caption': 'video-captions',
    tabindex: 'positive-tabindex',
  };
  for (const run of lighthouse) {
    if (run.status !== 'measured') continue;
    for (const f of run.failures) {
      const htmlId = htmlEquivalent[f.id];
      const existing = (htmlId ? byId.get(htmlId) : undefined) ?? byId.get(`lh:${f.id}`);
      if (existing) {
        if (!existing.pages.includes(run.url)) existing.pages.push(run.url);
        // HTML checks already counted their own elements; only browser-found issues add up across pages.
        if (existing.source === 'lighthouse') existing.occurrences += f.elements;
        continue;
      }
      const extra = LIGHTHOUSE_ONLY_FIX[f.id];
      byId.set(`lh:${f.id}`, {
        id: f.id,
        source: 'lighthouse',
        title: f.title,
        wcag: f.wcag,
        level: f.level,
        severity: lighthouseSeverity(f.level, f.id),
        occurrences: f.elements,
        pages: [run.url],
        examples: f.selectors.slice(0, 5),
        impact: extra?.impact ?? 'Reported by the browser test (axe-core); see the elements listed.',
        fix: extra?.fix ?? 'Fix the elements listed so the rule passes, then re-test the page.',
      });
    }
  }
  return [...byId.values()].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.pages.length - a.pages.length || b.occurrences - a.occurrences,
  );
}

/** Home page plus the next distinct HTML pages, so the browser test covers more than one template. */
export function pickLighthousePages(pages: A11yPageResult[], limit: number): string[] {
  const out: string[] = [];
  const seenPaths = new Set<string>();
  for (const p of pages) {
    let key: string;
    try {
      key = new URL(p.url).pathname.split('/').filter(Boolean)[0] ?? '';
    } catch {
      continue;
    }
    if (seenPaths.has(key)) continue;
    seenPaths.add(key);
    out.push(p.url);
    if (out.length >= limit) break;
  }
  return out;
}

export async function runAccessibilityAuditMeasurement(
  intake: AccessibilityAuditIntake,
  deps: A11yMeasurementDeps = {},
): Promise<AccessibilityAuditMeasurement> {
  const now = deps.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const baseFetcher = deps.fetcher ?? seoHttpFetch;
  const htmlByUrl = new Map<string, string>();
  const recordingFetcher: SeoFetcher = async (url, opts) => {
    const res = await baseFetcher(url, opts);
    if ((opts?.method ?? 'GET') === 'GET' && res.status === 200 && /html/i.test(res.contentType || 'text/html') && !res.truncated) {
      htmlByUrl.set(url, res.body);
    }
    return res;
  };
  const maxPages = deps.maxPages ?? A11Y_DEFAULT_MAX_PAGES;
  const crawl: SeoCrawlResult = await crawlSite(intake.siteUrl, {
    fetcher: recordingFetcher,
    maxPages,
    maxLinkChecks: 0,
    now,
  });

  const pages: A11yPageResult[] = [];
  for (const p of crawl.pages) {
    if (p.status !== 200) continue;
    const html = htmlByUrl.get(p.url) ?? htmlByUrl.get(p.finalUrl);
    if (!html || !/html/i.test(p.contentType || 'text/html')) continue;
    pages.push(checkPageHtml(p.finalUrl || p.url, html));
  }

  const lighthouse: A11yLighthouseResult[] = [];
  const runLighthouse = deps.lighthouse ?? ((u: string) => measureAccessibilityLighthouse(u));
  // Sequential: parallel browser runs on one server slow each other down and time out.
  for (const url of pickLighthousePages(pages, deps.lighthousePages ?? A11Y_DEFAULT_LIGHTHOUSE_PAGES)) {
    lighthouse.push(await runLighthouse(url));
  }

  return {
    version: 1,
    intake,
    startedAt,
    finishedAt: now().toISOString(),
    crawl: {
      startUrl: crawl.startUrl,
      origin: crawl.origin,
      reachable: !crawl.error && pages.length > 0,
      error: crawl.error ?? (pages.length ? null : 'no HTML page answered with status 200'),
      pageLimit: crawl.pageLimit,
      pageLimitReached: crawl.pageLimitReached,
      pagesFetched: crawl.pages.length,
    },
    pages,
    lighthouse,
    issues: buildA11yIssues(pages, lighthouse),
    complete: pages.length > 0 && lighthouse.some((l) => l.status === 'measured'),
  };
}

const FRESH_COMPLETE_MS = 6 * 60 * 60 * 1000;
const FRESH_INCOMPLETE_MS = 15 * 60 * 1000;

/** QA retries re-run the handler; reuse one measurement per payment so retries report the same numbers. */
export async function getOrRunAccessibilityAuditMeasurement(
  intake: AccessibilityAuditIntake,
  cacheFile: string,
  deps: A11yMeasurementDeps = {},
): Promise<{ measurement: AccessibilityAuditMeasurement; cached: boolean }> {
  const now = deps.now ?? (() => new Date());
  try {
    const prev = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as AccessibilityAuditMeasurement;
    const age = now().getTime() - new Date(prev.finishedAt).getTime();
    const sameIntake = prev.intake?.siteUrl === intake.siteUrl;
    if (prev.version === 1 && sameIntake && age >= 0 && age < (prev.complete ? FRESH_COMPLETE_MS : FRESH_INCOMPLETE_MS)) {
      return { measurement: prev, cached: true };
    }
  } catch {
    /* no usable cache */
  }
  const measurement = await runAccessibilityAuditMeasurement(intake, deps);
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(measurement));
  return { measurement, cached: false };
}

const csvCell = (v: unknown): string => {
  const s = v == null ? '' : Array.isArray(v) ? v.join(' | ') : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per issue per page; examples are element descriptions, never page text. */
export function issuesCsv(m: AccessibilityAuditMeasurement): string {
  const header = ['issue', 'source', 'wcag', 'level', 'priority', 'page', 'occurrences_on_page', 'examples', 'fix'];
  const rows: string[] = [];
  for (const issue of m.issues) {
    for (const page of issue.pages) {
      const htmlFinding = m.pages.find((p) => p.url === page)?.findings.find((f) => f.ruleId === issue.id);
      const lhRun = m.lighthouse.find((l) => l.url === page && l.status === 'measured');
      const lhFinding = lhRun?.status === 'measured' ? lhRun.failures.find((f) => f.id === issue.id) : undefined;
      const count = htmlFinding?.count ?? (lhFinding ? lhFinding.elements : '');
      const examples = htmlFinding?.examples ?? lhFinding?.selectors ?? [];
      rows.push(
        [issue.title, issue.source, issue.wcag.join(' '), issue.level, issue.severity, page, count, examples, issue.fix]
          .map(csvCell)
          .join(','),
      );
    }
  }
  return [header.join(','), ...rows].join('\n') + '\n';
}
