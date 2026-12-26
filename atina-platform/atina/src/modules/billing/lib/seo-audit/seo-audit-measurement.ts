import fs from 'fs';
import path from 'path';
import { crawlSite, type SeoCrawlResult } from './seo-crawler';
import { seoHttpFetch, type SeoFetcher } from './seo-http';
import { measurePerformance, type SeoPerformanceResult } from './seo-performance';
import {
  computeTermGap,
  detectIssues,
  siteTopicText,
  summarizeSite,
  type SeoIssue,
  type SeoSiteSummary,
  type SeoTermGap,
} from './seo-analysis';
import { normalizeCompetitorUrls, normalizeSeoSiteUrl } from './seo-url-guard';

export type SeoAuditIntake = { siteUrl: string; competitorUrls: string[] };

export type SeoMeasuredSite = {
  url: string;
  crawl: SeoCrawlResult;
  performance: SeoPerformanceResult;
  summary: SeoSiteSummary;
};

export type SeoAuditMeasurement = {
  version: 1;
  intake: SeoAuditIntake;
  startedAt: string;
  finishedAt: string;
  site: SeoMeasuredSite;
  competitors: SeoMeasuredSite[];
  issues: SeoIssue[];
  termGap: SeoTermGap[];
  /** True only when the client site was crawled and its performance was really measured. */
  complete: boolean;
};

export type SeoMeasurementDeps = {
  fetcher?: SeoFetcher;
  measure?: (url: string) => Promise<SeoPerformanceResult>;
  now?: () => Date;
  clientMaxPages?: number;
  competitorMaxPages?: number;
};

/** Reads `metadata.seoAudit` written at checkout; tolerates legacy/garbage input by re-normalizing. */
export function readSeoAuditIntake(metadata: unknown): SeoAuditIntake | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = (metadata as Record<string, unknown>).seoAudit;
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.siteUrl !== 'string' || !r.siteUrl.trim()) return null;
  try {
    const siteUrl = normalizeSeoSiteUrl(r.siteUrl);
    const competitorUrls = Array.isArray(r.competitorUrls)
      ? normalizeCompetitorUrls(r.competitorUrls.filter((u): u is string => typeof u === 'string'), siteUrl)
      : [];
    return { siteUrl, competitorUrls };
  } catch {
    return null;
  }
}

export async function loadSeoAuditIntake(paymentId: string): Promise<SeoAuditIntake | null> {
  const { query } = await import('../../../../database/connection');
  const { rows } = await query<{ metadata: unknown }>('SELECT metadata FROM payments WHERE id = $1', [paymentId]);
  const meta = rows[0]?.metadata;
  return readSeoAuditIntake(typeof meta === 'string' ? JSON.parse(meta) : meta);
}

async function measureSite(
  url: string,
  maxPages: number,
  maxLinkChecks: number,
  deps: SeoMeasurementDeps,
): Promise<SeoMeasuredSite> {
  const fetcher = deps.fetcher ?? seoHttpFetch;
  const crawl = await crawlSite(url, { fetcher, maxPages, maxLinkChecks, now: deps.now });
  const target = crawl.pages[0]?.status === 200 ? crawl.pages[0].finalUrl : url;
  const performance = crawl.error
    ? ({
        status: 'not_measured',
        url,
        attempted: [],
        reason: `Site unreachable: ${crawl.error}`,
        attemptedAt: (deps.now ?? (() => new Date()))().toISOString(),
      } as SeoPerformanceResult)
    : await (deps.measure ?? ((u: string) => measurePerformance(u)))(target);
  return { url, crawl, performance, summary: summarizeSite(crawl, performance) };
}

export async function runSeoAuditMeasurement(
  intake: SeoAuditIntake,
  deps: SeoMeasurementDeps = {},
): Promise<SeoAuditMeasurement> {
  const now = deps.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const site = await measureSite(intake.siteUrl, deps.clientMaxPages ?? 30, 80, deps);
  // Sequential on purpose: parallel Lighthouse runs compete for CPU and skew each other's numbers.
  const competitors: SeoMeasuredSite[] = [];
  for (const url of intake.competitorUrls) {
    competitors.push(await measureSite(url, deps.competitorMaxPages ?? 8, 20, deps));
  }
  const termGap = computeTermGap(
    siteTopicText(site.crawl),
    competitors.filter((c) => c.crawl.pages.length).map((c) => siteTopicText(c.crawl)),
  );
  return {
    version: 1,
    intake,
    startedAt,
    finishedAt: now().toISOString(),
    site,
    competitors,
    issues: detectIssues(site.crawl, site.performance),
    termGap,
    complete: site.summary.reachable && site.performance.status === 'measured',
  };
}

const FRESH_COMPLETE_MS = 6 * 60 * 60 * 1000;
const FRESH_INCOMPLETE_MS = 15 * 60 * 1000;

/**
 * QA retries re-run the handler several times per order; reuse one measurement per payment so the
 * buyer's site is not re-crawled on every retry, and so every retry reports the same numbers.
 */
export async function getOrRunSeoAuditMeasurement(
  intake: SeoAuditIntake,
  cacheFile: string,
  deps: SeoMeasurementDeps = {},
): Promise<{ measurement: SeoAuditMeasurement; cached: boolean }> {
  const now = deps.now ?? (() => new Date());
  try {
    const prev = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as SeoAuditMeasurement;
    const age = now().getTime() - new Date(prev.finishedAt).getTime();
    const sameIntake = JSON.stringify(prev.intake) === JSON.stringify(intake);
    if (prev.version === 1 && sameIntake && age >= 0 && age < (prev.complete ? FRESH_COMPLETE_MS : FRESH_INCOMPLETE_MS)) {
      return { measurement: prev, cached: true };
    }
  } catch {
    /* no usable cache */
  }
  const measurement = await runSeoAuditMeasurement(intake, deps);
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(measurement));
  return { measurement, cached: false };
}

/** Client-facing JSON: drops the raw text we only keep for the term comparison. */
export function measurementForDelivery(m: SeoAuditMeasurement): unknown {
  const stripSite = (s: SeoMeasuredSite) => ({
    ...s,
    crawl: { ...s.crawl, pages: s.crawl.pages.map(({ topicText: _t, ...rest }) => rest) },
  });
  return { ...m, site: stripSite(m.site), competitors: m.competitors.map(stripSite) };
}

const csvCell = (v: unknown): string => {
  const s = v == null ? '' : Array.isArray(v) ? v.join(' | ') : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function pagesCsv(crawl: SeoCrawlResult): string {
  const header = [
    'url', 'final_url', 'status', 'redirect_hops', 'ttfb_ms', 'bytes', 'depth', 'title', 'title_length',
    'meta_description', 'meta_description_length', 'h1', 'h1_count', 'canonical', 'meta_robots', 'word_count',
    'images', 'images_missing_alt', 'structured_data', 'internal_links', 'external_links', 'error',
  ];
  const rows = crawl.pages.map((p) =>
    [
      p.url, p.finalUrl, p.status, p.redirectHops, p.ttfbMs, p.bytes, p.depth, p.title, p.title?.length ?? 0,
      p.metaDescription, p.metaDescription?.length ?? 0, p.h1, p.h1.length, p.canonical, p.metaRobots, p.wordCount,
      p.imagesTotal, p.imagesMissingAlt, p.structuredDataTypes, p.internalLinks, p.externalLinks, p.error ?? '',
    ].map(csvCell).join(','),
  );
  return [header.join(','), ...rows].join('\n') + '\n';
}
