import type { StructuredDeliverableDoc } from '../../service/deliverable-document-generator.service';
import { CWV_THRESHOLDS, type SeoIssue } from './seo-analysis';
import type { SeoAuditMeasurement, SeoMeasuredSite } from './seo-audit-measurement';
import type { SeoPerformanceResult } from './seo-performance';
import type { AiCrawlerAccess, SeoAiSearchReadiness } from './seo-ai-visibility';

export const fmtUtc = (iso: string): string => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

const ms = (v: number | null | undefined): string =>
  v == null ? 'n/a' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`;
const pctTxt = (v: number | null | undefined): string => (v == null ? 'n/a' : `${v}%`);
const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

function verdict(value: number | null | undefined, good: number, poor: number): string {
  if (value == null) return 'n/a';
  if (value <= good) return 'good';
  if (value <= poor) return 'needs improvement';
  return 'poor';
}

const bullets = (lines: string[]) => lines.map((l) => `- ${l}`).join('\n');

export function performanceSourceLabel(p: SeoPerformanceResult): string {
  if (p.status !== 'measured') return `not measured (${p.reason})`;
  return `${p.tool}, ${p.strategy}, measured ${fmtUtc(p.measuredAt)}`;
}

function performanceSection(site: SeoMeasuredSite): string {
  const p = site.performance;
  if (p.status !== 'measured') {
    return [
      `Status: NOT MEASURED for ${site.url}.`,
      `Attempted: ${p.attempted.length ? p.attempted.join(', ') : 'nothing (site unreachable)'} at ${fmtUtc(p.attemptedAt)}.`,
      `Reason: ${p.reason}.`,
      '',
      'No Core Web Vitals or speed numbers are shown because none were measured. Order a re-run once the cause above is fixed; we will not estimate these values.',
    ].join('\n');
  }
  const lines: string[] = [
    `Page tested: ${p.url}`,
    `Source: ${p.tool}. Device: mobile emulation. Measured: ${fmtUtc(p.measuredAt)}.`,
    '',
  ];
  if (p.field) {
    lines.push(
      `Real-user data (Chrome UX Report, 75th percentile, last 28 days, ${p.field.scope === 'url' ? 'this URL' : 'whole origin'}):`,
      bullets([
        `LCP ${ms(p.field.lcpMs)} — ${verdict(p.field.lcpMs, CWV_THRESHOLDS.lcpGoodMs, CWV_THRESHOLDS.lcpPoorMs)} (good is 2.5 s or less)`,
        `INP ${ms(p.field.inpMs)} — ${verdict(p.field.inpMs, CWV_THRESHOLDS.inpGoodMs, CWV_THRESHOLDS.inpPoorMs)} (good is 200 ms or less)`,
        `CLS ${p.field.cls == null ? 'n/a' : p.field.cls.toFixed(2)} — ${verdict(p.field.cls, CWV_THRESHOLDS.clsGood, CWV_THRESHOLDS.clsPoor)} (good is 0.1 or less)`,
        `Overall Core Web Vitals assessment: ${p.field.overall ?? 'n/a'}`,
      ]),
      '',
    );
  } else {
    lines.push(
      'Real-user data: not available. Google has no Chrome UX Report data for this site (too little traffic) or it was measured with local Lighthouse, which has no field data. INP needs real users, so it is not reported; Total Blocking Time below is the lab stand-in.',
      '',
    );
  }
  const lab = p.lab;
  lines.push(
    'Lab run (one Lighthouse load, mobile, throttled):',
    bullets([
      `Performance score ${lab.performanceScore ?? 'n/a'}/100; Lighthouse SEO score ${lab.seoScore ?? 'n/a'}/100`,
      `Largest Contentful Paint ${ms(lab.lcpMs)} — ${verdict(lab.lcpMs, CWV_THRESHOLDS.lcpGoodMs, CWV_THRESHOLDS.lcpPoorMs)}`,
      `Cumulative Layout Shift ${lab.cls == null ? 'n/a' : lab.cls.toFixed(3)} — ${verdict(lab.cls, CWV_THRESHOLDS.clsGood, CWV_THRESHOLDS.clsPoor)}`,
      `Total Blocking Time ${ms(lab.tbtMs)} — ${verdict(lab.tbtMs, CWV_THRESHOLDS.tbtGoodMs, CWV_THRESHOLDS.tbtPoorMs)}`,
      `First Contentful Paint ${ms(lab.fcpMs)}; Speed Index ${ms(lab.speedIndexMs)}`,
      `Server response time ${ms(lab.serverResponseMs)}; page weight ${lab.totalByteWeight == null ? 'n/a' : `${Math.round(lab.totalByteWeight / 1024)} KB`}`,
    ]),
  );
  if (p.opportunities.length) {
    lines.push(
      '',
      'Biggest measured savings:',
      bullets(p.opportunities.map((o) => `${o.title}${o.savingsMs != null ? ` — about ${ms(o.savingsMs)}` : ''}`)),
    );
  }
  lines.push('', 'Lab numbers vary between runs by roughly 10%; compare re-tests with the same tool and device.');
  return lines.join('\n');
}

function benchmarkSection(m: SeoAuditMeasurement): string {
  if (!m.competitors.length) {
    return [
      'No competitor URLs were given at order time, so no competitor benchmark was run.',
      'Send up to three competitor websites with a re-run request and we will crawl and measure them the same way as your site, on the same day, so the numbers are comparable.',
    ].join('\n');
  }
  const sites = [m.site, ...m.competitors];
  const label = (s: SeoMeasuredSite, i: number) => (i === 0 ? `${host(s.url)} (you)` : host(s.url));
  const perf = (s: SeoMeasuredSite) => (s.performance.status === 'measured' ? s.performance : null);
  const row = (name: string, value: (s: SeoMeasuredSite) => string) =>
    `${name}: ${sites.map((s, i) => `${label(s, i)} ${value(s)}`).join(' | ')}`;
  const unmeasured = sites.filter((s) => s.performance.status !== 'measured');
  return [
    `All sites were crawled and measured with the same tools between ${fmtUtc(m.startedAt)} and ${fmtUtc(m.finishedAt)}. Competitors were crawled up to ${m.competitors[0]?.crawl.pageLimit ?? 8} pages each.`,
    '',
    bullets([
      row('Pages crawled', (s) => String(s.summary.pagesCrawled)),
      row('HTTPS', (s) => (s.summary.reachable ? (s.summary.https ? 'yes' : 'no') : 'unreachable')),
      row('XML sitemap', (s) => (s.summary.sitemapPresent ? `yes (${s.summary.sitemapUrlCount} URLs)` : 'no')),
      row('Pages with title', (s) => pctTxt(s.summary.titleCoveragePct)),
      row('Pages with meta description', (s) => pctTxt(s.summary.metaDescriptionCoveragePct)),
      row('Pages with H1', (s) => pctTxt(s.summary.h1CoveragePct)),
      row('Pages with structured data', (s) => pctTxt(s.summary.structuredDataPct)),
      row('Average words per page', (s) => (s.summary.avgWordCount == null ? 'n/a' : String(s.summary.avgWordCount))),
      row('Median time to first byte', (s) => ms(s.summary.medianTtfbMs)),
      row('Performance score (mobile lab)', (s) => (perf(s)?.lab.performanceScore != null ? `${perf(s)!.lab.performanceScore}` : 'not measured')),
      row('LCP (mobile lab)', (s) => (perf(s) ? ms(perf(s)!.lab.lcpMs) : 'not measured')),
      row('CLS (mobile lab)', (s) => (perf(s)?.lab.cls != null ? perf(s)!.lab.cls!.toFixed(3) : 'not measured')),
      row('TBT (mobile lab)', (s) => (perf(s) ? ms(perf(s)!.lab.tbtMs) : 'not measured')),
    ]),
    ...(unmeasured.length
      ? ['', `Not measured: ${unmeasured.map((s) => `${host(s.url)} (${s.performance.status === 'not_measured' ? s.performance.reason : ''})`).join('; ')}.`]
      : []),
  ].join('\n');
}

function aiSearchSection(ai: SeoAiSearchReadiness, robotsPresent: boolean): string {
  const label = (c: AiCrawlerAccess) =>
    c.status === 'blocked'
      ? 'BLOCKED for the whole site'
      : c.status === 'partial'
        ? `allowed, except ${c.disallowRules.slice(0, 5).join(', ')}`
        : 'allowed';
  return [
    robotsPresent
      ? 'Whether AI assistants are allowed to read the site, from the rules in robots.txt (a group naming the crawler overrides "User-agent: *"):'
      : 'No robots.txt was found, so every AI crawler below is allowed by default:',
    bullets(ai.crawlers.map((c) => `${c.agent} (${c.owner}, ${c.purpose}): ${label(c)}`)),
    '',
    `llms.txt: ${ai.llmsTxt.present ? `present at ${ai.llmsTxt.url}` : `not found (HTTP ${ai.llmsTxt.status || 'no response'})`}. It is an optional plain-text guide for AI tools; no major assistant has confirmed it changes answers, so a missing file is not listed as an issue.`,
    'Structured data coverage (see On-page findings) also helps AI search tools understand the business.',
    '',
    'Not measured: how often ChatGPT, Perplexity, Gemini or Claude mention or cite your business. These checks show whether those tools are allowed to read the site, not whether they recommend it.',
  ].join('\n');
}

function issueLine(i: SeoIssue, n: number): string {
  const urls = i.affectedUrls.length ? `\n   Examples: ${i.affectedUrls.slice(0, 3).join(', ')}` : '';
  return `${n}. [${i.severity.toUpperCase()}] ${i.title}\n   Found: ${i.evidence}\n   Fix: ${i.fix}${urls}`;
}

function roadmap(m: SeoAuditMeasurement, clientName: string): string {
  const high = m.issues.filter((i) => i.severity === 'high');
  const medium = m.issues.filter((i) => i.severity === 'medium');
  const low = m.issues.filter((i) => i.severity === 'low');
  const names = (list: SeoIssue[], fallback: string) => (list.length ? list.map((i) => i.title.toLowerCase()).join('; ') : fallback);
  const p = m.site.performance;
  const baseline =
    p.status === 'measured'
      ? `performance score ${p.lab.performanceScore ?? 'n/a'}, LCP ${ms(p.field?.lcpMs ?? p.lab.lcpMs)}, CLS ${(p.field?.cls ?? p.lab.cls)?.toFixed(3) ?? 'n/a'} (${fmtUtc(p.measuredAt)})`
      : 'no performance baseline yet (not measured) — measure first';
  return [
    'Month 1 — fix what blocks crawling and ranking:',
    `1. Week 1-2: ${names(high, 'no high-priority issues were found; start with the medium list')}.`,
    `2. Week 3-4: ${names(medium.slice(0, 4), 'no medium issues; move on to content')}.`,
    '3. Submit the sitemap in Google Search Console and request indexing for fixed pages.',
    '',
    'Month 2 — on-page and content:',
    `4. ${names(medium.slice(4).concat(low).slice(0, 5), 'Tidy remaining low-priority items')}.`,
    m.termGap.length
      ? `5. Cover topics competitors use and you do not: ${m.termGap.slice(0, 6).map((t) => `"${t.term}"`).join(', ')}.`
      : '5. Expand the thinnest service pages with specifics, FAQs and proof.',
    '6. Add or fix structured data for the business and its services.',
    '',
    'Month 3 — re-measure and compare:',
    `7. Re-run the crawl and the same performance test; baseline to beat: ${baseline}.`,
    `8. Re-check broken links (baseline: ${m.site.crawl.brokenLinks.length}) and pages with errors (baseline: ${m.site.summary.errorPages}).`,
    '9. Re-benchmark the same competitors and decide the next quarter’s pages.',
    '',
    `Milestone: Week 2 — all high-priority fixes live on ${host(m.site.url)}. On-page changes need CMS access for ${clientName}; we do not have it, so these are instructions for your team or a follow-up order.`,
  ].join('\n');
}

export function buildMeasuredSeoAuditDoc(input: {
  clientName: string;
  industryLabel?: string | null;
  measurement: SeoAuditMeasurement;
}): StructuredDeliverableDoc {
  const m = input.measurement;
  const site = m.site;
  const crawl = site.crawl;
  const s = site.summary;
  const counts = { high: 0, medium: 0, low: 0 };
  m.issues.forEach((i) => (counts[i.severity] += 1));
  const p = site.performance;
  const statusGroups = new Map<string, number>();
  for (const page of crawl.pages) {
    const k = page.status ? `${page.status}` : 'no response';
    statusGroups.set(k, (statusGroups.get(k) ?? 0) + 1);
  }
  const html = crawl.pages.filter((pg) => pg.status === 200);
  const pick = (id: string) => m.issues.find((i) => i.id === id);

  const sections: StructuredDeliverableDoc['sections'] = [
    {
      heading: 'Executive summary',
      body: [
        `Website: ${site.url}${input.industryLabel ? ` (${input.industryLabel})` : ''}. Prepared for ${input.clientName}.`,
        `Measured: ${fmtUtc(m.startedAt)} to ${fmtUtc(m.finishedAt)}. Every number in this report comes from that crawl and performance test.`,
        '',
        s.reachable
          ? `We crawled ${s.pagesCrawled} page(s) (limit ${crawl.pageLimit}${crawl.pageLimitReached ? ', more pages exist' : ''}) and checked ${crawl.linksChecked} link targets. ${s.okPages} returned 2xx, ${s.errorPages} returned errors, ${crawl.brokenLinks.length} broken link(s) found.`
          : `The site could not be crawled: ${crawl.error ?? 'no response'}.`,
        p.status === 'measured'
          ? `Mobile performance: score ${p.lab.performanceScore ?? 'n/a'}/100, LCP ${ms(p.field?.lcpMs ?? p.lab.lcpMs)}${p.field?.lcpMs != null ? ' (real users)' : ' (lab)'}, CLS ${(p.field?.cls ?? p.lab.cls)?.toFixed(3) ?? 'n/a'}. Source: ${p.tool}.`
          : `Mobile performance: NOT MEASURED — ${p.reason}.`,
        `Issues found: ${counts.high} high, ${counts.medium} medium, ${counts.low} low priority.`,
        m.competitors.length ? `Benchmarked against: ${m.competitors.map((c) => host(c.url)).join(', ')}.` : 'No competitors were given, so no benchmark was run.',
        '',
        m.issues.length ? `Top fixes:\n${m.issues.slice(0, 3).map((i, n) => `${n + 1}. ${i.title} — ${i.evidence}`).join('\n')}` : 'No issues were detected on the crawled pages.',
        '',
        'Not included in this audit: keyword ranking positions, search volumes and backlink counts. Those need Google Search Console access or a paid SEO data provider; we did not measure them and do not estimate them here.',
      ].join('\n'),
    },
    {
      heading: 'Crawl and indexing',
      body: [
        `Start URL: ${crawl.startUrl}. Resolved origin: ${crawl.origin}. HTTPS: ${crawl.https ? 'yes' : 'no'}.`,
        `robots.txt: ${crawl.robots.present ? `present (HTTP ${crawl.robots.status})` : `missing (HTTP ${crawl.robots.status || 'no response'})`}${crawl.robots.disallowAll ? ' — BLOCKS ALL CRAWLERS' : ''}; ${crawl.robots.disallowRules.length} disallow rule(s) for all user agents; ${crawl.robots.sitemaps.length} sitemap reference(s).`,
        `XML sitemap: ${crawl.sitemap.present ? `${crawl.sitemap.url} (${crawl.sitemap.isIndex ? 'sitemap index, ' : ''}${crawl.sitemap.urlCount} URLs listed)` : 'not found'}.`,
        `Pages crawled: ${crawl.pages.length}. Status codes: ${[...statusGroups].map(([k, v]) => `${k} x${v}`).join(', ') || 'none'}.`,
        `Redirected URLs: ${crawl.pages.filter((pg) => pg.redirectHops > 0).length}; with more than one hop: ${crawl.pages.filter((pg) => pg.redirectHops > 1).length}.`,
        `URLs skipped because robots.txt disallows them: ${crawl.blockedByRobots.length}.`,
        `Pages marked noindex: ${html.filter((pg) => /noindex/i.test(pg.metaRobots ?? '')).length}. Pages with a canonical tag: ${pctTxt(s.canonicalCoveragePct)}.`,
        `Median time to first byte: ${ms(s.medianTtfbMs)} (target under ${ms(CWV_THRESHOLDS.ttfbGoodMs)}).`,
        '',
        'The full page list with status, title, description, H1, canonical and word count is in the attached pages CSV.',
      ].join('\n'),
    },
    ...(crawl.aiSearch ? [{ heading: 'AI search readiness', body: aiSearchSection(crawl.aiSearch, crawl.robots.present) }] : []),
    {
      heading: 'On-page findings',
      body: [
        `Measured on ${html.length} HTML page(s) that returned 200:`,
        bullets([
          `Title present: ${pctTxt(s.titleCoveragePct)}${pick('duplicate_titles') ? `; ${pick('duplicate_titles')!.evidence}` : '; no duplicate titles'}`,
          `Meta description present: ${pctTxt(s.metaDescriptionCoveragePct)}${pick('duplicate_meta_descriptions') ? `; ${pick('duplicate_meta_descriptions')!.evidence}` : ''}`,
          `Exactly one H1: ${html.filter((pg) => pg.h1.length === 1).length} of ${html.length} pages`,
          `Structured data: ${pctTxt(s.structuredDataPct)} of pages (${[...new Set(html.flatMap((pg) => pg.structuredDataTypes))].slice(0, 8).join(', ') || 'none found'})`,
          `Images missing alt text: ${pctTxt(s.imagesMissingAltPct)}`,
          `Average visible words per page: ${s.avgWordCount ?? 'n/a'}; pages under 200 words: ${html.filter((pg) => pg.wordCount < 200).length}`,
          `Mobile viewport tag: ${html.filter((pg) => pg.hasViewport).length} of ${html.length} pages; html lang: ${crawl.pages[0]?.lang ?? 'missing'}`,
        ]),
        '',
        `Homepage title: "${crawl.pages[0]?.title ?? 'missing'}" (${crawl.pages[0]?.title?.length ?? 0} chars).`,
        `Homepage meta description: ${crawl.pages[0]?.metaDescription ? `"${crawl.pages[0].metaDescription.slice(0, 200)}" (${crawl.pages[0].metaDescription.length} chars)` : 'missing'}.`,
        `Homepage H1: ${crawl.pages[0]?.h1.length ? `"${crawl.pages[0].h1[0].slice(0, 120)}"` : 'missing'}.`,
      ].join('\n'),
    },
    {
      heading: 'Broken links',
      body: crawl.brokenLinks.length
        ? [
            `${crawl.brokenLinks.length} broken link target(s) out of ${crawl.linksChecked} checked (internal: any 4xx/5xx or no response; outbound: 404, 410 or 5xx only, because many sites refuse bots with 403):`,
            bullets(
              crawl.brokenLinks
                .slice(0, 20)
                .map((b) => `${b.url} — HTTP ${b.status || `no response${b.error ? ` (${b.error})` : ''}`} — linked from ${b.foundOn}${b.internal ? '' : ' (outbound)'}`),
            ),
            ...(crawl.brokenLinks.length > 20 ? [`...and ${crawl.brokenLinks.length - 20} more in the attached JSON.`] : []),
          ].join('\n')
        : `No broken links among the ${crawl.linksChecked} link targets checked on ${crawl.pages.length} crawled page(s). Internal links count as broken on any 4xx/5xx or no response; outbound links on 404, 410 or 5xx.`,
    },
    { heading: 'Core Web Vitals and page speed', body: performanceSection(site) },
    { heading: 'Competitor benchmark', body: benchmarkSection(m) },
    {
      heading: 'Content and term gap vs competitors',
      body: m.termGap.length
        ? [
            'Words and phrases that appear repeatedly in competitors’ titles, headings and opening copy but nowhere on your crawled pages. This compares page text only; it is not search-volume data.',
            bullets(m.termGap.map((t) => `"${t.term}" — used by ${t.competitorsUsing} of ${m.competitors.length} competitor(s), ${t.competitorMentions} mention(s)`)),
            '',
            'Use the relevant ones in service-page headings, FAQs and new pages; ignore terms that do not fit your offer.',
          ].join('\n')
        : m.competitors.length
          ? 'Competitor pages were compared with yours, and no recurring terms were found on their titles, headings and opening copy that are missing from your crawled pages. This compares page text only; it is not search-volume data.'
          : 'No competitor URLs were given, so no term comparison was run. The comparison needs at least one competitor site to read; it uses page text only and is not search-volume data.',
    },
    {
      heading: 'Prioritized fix list',
      body: m.issues.length
        ? m.issues.map((i, n) => issueLine(i, n + 1)).join('\n\n')
        : `No issues were detected on the ${crawl.pages.length} crawled page(s) by the checks listed in the method section. Re-run after major site changes to keep this baseline.`,
    },
    { heading: '90-day roadmap', body: roadmap(m, input.clientName) },
    {
      heading: 'Method and data sources',
      body: [
        `Crawler: our own crawler (user agent "OmniSEOAudit/1.0"), same host only, breadth-first from the homepage plus sitemap URLs, up to ${crawl.pageLimit} pages and 3 links deep, respecting robots.txt disallow rules. Run ${fmtUtc(crawl.startedAt)} to ${fmtUtc(crawl.finishedAt)}.`,
        `Performance: ${performanceSourceLabel(p)}. PageSpeed Insights adds Google's real-user Chrome UX Report data when the site has enough traffic; a local Lighthouse run gives lab numbers only.`,
        'Checks: HTTP status and redirects, robots.txt, XML sitemap, title, meta description, H1, canonical, meta robots, viewport, lang, structured data, image alt text, word count, internal and outbound link status, time to first byte, AI crawler access in robots.txt, llms.txt.',
        'Attached files: pages CSV (one row per crawled URL) and the raw measurements JSON (every value in this PDF).',
      ].join('\n'),
    },
  ];

  return {
    title: `SEO + AI visibility audit — ${host(site.url)}`,
    subtitle: `${input.clientName} · measured ${fmtUtc(m.startedAt)}`,
    sections,
  };
}

/** Returned when the buyer never gave a site URL: nothing was measured, and the order must not pass QA. */
export function buildSeoAuditIntakeMissingDoc(clientName: string): StructuredDeliverableDoc {
  const body =
    'This order has no website URL, so no crawl and no performance test were run and this document contains no measurements. Reply with the site URL (and up to three competitor URLs) and we will run the audit.';
  return {
    title: 'SEO audit — website URL needed',
    subtitle: clientName,
    sections: [{ heading: 'Status', body }],
  };
}
