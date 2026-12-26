import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  isAllowedResolvedIp,
  isNonPublicIp,
  normalizeCompetitorUrls,
  normalizeSeoSiteUrl,
  SeoUrlError,
} from '../../modules/billing/lib/seo-audit/seo-url-guard';
import { publicOnlyLookup, seoHttpFetch, type SeoFetchResponse, type SeoFetcher } from '../../modules/billing/lib/seo-audit/seo-http';
import { crawlSite, parseRobotsTxt } from '../../modules/billing/lib/seo-audit/seo-crawler';
import {
  measurePerformance,
  parseCruxField,
  parseLighthouseResult,
  type SeoPerformanceResult,
} from '../../modules/billing/lib/seo-audit/seo-performance';
import { computeTermGap, detectIssues } from '../../modules/billing/lib/seo-audit/seo-analysis';
import {
  getOrRunSeoAuditMeasurement,
  pagesCsv,
  readSeoAuditIntake,
  runSeoAuditMeasurement,
} from '../../modules/billing/lib/seo-audit/seo-audit-measurement';
import { buildMeasuredSeoAuditDoc } from '../../modules/billing/lib/seo-audit/seo-audit-report';
import { resolveSeoAuditCheckoutIntake } from '../../modules/billing/lib/seo-audit/seo-audit-intake';
import { assessDocumentQuality, documentSubstancePasses, substanceThresholdFor } from '../../modules/billing/lib/deliverable-handlers/artifact-helpers';

type Page = { status?: number; body?: string; contentType?: string; location?: string };

function fakeFetcher(pages: Record<string, Page>, calls: string[] = []): SeoFetcher {
  return async (url, opts) => {
    calls.push(`${opts?.method ?? 'GET'} ${url}`);
    const p = pages[url];
    const base: SeoFetchResponse = {
      url,
      finalUrl: url,
      status: 404,
      redirects: [],
      contentType: 'text/html',
      headers: {},
      body: '',
      bytes: 0,
      ttfbMs: 120,
      totalMs: 150,
      truncated: false,
    };
    if (!p) return base;
    const body = opts?.method === 'HEAD' ? '' : (p.body ?? '');
    return { ...base, status: p.status ?? 200, body, bytes: body.length, contentType: p.contentType ?? 'text/html' };
  };
}

const words = (n: number, w = 'plumbing') => Array.from({ length: n }, (_, i) => `${w}${i % 7 === 0 ? '' : ` word${i}`}`).join(' ');

const html = (o: { title?: string; desc?: string; h1?: string; links?: string[]; body?: string; canonical?: string; ld?: boolean }) =>
  `<!doctype html><html lang="en"><head>${o.title ? `<title>${o.title}</title>` : ''}` +
  `${o.desc ? `<meta name="description" content="${o.desc}">` : ''}` +
  `<meta name="viewport" content="width=device-width">` +
  `${o.canonical ? `<link rel="canonical" href="${o.canonical}">` : ''}` +
  `${o.ld ? '<script type="application/ld+json">{"@context":"https://schema.org","@type":"LocalBusiness"}</script>' : ''}` +
  `</head><body>${o.h1 ? `<h1>${o.h1}</h1>` : ''}<p>${o.body ?? words(300)}</p>` +
  `${(o.links ?? []).map((l) => `<a href="${l}">link</a>`).join('')}<img src="/a.png"></body></html>`;

function siteFixture(): Record<string, Page> {
  return {
    'https://acme-plumbing.com/': {
      body: html({
        title: 'Acme Plumbing — emergency plumber in Belgrade',
        desc: 'Emergency plumbing repairs in Belgrade within 60 minutes, fixed prices, licensed plumbers.',
        h1: 'Emergency plumber in Belgrade',
        canonical: 'https://acme-plumbing.com/',
        ld: true,
        links: ['/services', '/about', '/old-page', '/private/admin', 'https://partner.example.org/gone', 'https://bot-wall.example.net/'],
      }),
    },
    'https://acme-plumbing.com/robots.txt': {
      contentType: 'text/plain',
      body: 'User-agent: *\nDisallow: /private/\nSitemap: https://acme-plumbing.com/sitemap.xml\n',
    },
    'https://acme-plumbing.com/sitemap.xml': {
      contentType: 'application/xml',
      body: '<?xml version="1.0"?><urlset><url><loc>https://acme-plumbing.com/</loc></url><url><loc>https://acme-plumbing.com/services</loc></url><url><loc>https://acme-plumbing.com/contact</loc></url></urlset>',
    },
    'https://acme-plumbing.com/services': {
      body: html({ title: 'Acme Plumbing', h1: 'Services', body: words(120) }),
    },
    'https://acme-plumbing.com/about': {
      body: html({ title: 'Acme Plumbing', desc: 'About us', h1: 'About' }),
    },
    'https://acme-plumbing.com/contact': { body: html({ title: 'Contact Acme Plumbing today', h1: 'Contact' }) },
    'https://partner.example.org/gone': { status: 404 },
    'https://bot-wall.example.net/': { status: 403 },
  };
}

