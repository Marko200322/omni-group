import type { SeoCrawlResult, SeoCrawledPage } from './seo-crawler';
import { AI_SEARCH_RESULT_AGENTS } from './seo-ai-visibility';
import type { SeoPerformanceResult } from './seo-performance';

export type SeoIssueSeverity = 'high' | 'medium' | 'low';

export type SeoIssue = {
  id: string;
  severity: SeoIssueSeverity;
  title: string;
  /** Measured fact this issue is based on (counts, values, URLs). */
  evidence: string;
  fix: string;
  affectedUrls: string[];
};

/** Google "good" thresholds for Core Web Vitals and the lab proxy for INP. */
export const CWV_THRESHOLDS = {
  lcpGoodMs: 2500,
  lcpPoorMs: 4000,
  clsGood: 0.1,
  clsPoor: 0.25,
  inpGoodMs: 200,
  inpPoorMs: 500,
  tbtGoodMs: 200,
  tbtPoorMs: 600,
  ttfbGoodMs: 800,
};

export type SeoSiteSummary = {
  url: string;
  reachable: boolean;
  https: boolean;
  pagesCrawled: number;
  okPages: number;
  errorPages: number;
  robotsPresent: boolean;
  sitemapPresent: boolean;
  sitemapUrlCount: number;
  titleCoveragePct: number | null;
  metaDescriptionCoveragePct: number | null;
  h1CoveragePct: number | null;
  canonicalCoveragePct: number | null;
  structuredDataPct: number | null;
  avgWordCount: number | null;
  medianTtfbMs: number | null;
  imagesMissingAltPct: number | null;
  brokenLinks: number;
  performance: SeoPerformanceResult | null;
};

const htmlPages = (crawl: SeoCrawlResult): SeoCrawledPage[] =>
  crawl.pages.filter((p) => p.status === 200 && (p.title !== null || p.wordCount > 0 || p.h1.length > 0 || p.hasViewport));

const pct = (n: number, d: number): number | null => (d ? Math.round((n / d) * 100) : null);

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

export function summarizeSite(crawl: SeoCrawlResult, performance: SeoPerformanceResult | null): SeoSiteSummary {
  const html = htmlPages(crawl);
  const imgs = html.reduce((n, p) => n + p.imagesTotal, 0);
  const missingAlt = html.reduce((n, p) => n + p.imagesMissingAlt, 0);
  return {
    url: crawl.startUrl,
    reachable: !crawl.error && crawl.pages.length > 0,
    https: crawl.https,
    pagesCrawled: crawl.pages.length,
    okPages: crawl.pages.filter((p) => p.status >= 200 && p.status < 300).length,
    errorPages: crawl.pages.filter((p) => p.status >= 400 || p.status === 0).length,
    robotsPresent: crawl.robots.present,
    sitemapPresent: crawl.sitemap.present,
    sitemapUrlCount: crawl.sitemap.urlCount,
    titleCoveragePct: pct(html.filter((p) => p.title).length, html.length),
    metaDescriptionCoveragePct: pct(html.filter((p) => p.metaDescription).length, html.length),
    h1CoveragePct: pct(html.filter((p) => p.h1.length > 0).length, html.length),
    canonicalCoveragePct: pct(html.filter((p) => p.canonical).length, html.length),
    structuredDataPct: pct(html.filter((p) => p.structuredDataTypes.length > 0).length, html.length),
    avgWordCount: html.length ? Math.round(html.reduce((n, p) => n + p.wordCount, 0) / html.length) : null,
    medianTtfbMs: median(html.map((p) => p.ttfbMs)),
    imagesMissingAltPct: pct(missingAlt, imgs),
    brokenLinks: crawl.brokenLinks.length,
    performance,
  };
}

const sample = (urls: string[], n = 5) => [...new Set(urls)].slice(0, n);
const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

