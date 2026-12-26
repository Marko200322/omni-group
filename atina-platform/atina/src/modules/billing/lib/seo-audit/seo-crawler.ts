import { extractPageSignals } from './seo-html';
import type { SeoFetcher } from './seo-http';
import { analyzeAiCrawlerAccess, isLlmsTxtBody, type SeoAiSearchReadiness } from './seo-ai-visibility';

export type SeoCrawledPage = {
  url: string;
  finalUrl: string;
  status: number;
  redirectHops: number;
  contentType: string;
  ttfbMs: number;
  bytes: number;
  depth: number;
  error?: string;
  title: string | null;
  metaDescription: string | null;
  metaRobots: string | null;
  canonical: string | null;
  lang: string | null;
  hasViewport: boolean;
  h1: string[];
  h2Count: number;
  wordCount: number;
  imagesTotal: number;
  imagesMissingAlt: number;
  structuredDataTypes: string[];
  hreflangCount: number;
  internalLinks: number;
  externalLinks: number;
  topicText: string;
};

export type SeoBrokenLink = { url: string; status: number; error?: string; foundOn: string; internal: boolean };

export type SeoCrawlResult = {
  startUrl: string;
  origin: string;
  https: boolean;
  startedAt: string;
  finishedAt: string;
  pageLimit: number;
  pageLimitReached: boolean;
  pages: SeoCrawledPage[];
  robots: { status: number; present: boolean; disallowAll: boolean; disallowRules: string[]; sitemaps: string[] };
  sitemap: { url: string | null; status: number; present: boolean; urlCount: number; isIndex: boolean; sampleUrls: string[] };
  linksChecked: number;
  brokenLinks: SeoBrokenLink[];
  blockedByRobots: string[];
  aiSearch?: SeoAiSearchReadiness;
  error?: string;
};

export type SeoCrawlOptions = {
  fetcher: SeoFetcher;
  maxPages?: number;
  maxDepth?: number;
  maxLinkChecks?: number;
  concurrency?: number;
  now?: () => Date;
};

const SKIP_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|gz|mp4|mp3|webm|mov|css|js|json|xml|txt|woff2?|ttf|eot|docx?|xlsx?|pptx?)$/i;

