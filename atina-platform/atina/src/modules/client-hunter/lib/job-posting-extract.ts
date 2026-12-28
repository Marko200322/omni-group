/**
 * Extract individual job postings (and the company that is hiring) from a scraped job-board page.
 * The board itself is never a lead: only `hiringOrganization` from schema.org JobPosting data counts.
 */

import { JOB_BOARD_PLATFORMS, type JobBoardPlatform } from '../data/job-board-catalog';

export type ExtractedJobPosting = {
  title: string | null;
  companyName: string;
  companyUrl: string | null;
  city: string | null;
  postingUrl: string | null;
  datePosted: string | null;
  description: string | null;
  /** Page the posting was read from (lawful-basis / provenance log). */
  sourceUrl: string;
};

export type HiringCompanyResolution = {
  postings: ExtractedJobPosting[];
  skipped: Array<{ reason: 'no_company' | 'platform_self' | 'job_board_operator' | 'duplicate'; companyName?: string | null }>;
};

const ASSET_EXT = /\.(js|mjs|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|map|json|xml)(\?|#|$)/i;

export function isAssetUrl(url: string): boolean {
  return ASSET_EXT.test(url);
}

function asString(v: unknown): string | null {
  if (typeof v === 'string') {
    const t = v.trim();
    return t ? t : null;
  }
  return null;
}

function stripHtml(s: string | null): string | null {
  if (!s) return null;
  const t = s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 1200) : null;
}

function first<T>(v: T | T[] | undefined | null): T | undefined {
  if (Array.isArray(v)) return v[0];
  return v ?? undefined;
}