const measuredPerf = (url: string, over: Partial<Extract<SeoPerformanceResult, { status: 'measured' }>> = {}): SeoPerformanceResult => ({
  status: 'measured',
  url,
  source: 'lighthouse_local',
  tool: 'Lighthouse 12.8.2 (lab run on our server, mobile emulation)',
  strategy: 'mobile',
  measuredAt: '2026-12-26T10:15:00.000Z',
  lab: {
    performanceScore: 54,
    seoScore: 83,
    lcpMs: 4870,
    cls: 0.18,
    tbtMs: 640,
    fcpMs: 2100,
    speedIndexMs: 3900,
    serverResponseMs: 310,
    totalByteWeight: 2_400_000,
  },
  field: null,
  opportunities: [{ title: 'Properly size images', savingsMs: 1200 }],
  ...over,
});

describe('SEO URL guard', () => {
  it('normalizes bare domains to https and strips the fragment', () => {
    expect(normalizeSeoSiteUrl('example.com/#top')).toBe('https://example.com/');
    expect(normalizeSeoSiteUrl('http://www.example.com/shop?x=1')).toBe('http://www.example.com/shop?x=1');
  });

  it.each([
    'http://localhost/',
    'http://127.0.0.1/',
    'http://10.0.0.5/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/',
    'https://printer.local/',
    'https://intranet/',
    'https://example.com:8443/',
    'https://user:pw@example.com/',
    'ftp://example.com/',
    'file:///etc/passwd',
  ])('refuses %s', (raw) => {
    expect(() => normalizeSeoSiteUrl(raw)).toThrow(SeoUrlError);
  });

  it('classifies private, CGNAT, mapped and documentation ranges as non-public', () => {
    for (const ip of ['10.1.2.3', '172.16.0.1', '100.64.0.1', '0.0.0.0', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1', '2001:db8::1']) {
      expect(isNonPublicIp(ip)).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) {
      expect(isNonPublicIp(ip)).toBe(false);
    }
  });

  it('trusts fake-IP DNS answers only when opted in, and only in 198.18.0.0/15', () => {
    expect(isAllowedResolvedIp('198.18.128.14', {})).toBe(false);
    const env = { SEO_AUDIT_FAKE_IP_DNS: '1' };
    expect(isAllowedResolvedIp('198.18.128.14', env)).toBe(true);
    expect(isAllowedResolvedIp('198.19.255.1', env)).toBe(true);
    for (const ip of ['10.0.0.1', '127.0.0.1', '169.254.169.254', '100.64.0.1', '192.168.1.1', '::1']) {
      expect(isAllowedResolvedIp(ip, env)).toBe(false);
    }
    expect(isAllowedResolvedIp('8.8.8.8', {})).toBe(true);
    expect(() => normalizeSeoSiteUrl('http://198.18.0.5/')).toThrow(SeoUrlError);
  });

  it('dedupes competitors by host, drops the client site, caps at three', () => {
    expect(
      normalizeCompetitorUrls(['www.rival.com', 'https://rival.com/x', 'acme.com', 'other.com'], 'https://www.acme.com/'),
    ).toEqual(['https://www.rival.com/', 'https://other.com/']);
    expect(() => normalizeCompetitorUrls(['a.com', 'b.com', 'c.com', 'd.com'], 'https://acme.com/')).toThrow(/At most 3/);
  });

  it('refuses to connect when DNS resolves to a non-public address', (done) => {
    publicOnlyLookup('localhost', { family: 0 }, (err) => {
      expect(err?.message).toMatch(/Blocked non-public address/);
      done();
    });
  });

  it('seoHttpFetch returns an error instead of fetching a private URL', async () => {
    const res = await seoHttpFetch('http://127.0.0.1:80/');
    expect(res.status).toBe(0);
    expect(res.error).toMatch(/Private or local/);
  });
});

describe('robots.txt and crawl', () => {
  it('reads disallow rules for * and sitemap lines', () => {
    const parsed = parseRobotsTxt('User-agent: Googlebot\nDisallow: /g\n\nUser-agent: *\nDisallow: /tmp/\nDisallow:\nSitemap: https://x.com/s.xml');
    expect(parsed).toEqual({ disallowRules: ['/tmp/'], sitemaps: ['https://x.com/s.xml'], disallowAll: false });
    expect(parseRobotsTxt('User-agent: *\nDisallow: /').disallowAll).toBe(true);
  });

  it('crawls same-host pages, seeds from the sitemap, respects robots and finds broken links', async () => {
    const calls: string[] = [];
    const crawl = await crawlSite('https://acme-plumbing.com/', { fetcher: fakeFetcher(siteFixture(), calls) });
    const urls = crawl.pages.map((p) => p.url).sort();
    expect(urls).toEqual([
      'https://acme-plumbing.com/',
      'https://acme-plumbing.com/about',
      'https://acme-plumbing.com/contact',
      'https://acme-plumbing.com/old-page',
      'https://acme-plumbing.com/services',
    ]);
    expect(crawl.robots.present).toBe(true);
    expect(crawl.sitemap).toMatchObject({ present: true, urlCount: 3 });
    expect(crawl.blockedByRobots).toEqual(['https://acme-plumbing.com/private/admin']);
    expect(calls.some((c) => c.includes('/private/admin'))).toBe(false);
    const broken = crawl.brokenLinks.map((b) => `${b.status} ${b.url}`).sort();
    // 403 from an outbound bot wall is not a broken link; 404s are.
    expect(broken).toEqual(['404 https://acme-plumbing.com/old-page', '404 https://partner.example.org/gone']);
    const home = crawl.pages.find((p) => p.url === 'https://acme-plumbing.com/')!;
    expect(home).toMatchObject({ status: 200, lang: 'en', hasViewport: true, imagesTotal: 1, imagesMissingAlt: 1 });
    expect(home.structuredDataTypes).toEqual(['LocalBusiness']);
    expect(home.title).toBe('Acme Plumbing — emergency plumber in Belgrade');
    expect(calls).toContain('GET https://acme-plumbing.com/llms.txt');
    expect(crawl.aiSearch?.llmsTxt).toEqual({ url: 'https://acme-plumbing.com/llms.txt', status: 404, present: false });
    expect(new Set(crawl.aiSearch?.crawlers.map((c) => c.status))).toEqual(new Set(['partial']));
  });

  it('flags robots.txt rules that hide the site from AI search crawlers', async () => {
    const site = siteFixture();
    site['https://acme-plumbing.com/robots.txt'] = {
      contentType: 'text/plain',
      body: 'User-agent: *\nDisallow: /private/\n\nUser-agent: OAI-SearchBot\nUser-agent: GPTBot\nDisallow: /\n',
    };
    const crawl = await crawlSite('https://acme-plumbing.com/', { fetcher: fakeFetcher(site) });
    const issue = detectIssues(crawl, null).find((i) => i.id === 'ai_crawlers_blocked');
    expect(issue).toMatchObject({ severity: 'medium', title: 'robots.txt blocks AI search crawlers' });
    expect(issue?.evidence).toContain('OAI-SearchBot (OpenAI), GPTBot (OpenAI)');
  });

  it('reports an unreachable site without inventing pages', async () => {
    const down: SeoFetcher = async (url) => ({
      url, finalUrl: url, status: 0, redirects: [], contentType: '', headers: {}, body: '', bytes: 0, ttfbMs: 0, totalMs: 0,
      truncated: false, error: 'getaddrinfo ENOTFOUND',
    });
    const crawl = await crawlSite('https://nope.example/', { fetcher: down });
    expect(crawl.error).toMatch(/ENOTFOUND/);
    expect(crawl.pages).toHaveLength(0);
    expect(detectIssues(crawl, null).map((i) => i.id)).toEqual(['site_unreachable']);
  });
});

describe('performance measurement', () => {
  const lhr = {
    lighthouseVersion: '12.8.2',
    fetchTime: '2026-12-26T09:00:00.000Z',
    categories: { performance: { score: 0.61 }, seo: { score: 0.9 } },
    audits: {
      'largest-contentful-paint': { numericValue: 3200 },
      'cumulative-layout-shift': { numericValue: 0.05 },
      'total-blocking-time': { numericValue: 250 },
      'first-contentful-paint': { numericValue: 1500 },
      'speed-index': { numericValue: 2800 },
      'server-response-time': { numericValue: 180 },
      'total-byte-weight': { numericValue: 900000 },
      'render-blocking-resources': { title: 'Eliminate render-blocking resources', details: { type: 'opportunity', overallSavingsMs: 600 } },
      'tiny': { title: 'Tiny', details: { type: 'opportunity', overallSavingsMs: 20 } },
    },
  };

  it('parses Lighthouse lab metrics and keeps only meaningful opportunities', () => {
    const parsed = parseLighthouseResult(lhr);
    expect(parsed.lab).toMatchObject({ performanceScore: 61, seoScore: 90, lcpMs: 3200, cls: 0.05, tbtMs: 250 });
    expect(parsed.opportunities).toEqual([{ title: 'Eliminate render-blocking resources', savingsMs: 600 }]);
  });

  it('parses CrUX field percentiles (CLS is reported x100)', () => {
    expect(
      parseCruxField(
        {
          overall_category: 'SLOW',
          metrics: {
            LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2900 },
            INTERACTION_TO_NEXT_PAINT: { percentile: 240 },
            CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 12 },
          },
        },
        'url',
      ),
    ).toEqual({ scope: 'url', lcpMs: 2900, inpMs: 240, cls: 0.12, overall: 'SLOW' });
    expect(parseCruxField(undefined, 'url')).toBeNull();
  });

  it('uses PageSpeed Insights when a key is set, including real-user data', async () => {
    const fetchJson = jest.fn(async (_url: string, _timeoutMs: number) => ({
      status: 200,
      json: {
        lighthouseResult: lhr,
        loadingExperience: { metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2900 }, INTERACTION_TO_NEXT_PAINT: { percentile: 180 } } },
      },
    }));
    const r = await measurePerformance('https://x.com/', { pagespeedApiKey: 'k', fetchJson, chromePath: null });
    expect(fetchJson.mock.calls[0][0]).toContain('strategy=mobile');
    expect(r).toMatchObject({ status: 'measured', source: 'pagespeed_insights', measuredAt: '2026-12-26T09:00:00.000Z' });
    expect(r.status === 'measured' && r.field?.inpMs).toBe(180);
  });

  it('falls back to local Lighthouse when PageSpeed fails', async () => {
    const r = await measurePerformance('https://x.com/', {
      pagespeedApiKey: 'k',
      fetchJson: async () => ({ status: 429, json: { error: { message: 'Quota exceeded' } } }),
      runLighthouse: async () => lhr,
    });
    expect(r).toMatchObject({ status: 'measured', source: 'lighthouse_local', field: null });
  });

  it('returns not_measured with the reason when nothing could measure', async () => {
    const r = await measurePerformance('https://x.com/', { pagespeedApiKey: null, chromePath: null });
    expect(r.status).toBe('not_measured');
    expect(r.status === 'not_measured' && r.reason).toMatch(/no Chromium found.*PAGESPEED_API_KEY is not set/);
    const failed = await measurePerformance('https://x.com/', {
      pagespeedApiKey: null,
      runLighthouse: async () => ({ runtimeError: { code: 'NO_FCP', message: 'The page did not paint' } }),
    });
    expect(failed.status === 'not_measured' && failed.reason).toMatch(/NO_FCP/);
  });
});