function hostKey(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

function normalizeLink(href: string, base: string): string | null {
  try {
    const u = new URL(href, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

export function parseRobotsTxt(body: string): { disallowRules: string[]; sitemaps: string[]; disallowAll: boolean } {
  const sitemaps: string[] = [];
  const groups: Array<{ agents: string[]; disallow: string[] }> = [];
  let current: { agents: string[]; disallow: string[] } | null = null;
  let lastWasAgent = false;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'sitemap' && value) sitemaps.push(value);
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === 'disallow' && current && value) current.disallow.push(value);
  }
  const star = groups.filter((g) => g.agents.includes('*'));
  const disallowRules = [...new Set(star.flatMap((g) => g.disallow))];
  return { disallowRules, sitemaps, disallowAll: disallowRules.includes('/') };
}

function blockedByRobots(url: string, rules: string[]): boolean {
  const { pathname, search } = new URL(url);
  const path = `${pathname}${search}`;
  return rules.some((rule) => {
    if (rule === '/') return false;
    const pattern = rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${pattern.endsWith('\\$') ? pattern.slice(0, -2) + '$' : pattern}`).test(path);
  });
}

async function readSitemap(
  fetcher: SeoFetcher,
  candidates: string[],
): Promise<SeoCrawlResult['sitemap']> {
  for (const url of candidates) {
    const res = await fetcher(url, { maxBytes: 5_000_000 });
    if (res.status !== 200 || !/<(urlset|sitemapindex)\b/i.test(res.body)) continue;
    const isIndex = /<sitemapindex\b/i.test(res.body);
    const locs = [...res.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]);
    if (!isIndex) {
      return { url, status: res.status, present: true, urlCount: locs.length, isIndex, sampleUrls: locs.slice(0, 50) };
    }
    let urlCount = 0;
    const sampleUrls: string[] = [];
    for (const child of locs.slice(0, 5)) {
      const childRes = await fetcher(child, { maxBytes: 5_000_000 });
      if (childRes.status !== 200) continue;
      const childLocs = [...childRes.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]);
      urlCount += childLocs.length;
      sampleUrls.push(...childLocs.slice(0, 50 - sampleUrls.length));
    }
    return { url, status: res.status, present: true, urlCount, isIndex, sampleUrls };
  }
  return { url: candidates[0] ?? null, status: 404, present: false, urlCount: 0, isIndex: false, sampleUrls: [] };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function crawlSite(startUrl: string, opts: SeoCrawlOptions): Promise<SeoCrawlResult> {
  const now = opts.now ?? (() => new Date());
  const maxPages = opts.maxPages ?? 30;
  const maxDepth = opts.maxDepth ?? 3;
  const maxLinkChecks = opts.maxLinkChecks ?? 80;
  const concurrency = opts.concurrency ?? 4;
  const fetcher = opts.fetcher;
  const startedAt = now().toISOString();

  const first = await fetcher(startUrl);
  const origin = new URL(first.finalUrl || startUrl).origin;
  const siteHost = hostKey(new URL(origin).hostname);

  const robotsUrl = `${origin}/robots.txt`;
  const robotsRes = await fetcher(robotsUrl, { maxBytes: 500_000 });
  const robotsPresent = robotsRes.status === 200 && !/<html/i.test(robotsRes.body.slice(0, 500));
  const robotsParsed = robotsPresent ? parseRobotsTxt(robotsRes.body) : { disallowRules: [], sitemaps: [], disallowAll: false };
  const sitemap = await readSitemap(fetcher, [...robotsParsed.sitemaps, `${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`]);
  const llmsTxtUrl = `${origin}/llms.txt`;
  const llmsRes = await fetcher(llmsTxtUrl, { maxBytes: 200_000 });

  const result: SeoCrawlResult = {
    startUrl,
    origin,
    https: origin.startsWith('https:'),
    startedAt,
    finishedAt: startedAt,
    pageLimit: maxPages,
    pageLimitReached: false,
    pages: [],
    robots: { status: robotsRes.status, present: robotsPresent, ...robotsParsed },
    sitemap,
    linksChecked: 0,
    brokenLinks: [],
    blockedByRobots: [],
    aiSearch: {
      crawlers: analyzeAiCrawlerAccess(robotsPresent ? robotsRes.body : null),
      llmsTxt: { url: llmsTxtUrl, status: llmsRes.status, present: isLlmsTxtBody(llmsRes.status, llmsRes.body) },
    },
  };

  if (first.status === 0) {
    result.error = first.error ?? 'Site could not be reached';
    result.finishedAt = now().toISOString();
    return result;
  }

  const seen = new Set<string>();
  const linkSources = new Map<string, { foundOn: string; internal: boolean }>();
  const queue: Array<{ url: string; depth: number }> = [{ url: first.finalUrl || startUrl, depth: 0 }];
  seen.add(first.finalUrl || startUrl);
  seen.add(startUrl);
  for (const u of sitemap.sampleUrls) {
    const n = normalizeLink(u, origin);
    if (n && hostKey(new URL(n).hostname) === siteHost && !seen.has(n)) {
      seen.add(n);
      queue.push({ url: n, depth: 1 });
    }
  }

  const crawlOne = async (item: { url: string; depth: number }, preFetched?: typeof first) => {
    const res = preFetched ?? (await fetcher(item.url));
    const page: SeoCrawledPage = {
      url: item.url,
      finalUrl: res.finalUrl,
      status: res.status,
      redirectHops: res.redirects.length,
      contentType: res.contentType,
      ttfbMs: res.ttfbMs,
      bytes: res.bytes,
      depth: item.depth,
      error: res.error,
      title: null,
      metaDescription: null,
      metaRobots: null,
      canonical: null,
      lang: null,
      hasViewport: false,
      h1: [],
      h2Count: 0,
      wordCount: 0,
      imagesTotal: 0,
      imagesMissingAlt: 0,
      structuredDataTypes: [],
      hreflangCount: 0,
      internalLinks: 0,
      externalLinks: 0,
      topicText: '',
    };
    const discovered: Array<{ url: string; depth: number }> = [];
    if (res.status === 200 && /html/i.test(res.contentType || 'text/html')) {
      const s = extractPageSignals(res.body);
      Object.assign(page, {
        title: s.title,
        metaDescription: s.metaDescription,
        metaRobots: s.metaRobots,
        canonical: s.canonical ? normalizeLink(s.canonical, res.finalUrl) : null,
        lang: s.lang,
        hasViewport: s.hasViewport,
        h1: s.h1,
        h2Count: s.h2.length,
        wordCount: s.wordCount,
        imagesTotal: s.imagesTotal,
        imagesMissingAlt: s.imagesMissingAlt,
        structuredDataTypes: s.structuredDataTypes,
        hreflangCount: s.hreflangCount,
        topicText: s.topicText.slice(0, 4000),
      });
      for (const link of s.links) {
        const abs = normalizeLink(link.href, res.finalUrl);
        if (!abs) continue;
        const internal = hostKey(new URL(abs).hostname) === siteHost;
        if (internal) page.internalLinks += 1;
        else page.externalLinks += 1;
        if (!linkSources.has(abs)) linkSources.set(abs, { foundOn: page.url, internal });
        if (internal && !seen.has(abs) && !SKIP_EXT.test(new URL(abs).pathname)) {
          seen.add(abs);
          discovered.push({ url: abs, depth: item.depth + 1 });
        }
      }
    }
    return { page, discovered };
  };

  const startItem = queue.shift()!;
  const firstCrawl = await crawlOne(startItem, first);
  result.pages.push(firstCrawl.page);
  queue.push(...firstCrawl.discovered);

  while (queue.length && result.pages.length < maxPages) {
    const batch: Array<{ url: string; depth: number }> = [];
    while (queue.length && batch.length < concurrency && result.pages.length + batch.length < maxPages) {
      const item = queue.shift()!;
      if (item.depth > maxDepth) continue;
      if (blockedByRobots(item.url, robotsParsed.disallowRules)) {
        result.blockedByRobots.push(item.url);
        continue;
      }
      batch.push(item);
    }
    if (!batch.length) break;
    const crawled = await Promise.all(batch.map((item) => crawlOne(item)));
    for (const c of crawled) {
      result.pages.push(c.page);
      queue.push(...c.discovered);
    }
  }
  result.pageLimitReached = queue.length > 0 && result.pages.length >= maxPages;

  const crawledStatus = new Map(result.pages.map((p) => [p.url, p]));
  for (const p of result.pages) {
    if (p.status >= 400 || p.status === 0) {
      const src = linkSources.get(p.url);
      if (src) {
        result.brokenLinks.push({ url: p.url, status: p.status, error: p.error, foundOn: src.foundOn, internal: true });
      }
    }
  }
  const toCheck = [...linkSources.entries()]
    .filter(([url]) => !crawledStatus.has(url))
    .filter(([url, src]) => !(src.internal && blockedByRobots(url, robotsParsed.disallowRules)))
    .filter(([url]) => !SKIP_EXT.test(new URL(url).pathname) || linkSources.get(url)?.internal)
    .slice(0, maxLinkChecks);
  const checked = await mapLimit(toCheck, concurrency, async ([url, src]) => {
    let res = await fetcher(url, { method: 'HEAD', maxBytes: 1, timeoutMs: 10_000 });
    if (res.status === 405 || res.status === 403 || res.status === 0 || res.status === 501) {
      res = await fetcher(url, { method: 'GET', maxBytes: 64_000, timeoutMs: 10_000 });
    }
    return { url, res, src };
  });
  result.linksChecked = crawledStatus.size + checked.length;
  for (const { url, res, src } of checked) {
    // External sites often answer bots with 401/403/429/999; only clear not-found and server errors count as broken there.
    const broken = src.internal
      ? res.status >= 400 || res.status === 0
      : res.status === 404 || res.status === 410 || (res.status >= 500 && res.status < 600);
    if (broken) {
      result.brokenLinks.push({ url, status: res.status, error: res.error, foundOn: src.foundOn, internal: src.internal });
    }
  }
  result.finishedAt = now().toISOString();
  return result;
}