function duplicates(pages: SeoCrawledPage[], pick: (p: SeoCrawledPage) => string | null): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const p of pages) {
    const v = pick(p)?.trim().toLowerCase();
    if (!v) continue;
    groups.set(v, [...(groups.get(v) ?? []), p.url]);
  }
  return new Map([...groups].filter(([, urls]) => urls.length > 1));
}

export function detectIssues(crawl: SeoCrawlResult, performance: SeoPerformanceResult | null): SeoIssue[] {
  const issues: SeoIssue[] = [];
  const add = (i: SeoIssue) => issues.push(i);

  if (crawl.error || !crawl.pages.length) {
    add({
      id: 'site_unreachable',
      severity: 'high',
      title: 'Site could not be reached by our crawler',
      evidence: `Request to ${crawl.startUrl} failed: ${crawl.error ?? 'no response'}.`,
      fix: 'Check DNS, TLS certificate and firewall/bot protection for the homepage, then re-run the audit.',
      affectedUrls: [crawl.startUrl],
    });
    return issues;
  }

  const html = htmlPages(crawl);
  const home = crawl.pages[0];

  if (!crawl.https) {
    add({
      id: 'no_https',
      severity: 'high',
      title: 'Site is served over plain HTTP',
      evidence: `Final homepage URL is ${home.finalUrl}.`,
      fix: 'Install a TLS certificate and 301-redirect every http:// URL to https://.',
      affectedUrls: [home.finalUrl],
    });
  }
  if (crawl.robots.disallowAll) {
    add({
      id: 'robots_disallow_all',
      severity: 'high',
      title: 'robots.txt blocks all crawlers',
      evidence: `${crawl.origin}/robots.txt contains "Disallow: /" for User-agent: *.`,
      fix: 'Remove the blanket Disallow unless the site is intentionally hidden from search.',
      affectedUrls: [`${crawl.origin}/robots.txt`],
    });
  } else if (!crawl.robots.present) {
    add({
      id: 'robots_missing',
      severity: 'low',
      title: 'No robots.txt file',
      evidence: `${crawl.origin}/robots.txt returned HTTP ${crawl.robots.status || 'no response'}.`,
      fix: 'Publish a robots.txt that allows crawling and lists the sitemap URL.',
      affectedUrls: [`${crawl.origin}/robots.txt`],
    });
  }
  if (!crawl.sitemap.present) {
    add({
      id: 'sitemap_missing',
      severity: 'medium',
      title: 'No XML sitemap found',
      evidence: `No sitemap in robots.txt and ${crawl.origin}/sitemap.xml returned no valid sitemap.`,
      fix: 'Generate an XML sitemap of indexable pages, reference it in robots.txt and submit it in Google Search Console.',
      affectedUrls: [`${crawl.origin}/sitemap.xml`],
    });
  }

  const errorPages = crawl.pages.filter((p) => p.status >= 400 || p.status === 0);
  if (errorPages.length) {
    add({
      id: 'error_pages',
      severity: 'high',
      title: 'Crawled pages return errors',
      evidence: `${errorPages.length} of ${crawl.pages.length} crawled URLs returned an error (${sample(
        errorPages.map((p) => `${p.status || 'no response'}`),
        4,
      ).join(', ')}).`,
      fix: 'Restore the pages or 301-redirect them to the closest live page, and update internal links.',
      affectedUrls: sample(errorPages.map((p) => p.url), 10),
    });
  }
  const brokenInternal = crawl.brokenLinks.filter((b) => b.internal);
  const brokenExternal = crawl.brokenLinks.filter((b) => !b.internal);
  if (brokenInternal.length) {
    add({
      id: 'broken_internal_links',
      severity: 'high',
      title: 'Broken internal links',
      evidence: `${brokenInternal.length} internal link target(s) return an error, e.g. ${brokenInternal[0].url} (HTTP ${
        brokenInternal[0].status || 'no response'
      }) linked from ${brokenInternal[0].foundOn}.`,
      fix: 'Fix or remove each link; redirect removed URLs.',
      affectedUrls: sample(brokenInternal.map((b) => b.url), 10),
    });
  }
  if (brokenExternal.length) {
    add({
      id: 'broken_external_links',
      severity: 'low',
      title: 'Broken outbound links',
      evidence: `${brokenExternal.length} outbound link(s) return 404/410/5xx, e.g. ${brokenExternal[0].url}.`,
      fix: 'Update or remove the dead outbound links.',
      affectedUrls: sample(brokenExternal.map((b) => b.url), 10),
    });
  }
  const chains = crawl.pages.filter((p) => p.redirectHops > 1);
  if (chains.length) {
    add({
      id: 'redirect_chains',
      severity: 'low',
      title: 'Redirect chains',
      evidence: `${chains.length} URL(s) need more than one redirect hop to resolve.`,
      fix: 'Point links and redirects straight at the final URL.',
      affectedUrls: sample(chains.map((p) => p.url)),
    });
  }

  if (!html.length) return issues;

  const noTitle = html.filter((p) => !p.title);
  if (noTitle.length) {
    add({
      id: 'missing_title',
      severity: 'high',
      title: 'Pages without a <title>',
      evidence: `${noTitle.length} of ${html.length} HTML pages have no title tag.`,
      fix: 'Write a unique 30–60 character title per page with the main service and location.',
      affectedUrls: sample(noTitle.map((p) => p.url), 10),
    });
  }
  const dupTitles = duplicates(html, (p) => p.title);
  if (dupTitles.size) {
    const urls = [...dupTitles.values()].flat();
    add({
      id: 'duplicate_titles',
      severity: 'medium',
      title: 'Duplicate titles',
      evidence: `${urls.length} pages share ${dupTitles.size} title(s), e.g. "${[...dupTitles.keys()][0].slice(0, 70)}".`,
      fix: 'Give every indexable page its own title describing that page.',
      affectedUrls: sample(urls, 10),
    });
  }
  const badTitleLen = html.filter((p) => p.title && (p.title.length > 65 || p.title.length < 15));
  if (badTitleLen.length) {
    add({
      id: 'title_length',
      severity: 'low',
      title: 'Titles too long or too short',
      evidence: `${badTitleLen.length} title(s) are outside 15–65 characters (e.g. ${badTitleLen[0].title!.length} chars on ${badTitleLen[0].url}).`,
      fix: 'Keep titles roughly 30–60 characters so they are not truncated in results.',
      affectedUrls: sample(badTitleLen.map((p) => p.url)),
    });
  }
  const noMeta = html.filter((p) => !p.metaDescription);
  if (noMeta.length) {
    add({
      id: 'missing_meta_description',
      severity: 'medium',
      title: 'Pages without a meta description',
      evidence: `${noMeta.length} of ${html.length} HTML pages have no meta description.`,
      fix: 'Write a 120–160 character description per page with the offer and a reason to click.',
      affectedUrls: sample(noMeta.map((p) => p.url), 10),
    });
  }
  const dupMeta = duplicates(html, (p) => p.metaDescription);
  if (dupMeta.size) {
    const urls = [...dupMeta.values()].flat();
    add({
      id: 'duplicate_meta_descriptions',
      severity: 'low',
      title: 'Duplicate meta descriptions',
      evidence: `${urls.length} pages share ${dupMeta.size} meta description(s).`,
      fix: 'Write a specific description for each page.',
      affectedUrls: sample(urls, 10),
    });
  }
  const noH1 = html.filter((p) => !p.h1.length);
  if (noH1.length) {
    add({
      id: 'missing_h1',
      severity: 'medium',
      title: 'Pages without an H1 heading',
      evidence: `${noH1.length} of ${html.length} HTML pages have no H1.`,
      fix: 'Add one H1 per page that states what the page is about.',
      affectedUrls: sample(noH1.map((p) => p.url), 10),
    });
  }
  const multiH1 = html.filter((p) => p.h1.length > 1);
  if (multiH1.length) {
    add({
      id: 'multiple_h1',
      severity: 'low',
      title: 'Pages with several H1 headings',
      evidence: `${multiH1.length} page(s) have more than one H1 (up to ${Math.max(...multiH1.map((p) => p.h1.length))}).`,
      fix: 'Keep a single H1 and demote the rest to H2.',
      affectedUrls: sample(multiH1.map((p) => p.url)),
    });
  }
  const noindex = html.filter((p) => /noindex/i.test(p.metaRobots ?? ''));
  if (noindex.length) {
    const homeNoindex = noindex.some((p) => p.url === home.url);
    add({
      id: 'noindex_pages',
      severity: homeNoindex ? 'high' : 'medium',
      title: 'Pages marked noindex',
      evidence: `${noindex.length} crawled page(s) carry meta robots "noindex"${homeNoindex ? ', including the homepage' : ''}.`,
      fix: 'Remove noindex from pages that should rank; keep it only on thank-you, cart or admin pages.',
      affectedUrls: sample(noindex.map((p) => p.url), 10),
    });
  }
  const noCanonical = html.filter((p) => !p.canonical);
  if (noCanonical.length) {
    add({
      id: 'missing_canonical',
      severity: 'low',
      title: 'Pages without a canonical tag',
      evidence: `${noCanonical.length} of ${html.length} HTML pages have no rel=canonical.`,
      fix: 'Add a self-referencing canonical to every indexable page.',
      affectedUrls: sample(noCanonical.map((p) => p.url), 10),
    });
  }
  const noViewport = html.filter((p) => !p.hasViewport);
  if (noViewport.length) {
    add({
      id: 'missing_viewport',
      severity: 'high',
      title: 'Pages without a mobile viewport',
      evidence: `${noViewport.length} page(s) lack <meta name="viewport">, so phones render the desktop layout.`,
      fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> and check the mobile layout.',
      affectedUrls: sample(noViewport.map((p) => p.url)),
    });
  }
  const imgs = html.reduce((n, p) => n + p.imagesTotal, 0);
  const missingAlt = html.reduce((n, p) => n + p.imagesMissingAlt, 0);
  if (missingAlt > 0) {
    add({
      id: 'images_missing_alt',
      severity: missingAlt / Math.max(1, imgs) > 0.3 ? 'medium' : 'low',
      title: 'Images without alt text',
      evidence: `${missingAlt} of ${imgs} images on crawled pages have no alt attribute.`,
      fix: 'Describe meaningful images in alt text; use alt="" only for decoration.',
      affectedUrls: sample(html.filter((p) => p.imagesMissingAlt > 0).map((p) => p.url)),
    });
  }
  const thin = html.filter((p) => p.wordCount < 200);
  if (thin.length) {
    add({
      id: 'thin_content',
      severity: thin.length / html.length > 0.4 ? 'medium' : 'low',
      title: 'Thin pages (under 200 words)',
      evidence: `${thin.length} of ${html.length} HTML pages have fewer than 200 words of visible text.`,
      fix: 'Expand key service pages with specifics: who it is for, process, pricing cues, FAQs, proof.',
      affectedUrls: sample(thin.map((p) => p.url), 10),
    });
  }
  if (!html.some((p) => p.structuredDataTypes.length)) {
    add({
      id: 'no_structured_data',
      severity: 'low',
      title: 'No structured data',
      evidence: `None of the ${html.length} crawled HTML pages has JSON-LD or microdata.`,
      fix: 'Add Organization/LocalBusiness on the homepage and Service, Product, FAQPage or Article where relevant.',
      affectedUrls: [home.url],
    });
  }
  const aiBlocked = (crawl.aiSearch?.crawlers ?? []).filter((c) => c.status === 'blocked');
  if (aiBlocked.length && !crawl.robots.disallowAll) {
    const searchBlocked = aiBlocked.filter((c) => AI_SEARCH_RESULT_AGENTS.has(c.agent));
    add({
      id: 'ai_crawlers_blocked',
      severity: searchBlocked.length ? 'medium' : 'low',
      title: searchBlocked.length ? 'robots.txt blocks AI search crawlers' : 'robots.txt blocks AI training crawlers',
      evidence: `${crawl.origin}/robots.txt disallows the whole site for: ${aiBlocked.map((c) => `${c.agent} (${c.owner})`).join(', ')}.`,
      fix: searchBlocked.length
        ? 'If you want to appear in ChatGPT search and Perplexity answers, allow OAI-SearchBot, ChatGPT-User and PerplexityBot (training bots can stay blocked).'
        : 'Optional: training crawlers are blocked by choice; search crawlers are allowed, so AI search answers can still link to the site.',
      affectedUrls: [`${crawl.origin}/robots.txt`],
    });
  }
  if (!home.lang) {
    add({
      id: 'missing_lang',
      severity: 'low',
      title: 'No language declared',
      evidence: 'The homepage <html> element has no lang attribute.',
      fix: 'Set <html lang="..."> to the page language (and hreflang if there are several languages).',
      affectedUrls: [home.url],
    });
  }
  const ttfb = median(html.map((p) => p.ttfbMs));
  if (ttfb != null && ttfb > CWV_THRESHOLDS.ttfbGoodMs) {
    add({
      id: 'slow_server_response',
      severity: 'medium',
      title: 'Slow server response',
      evidence: `Median time to first byte across ${html.length} crawled pages was ${fmtMs(ttfb)} (target under ${fmtMs(
        CWV_THRESHOLDS.ttfbGoodMs,
      )}).`,
      fix: 'Enable page caching / a CDN and check hosting resources.',
      affectedUrls: sample(html.filter((p) => p.ttfbMs > CWV_THRESHOLDS.ttfbGoodMs).map((p) => p.url)),
    });
  }

  if (performance?.status === 'measured') {
    const field = performance.field;
    const lab = performance.lab;
    const lcp = field?.lcpMs ?? lab.lcpMs;
    const lcpSrc = field?.lcpMs != null ? 'real-user p75 (CrUX)' : 'lab';
    if (lcp != null && lcp > CWV_THRESHOLDS.lcpGoodMs) {
      add({
        id: 'lcp_slow',
        severity: lcp > CWV_THRESHOLDS.lcpPoorMs ? 'high' : 'medium',
        title: 'Largest Contentful Paint above 2.5 s',
        evidence: `LCP ${fmtMs(lcp)} on mobile (${lcpSrc}, measured ${performance.measuredAt.slice(0, 10)}).`,
        fix: 'Compress and correctly size the hero image, preload it, and cut render-blocking CSS/JS.',
        affectedUrls: [performance.url],
      });
    }
    const cls = field?.cls ?? lab.cls;
    if (cls != null && cls > CWV_THRESHOLDS.clsGood) {
      add({
        id: 'cls_high',
        severity: cls > CWV_THRESHOLDS.clsPoor ? 'high' : 'medium',
        title: 'Layout shifts above 0.1 CLS',
        evidence: `CLS ${cls.toFixed(3)} on mobile (${field?.cls != null ? 'real-user p75 (CrUX)' : 'lab'}).`,
        fix: 'Reserve width/height for images, embeds and banners; avoid inserting content above existing content.',
        affectedUrls: [performance.url],
      });
    }
    if (field?.inpMs != null && field.inpMs > CWV_THRESHOLDS.inpGoodMs) {
      add({
        id: 'inp_slow',
        severity: field.inpMs > CWV_THRESHOLDS.inpPoorMs ? 'high' : 'medium',
        title: 'Interaction to Next Paint above 200 ms',
        evidence: `INP ${fmtMs(field.inpMs)} (real-user p75, CrUX).`,
        fix: 'Break up long JavaScript tasks and defer third-party scripts.',
        affectedUrls: [performance.url],
      });
    } else if (field?.inpMs == null && lab.tbtMs != null && lab.tbtMs > CWV_THRESHOLDS.tbtGoodMs) {
      add({
        id: 'tbt_high',
        severity: lab.tbtMs > CWV_THRESHOLDS.tbtPoorMs ? 'high' : 'medium',
        title: 'Heavy main-thread JavaScript (Total Blocking Time)',
        evidence: `TBT ${fmtMs(lab.tbtMs)} in the lab run (target under 200 ms; lab proxy for INP).`,
        fix: 'Remove unused JavaScript, defer third-party tags and split large bundles.',
        affectedUrls: [performance.url],
      });
    }
  }

  const order: Record<SeoIssueSeverity, number> = { high: 0, medium: 1, low: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}

const STOPWORDS = new Set(
  (
    'about above after again against also although always among another because been before being below between both ' +
    'cannot could does doing down during each even every from further have having here into itself just more most ' +
    'much must only other ours over same should some such than that their theirs them then there these they this ' +
    'those through under until very were what when where which while whom will with within without would your yours ' +
    'cookie cookies privacy policy terms read more learn click home menu contact login sign copyright reserved rights ' +
    'kako koji koja koje kada gde gdje zato samo nije nisu biti bilo smo ste sam još već ili ali kao što šta ovaj ova ' +
    'ovo taj tog tom tome svoj svoje vaš vaše naš naše nas vas njih među prema preko kroz bez više manje može mogu ' +
    'treba svaki svaka svako jedan jedna jedno'
  ).split(/\s+/),
);

export function extractTerms(text: string): Map<string, number> {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
  const counts = new Map<string, number>();
  for (let i = 0; i < words.length; i++) {
    counts.set(words[i], (counts.get(words[i]) ?? 0) + 1);
    if (i + 1 < words.length) {
      const bigram = `${words[i]} ${words[i + 1]}`;
      counts.set(bigram, (counts.get(bigram) ?? 0) + 1);
    }
  }
  return counts;
}

export type SeoTermGap = { term: string; competitorsUsing: number; competitorMentions: number };

/** Terms competitors' crawled titles/headings/intro copy use repeatedly that never appear on the client's crawled pages. */
export function computeTermGap(clientText: string, competitorTexts: string[], limit = 15): SeoTermGap[] {
  if (!competitorTexts.length) return [];
  const client = extractTerms(clientText);
  const perCompetitor = competitorTexts.map(extractTerms);
  const agg = new Map<string, SeoTermGap>();
  for (const terms of perCompetitor) {
    for (const [term, count] of terms) {
      if (client.has(term)) continue;
      if (!term.includes(' ') && client.has(`${term}s`)) continue;
      const cur = agg.get(term) ?? { term, competitorsUsing: 0, competitorMentions: 0 };
      cur.competitorsUsing += 1;
      cur.competitorMentions += count;
      agg.set(term, cur);
    }
  }
  const minCompetitors = competitorTexts.length >= 2 ? 2 : 1;
  return [...agg.values()]
    .filter((g) => g.competitorsUsing >= minCompetitors && g.competitorMentions >= (g.term.includes(' ') ? 2 : 3))
    .sort((a, b) => b.competitorsUsing - a.competitorsUsing || b.competitorMentions - a.competitorMentions)
    .filter((g, _i, all) => g.term.includes(' ') || !all.some((o) => o.term.includes(' ') && o.term.split(' ').includes(g.term) && o.competitorMentions >= g.competitorMentions))
    .slice(0, limit);
}

export function siteTopicText(crawl: SeoCrawlResult): string {
  return crawl.pages.map((p) => p.topicText).join('\n');
}