describe('analysis, report and caching', () => {
  const deps = (perf: (url: string) => SeoPerformanceResult = (u) => measuredPerf(u)) => ({
    fetcher: fakeFetcher({
      ...siteFixture(),
      'https://rival.com/': {
        body: html({
          title: 'Rival — 24/7 emergency plumber',
          h1: 'Boiler repair and drain cleaning',
          body: `Boiler repair, drain cleaning and boiler repair again. Drain cleaning prices. ${words(200, 'boiler')}`,
          ld: true,
        }),
      },
      'https://rival2.com/': {
        body: html({ title: 'Rival two', h1: 'Drain cleaning experts', body: `Drain cleaning and boiler repair, drain cleaning fast. ${words(200, 'drain')}` }),
      },
    }),
    measure: async (u: string) => perf(u),
    now: () => new Date('2026-12-26T10:00:00.000Z'),
  });

  it('turns the crawl and lab numbers into prioritized issues with evidence', async () => {
    const m = await runSeoAuditMeasurement({ siteUrl: 'https://acme-plumbing.com/', competitorUrls: [] }, deps());
    const ids = m.issues.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['error_pages', 'broken_internal_links', 'broken_external_links', 'duplicate_titles', 'missing_meta_description', 'lcp_slow', 'cls_high', 'tbt_high', 'images_missing_alt']));
    expect(ids).not.toContain('inp_slow');
    expect(m.issues[0].severity).toBe('high');
    expect(m.issues.find((i) => i.id === 'lcp_slow')!.evidence).toBe('LCP 4.9 s on mobile (lab, measured 2026-12-26).');
    expect(m.complete).toBe(true);
  });

  it('finds terms competitors share that the client never uses', () => {
    const gap = computeTermGap('emergency plumber belgrade fixed prices', [
      'boiler repair, drain cleaning, boiler repair service',
      'drain cleaning and boiler repair. drain cleaning',
    ]);
    expect(gap.map((g) => g.term)).toEqual(expect.arrayContaining(['boiler repair', 'drain cleaning']));
    expect(gap.every((g) => g.competitorsUsing === 2)).toBe(true);
    expect(computeTermGap('anything', [])).toEqual([]);
  });

  it('report shows measured numbers with the measurement date, benchmark and CSV', async () => {
    const m = await runSeoAuditMeasurement(
      { siteUrl: 'https://acme-plumbing.com/', competitorUrls: ['https://rival.com/', 'https://rival2.com/'] },
      deps(),
    );
    const doc = buildMeasuredSeoAuditDoc({ clientName: 'Acme Plumbing d.o.o.', industryLabel: 'Home services', measurement: m });
    const text = doc.sections.map((s) => `${s.heading}\n${s.body}`).join('\n\n');
    expect(doc.subtitle).toBe('Acme Plumbing d.o.o. · measured 2026-12-26 10:00 UTC');
    expect(text).toContain('Measured: 2026-12-26 10:15 UTC');
    expect(text).toContain('Largest Contentful Paint 4.9 s — poor');
    expect(text).toContain('Performance score (mobile lab): acme-plumbing.com (you) 54 | rival.com 54 | rival2.com 54');
    expect(text).toMatch(/"(boiler repair|drain cleaning)" — used by 2 of 2 competitor/);
    expect(text).toContain('INP needs real users, so it is not reported');
    expect(text).not.toMatch(/INP \d/);
    expect(text).toContain('404 https://partner.example.org/gone'.replace('404 ', ''));
    expect(doc.title).toBe('SEO + AI visibility audit — acme-plumbing.com');
    const ai = doc.sections.find((s) => s.heading === 'AI search readiness')!.body;
    expect(ai).toContain('PerplexityBot (Perplexity, Perplexity search results): allowed, except /private/');
    expect(ai).toContain('llms.txt: not found (HTTP 404)');
    expect(ai).toContain('Not measured: how often ChatGPT, Perplexity, Gemini or Claude mention or cite your business.');
    const csv = pagesCsv(m.site.crawl).split('\n');
    expect(csv[0]).toMatch(/^url,final_url,status/);
    expect(csv).toHaveLength(m.site.crawl.pages.length + 2);
    for (const re of [/OmniTrix/i, /Honesty/i, /value thesis/i, /System Admin/, /target 5–10/]) expect(text).not.toMatch(re);
    const threshold = substanceThresholdFor('seo-audit')!;
    expect(documentSubstancePasses(assessDocumentQuality(doc, { clientName: 'Acme Plumbing d.o.o.' }), threshold)).toBe(true);
  });

  it('never prints performance numbers that were not measured', async () => {
    const m = await runSeoAuditMeasurement(
      { siteUrl: 'https://acme-plumbing.com/', competitorUrls: ['https://rival.com/'] },
      deps((u) => ({ status: 'not_measured', url: u, attempted: ['lighthouse_local'], reason: 'Local Lighthouse: timed out', attemptedAt: '2026-12-26T10:20:00.000Z' })),
    );
    expect(m.complete).toBe(false);
    const doc = buildMeasuredSeoAuditDoc({ clientName: 'Acme Plumbing d.o.o.', measurement: m });
    const perf = doc.sections.find((s) => s.heading === 'Core Web Vitals and page speed')!.body;
    expect(perf).toContain('Status: NOT MEASURED');
    expect(perf).toContain('Local Lighthouse: timed out');
    expect(perf).not.toMatch(/\d+(\.\d+)? s\b|\d+ ms\b|score \d/);
    const bench = doc.sections.find((s) => s.heading === 'Competitor benchmark')!.body;
    expect(bench).toContain('LCP (mobile lab): acme-plumbing.com (you) not measured | rival.com not measured');
    expect(m.issues.map((i) => i.id)).not.toEqual(expect.arrayContaining(['lcp_slow']));
  });

  it('reuses one measurement per payment and re-runs when the intake changes', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-cache-'));
    const file = path.join(dir, 'seo-measurement-cache.json');
    const measure = jest.fn(async (u: string) => measuredPerf(u));
    const d = { ...deps(), measure };
    const intake = { siteUrl: 'https://acme-plumbing.com/', competitorUrls: [] };
    const first = await getOrRunSeoAuditMeasurement(intake, file, d);
    const second = await getOrRunSeoAuditMeasurement(intake, file, d);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(measure).toHaveBeenCalledTimes(1);
    await getOrRunSeoAuditMeasurement({ ...intake, competitorUrls: ['https://rival.com/'] }, file, d);
    expect(measure).toHaveBeenCalledTimes(3);
    const later = await getOrRunSeoAuditMeasurement({ ...intake, competitorUrls: ['https://rival.com/'] }, file, {
      ...d,
      now: () => new Date('2026-12-26T17:00:00.000Z'),
    });
    expect(later.cached).toBe(false);
  });
});