function hostOf(url: string | null | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Registrable domain for hunt de-dupe. A naive last-two-labels split treats every
 * `.co.uk` / `.com.au` host as the same site (`co.uk`, `com.au`), so UK/AU employers
 * were dropped as the job board itself.
 */
const MULTI_PART_SECOND_LEVEL = new Set([
  'co', 'com', 'org', 'net', 'ac', 'gov', 'gob', 'edu', 'ltd', 'plc', 'me', 'or', 'ne', 'go',
]);

export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const tld = parts[parts.length - 1] ?? '';
  const sld = parts[parts.length - 2] ?? '';
  if (tld.length === 2 && MULTI_PART_SECOND_LEVEL.has(sld)) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

function collectJobPostingNodes(node: unknown, out: Record<string, unknown>[], depth = 0): void {
  if (!node || depth > 6) return;
  if (Array.isArray(node)) {
    for (const n of node) collectJobPostingNodes(n, out, depth + 1);
    return;
  }
  if (typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  const type = obj['@type'];
  const types = Array.isArray(type) ? type : [type];
  if (types.some((t) => typeof t === 'string' && t.toLowerCase() === 'jobposting')) {
    out.push(obj);
    return;
  }
  for (const key of ['@graph', 'itemListElement', 'item', 'mainEntity']) {
    if (key in obj) collectJobPostingNodes(obj[key], out, depth + 1);
  }
}

function toPosting(node: Record<string, unknown>, sourceUrl: string): ExtractedJobPosting | null {
  const org = first(node.hiringOrganization as unknown) as Record<string, unknown> | string | undefined;
  const companyName = typeof org === 'string' ? asString(org) : asString(org?.name);
  if (!companyName) return null;
  const companyUrl = typeof org === 'object' && org ? asString(org.sameAs) ?? asString(org.url) : null;
  const location = first(node.jobLocation as unknown) as Record<string, unknown> | undefined;
  const address = (location?.address ?? null) as Record<string, unknown> | null;
  const rawUrl = asString(node.url);
  const postingUrl = rawUrl && !isAssetUrl(rawUrl) ? rawUrl : null;
  return {
    title: asString(node.title),
    companyName,
    companyUrl,
    city: address ? asString(address.addressLocality) : null,
    postingUrl,
    datePosted: asString(node.datePosted),
    description: stripHtml(asString(node.description)),
    sourceUrl: postingUrl ?? sourceUrl,
  };
}

/** Parse schema.org JobPosting entries from `<script type="application/ld+json">` blocks. */
export function extractJobPostingsFromHtml(html: string, pageUrl: string): ExtractedJobPosting[] {
  const out: ExtractedJobPosting[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const nodes: Record<string, unknown>[] = [];
    collectJobPostingNodes(parsed, nodes);
    for (const n of nodes) {
      const p = toPosting(n, pageUrl);
      if (p) out.push(p);
    }
  }
  return out;
}

function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const PLATFORM_NAME_STOPWORDS = new Set([
  'jobs', 'job', 'global', 'germany', 'austria', 'switzerland', 'uk', 'france', 'de', 'at', 'ch', 'the',
]);

function platformBrandTokens(platform: Pick<JobBoardPlatform, 'name' | 'slug' | 'seedUrl'>): string[] {
  const tokens = new Set<string>();
  for (const t of normalizeName(platform.name).split(' ')) {
    if (t.length >= 3 && !PLATFORM_NAME_STOPWORDS.has(t)) tokens.add(t);
  }
  const host = hostOf(platform.seedUrl);
  const label = host.split('.').filter((p) => p.length >= 3 && !['com', 'www'].includes(p))[0];
  if (label) tokens.add(label);
  return [...tokens];
}

/** True when the "company" on a posting is actually the job board (or its recruiting arm). */
export function isPlatformSelf(
  companyName: string | null | undefined,
  companyUrl: string | null | undefined,
  platform: Pick<JobBoardPlatform, 'name' | 'slug' | 'seedUrl'>,
): boolean {
  if (!companyName) return true;
  const name = normalizeName(companyName);
  if (!name) return true;
  if (name === normalizeName(platform.name)) return true;
  const nameTokens = new Set(name.split(' '));
  if (platformBrandTokens(platform).some((t) => nameTokens.has(t))) return true;
  const platformHost = hostOf(platform.seedUrl);
  const companyHost = hostOf(companyUrl);
  if (platformHost && companyHost) {
    if (registrableDomain(platformHost) === registrableDomain(companyHost)) return true;
  }
  return false;
}

const COMPANY_NOISE_WORDS = new Set([
  ...PLATFORM_NAME_STOPWORDS,
  'gmbh', 'mbh', 'ag', 'se', 'kg', 'co', 'ug', 'ltd', 'limited', 'inc', 'llc', 'plc', 'corp', 'corporation',
  'company', 'unlimited', 'sa', 'sas', 'sarl', 'bv', 'nv', 'ab', 'as', 'oy', 'spa', 'srl', 'doo', 'group',
  'holding', 'worldwide', 'international', 'europe', 'deutschland', 'osterreich', 'schweiz', 'jobb', 'board',
  'usa', 'canada', 'mexico', 'brazil', 'australia', 'india', 'singapore', 'japan', 'belgium', 'sweden',
  'norway', 'denmark', 'netherlands', 'spain', 'italy', 'poland', 'romania', 'ireland', 'com', 'net',
]);

function coreBrand(name: string): string {
  return normalizeName(name.replace(/\(.*?\)/g, ' '))
    .split(' ')
    .filter((t) => t && !COMPANY_NOISE_WORDS.has(t))
    .join(' ');
}

const rootDomain = (h: string) => registrableDomain(h);

/**
 * True when the company is the operator of ANY catalog job board (e.g. StepStone GmbH advertising on Indeed).
 * Stricter than isPlatformSelf (exact core brand or same root domain) so ordinary employers whose names
 * share a word with a board ("Next", "Lever", "Greenhouse") are kept.
 */
export function isJobBoardOperator(
  companyName: string | null | undefined,
  companyUrl: string | null | undefined,
  platforms: ReadonlyArray<Pick<JobBoardPlatform, 'name' | 'seedUrl'>> = JOB_BOARD_PLATFORMS,
): boolean {
  const core = companyName ? coreBrand(companyName) : '';
  const companyHost = hostOf(companyUrl);
  return platforms.some((p) => {
    const pCore = coreBrand(p.name);
    if (core && pCore.length >= 4 && core === pCore) return true;
    const pHost = hostOf(p.seedUrl);
    return Boolean(companyHost && pHost && rootDomain(companyHost) === rootDomain(pHost));
  });
}

/** Normalize scrape output from the gateway (`jobPostings`) or raw `html` into hiring companies only. */
export function resolveHiringCompanies(
  scrape: Record<string, unknown> | null | undefined,
  platform: Pick<JobBoardPlatform, 'name' | 'slug' | 'seedUrl'>,
  limit = 10,
): HiringCompanyResolution {
  const result: HiringCompanyResolution = { postings: [], skipped: [] };
  if (!scrape) return result;
  const pageUrl = asString(scrape.url) ?? platform.seedUrl;

  const candidates: ExtractedJobPosting[] = [];
  if (Array.isArray(scrape.jobPostings)) {
    for (const raw of scrape.jobPostings as Array<Record<string, unknown>>) {
      if (!raw || typeof raw !== 'object') continue;
      const companyName = asString(raw.companyName) ?? asString(raw.company);
      if (!companyName) {
        result.skipped.push({ reason: 'no_company' });
        continue;
      }
      const rawUrl = asString(raw.postingUrl) ?? asString(raw.url);
      const postingUrl = rawUrl && !isAssetUrl(rawUrl) ? rawUrl : null;
      candidates.push({
        title: asString(raw.title),
        companyName,
        companyUrl: asString(raw.companyUrl),
        city: asString(raw.city),
        postingUrl,
        datePosted: asString(raw.datePosted),
        description: stripHtml(asString(raw.description)),
        sourceUrl: postingUrl ?? pageUrl,
      });
    }
  }
  if (typeof scrape.html === 'string') {
    candidates.push(...extractJobPostingsFromHtml(scrape.html, pageUrl));
  }

  const seen = new Set<string>();
  for (const p of candidates) {
    if (isPlatformSelf(p.companyName, p.companyUrl, platform)) {
      result.skipped.push({ reason: 'platform_self', companyName: p.companyName });
      continue;
    }
    if (isJobBoardOperator(p.companyName, p.companyUrl)) {
      result.skipped.push({ reason: 'job_board_operator', companyName: p.companyName });
      continue;
    }
    const key = normalizeName(p.companyName);
    if (seen.has(key)) {
      result.skipped.push({ reason: 'duplicate', companyName: p.companyName });
      continue;
    }
    seen.add(key);
    if (result.postings.length < limit) result.postings.push(p);
  }
  return result;
}