describe('checkout intake', () => {
  it('requires a site URL for seo-audit, its industry SKUs and combos that include it', () => {
    expect(() => resolveSeoAuditCheckoutIntake({ deliverableId: 'seo-audit' })).toThrow(/needs your website address/);
    expect(() => resolveSeoAuditCheckoutIntake({ deliverableId: 'seo-audit__retail', seoSiteUrl: ' ' })).toThrow(SeoUrlError);
    expect(() =>
      resolveSeoAuditCheckoutIntake({ deliverableId: 'custom-combo', comboPartBaseIds: ['landing', 'seo-audit'] }),
    ).toThrow(SeoUrlError);
    expect(
      resolveSeoAuditCheckoutIntake({ deliverableId: 'seo-audit', seoSiteUrl: 'acme.com', seoCompetitorUrls: ['rival.com', 'acme.com'] }),
    ).toEqual({ siteUrl: 'https://acme.com/', competitorUrls: ['https://rival.com/'] });
  });

  it('ignores SEO fields for other packages and rejects private competitor hosts', () => {
    expect(resolveSeoAuditCheckoutIntake({ deliverableId: 'landing', seoSiteUrl: 'http://127.0.0.1' })).toBeNull();
    expect(() =>
      resolveSeoAuditCheckoutIntake({ deliverableId: 'seo-audit', seoSiteUrl: 'acme.com', seoCompetitorUrls: ['10.0.0.1'] }),
    ).toThrow(/Competitor URL: Private or local/);
  });

  it('reads the intake back from payment metadata and drops garbage', () => {
    expect(readSeoAuditIntake({ seoAudit: { siteUrl: 'https://acme.com/', competitorUrls: ['rival.com', 7] } })).toEqual({
      siteUrl: 'https://acme.com/',
      competitorUrls: ['https://rival.com/'],
    });
    expect(readSeoAuditIntake({ seoAudit: { siteUrl: 'http://localhost/' } })).toBeNull();
    expect(readSeoAuditIntake({})).toBeNull();
    expect(readSeoAuditIntake(null)).toBeNull();
  });
});
