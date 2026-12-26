const pdfInputs: Array<{ title: string; sections: Array<{ heading: string; body: string }> }> = [];
const saved: Array<{ filename: string; type: string; content: string }> = [];

jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

jest.mock('../../modules/billing/service/deliverable-document-pdf.service', () => ({
  generateDeliverablePdf: jest.fn(async (input: { title: string; sections: Array<{ heading: string; body: string }> }) => {
    pdfInputs.push(input);
    return { buffer: Buffer.from('%PDF-1.4 seo'), pageCount: 6, byteLength: 24000 };
  }),
  generateDeliverablePdfBuffer: jest.fn(async () => Buffer.from('%PDF-1.4 seo')),
}));

jest.mock('../../modules/billing/service/deliverable-artifact-store.service', () => ({
  DeliverableArtifactStoreService: jest.fn().mockImplementation(() => {
    const save = (input: { filename: string; type: string; downloadLabel?: string; content?: string; buffer?: Buffer }) => {
      saved.push({ filename: input.filename, type: input.type, content: input.content ?? input.buffer?.toString('utf8') ?? '' });
      return { type: input.type, filename: input.filename, storagePath: `/tmp/seo/${input.filename}`, downloadLabel: input.downloadLabel };
    };
    return { saveBuffer: save, saveText: save, dir: (u: string, p: string) => `/tmp/seo-test/${u}/${p}` };
  }),
}));

jest.mock('../../modules/billing/lib/deliverable-handlers/commercial-companion', () => ({
  ...jest.requireActual('../../modules/billing/lib/deliverable-handlers/commercial-companion'),
  attachServiceAndCommercialCompanion: jest.fn(async () => ({})),
  mergeServiceCompanion: jest.fn((base: unknown) => base),
}));

import { fulfillSeoAudit } from '../../modules/billing/lib/deliverable-handlers/marketing-retainer.handler';
import { runFulfillmentQualityChecklist } from '../../modules/billing/lib/fulfillment-quality-checklist';
import type { SeoAuditMeasurement } from '../../modules/billing/lib/seo-audit/seo-audit-measurement';
import type { FulfillmentContext } from '../../modules/billing/lib/deliverable-handlers/types';

const ctx: FulfillmentContext = {
  paymentId: 'pay-seo-1',
  userId: 'user-seo',
  deliverableId: 'seo-audit',
  jobId: 'job-seo-1',
  clientName: 'Acme Plumbing',
  purchaseType: 'deliverable',
};

function measurement(performanceMeasured: boolean): SeoAuditMeasurement {
  const page = {
    url: 'https://acme.com/', finalUrl: 'https://acme.com/', status: 200, redirectHops: 0, contentType: 'text/html', ttfbMs: 140,
    bytes: 40000, depth: 0, title: 'Acme Plumbing — emergency plumber', metaDescription: null, metaRobots: null,
    canonical: 'https://acme.com/', lang: 'en', hasViewport: true, h1: ['Emergency plumber'], h2Count: 3, wordCount: 640,
    imagesTotal: 4, imagesMissingAlt: 2, structuredDataTypes: [], hreflangCount: 0, internalLinks: 12, externalLinks: 2,
    topicText: 'emergency plumber',
  };
  const crawl = {
    startUrl: 'https://acme.com/', origin: 'https://acme.com', https: true, startedAt: '2026-12-26T10:00:00.000Z',
    finishedAt: '2026-12-26T10:01:00.000Z', pageLimit: 30, pageLimitReached: false, pages: [page],
    robots: { status: 200, present: true, disallowAll: false, disallowRules: [], sitemaps: [] },
    sitemap: { url: 'https://acme.com/sitemap.xml', status: 200, present: true, urlCount: 1, isIndex: false, sampleUrls: [] },
    linksChecked: 14, brokenLinks: [], blockedByRobots: [],
  };
  const performance = performanceMeasured
    ? {
        status: 'measured' as const, url: 'https://acme.com/', source: 'pagespeed_insights' as const, tool: 'PageSpeed Insights (Lighthouse 12.8.2)',
        strategy: 'mobile' as const, measuredAt: '2026-12-26T10:02:00.000Z',
        lab: { performanceScore: 71, seoScore: 92, lcpMs: 2900, cls: 0.02, tbtMs: 150, fcpMs: 1300, speedIndexMs: 2400, serverResponseMs: 200, totalByteWeight: 800000 },
        field: { scope: 'origin' as const, lcpMs: 2600, inpMs: 210, cls: 0.04, overall: 'AVERAGE' },
        opportunities: [],
      }
    : { status: 'not_measured' as const, url: 'https://acme.com/', attempted: ['lighthouse_local' as const], reason: 'Local Lighthouse: timed out', attemptedAt: '2026-12-26T10:02:00.000Z' };
  const summary = {
    url: 'https://acme.com/', reachable: true, https: true, pagesCrawled: 1, okPages: 1, errorPages: 0, robotsPresent: true,
    sitemapPresent: true, sitemapUrlCount: 1, titleCoveragePct: 100, metaDescriptionCoveragePct: 0, h1CoveragePct: 100,
    canonicalCoveragePct: 100, structuredDataPct: 0, avgWordCount: 640, medianTtfbMs: 140, imagesMissingAltPct: 50, brokenLinks: 0,
    performance,
  };
  return {
    version: 1,
    intake: { siteUrl: 'https://acme.com/', competitorUrls: [] },
    startedAt: '2026-12-26T10:00:00.000Z',
    finishedAt: '2026-12-26T10:03:00.000Z',
    site: { url: 'https://acme.com/', crawl, performance, summary },
    competitors: [],
    issues: [
      { id: 'missing_meta_description', severity: 'medium', title: 'Pages without a meta description', evidence: '1 of 1 HTML pages have no meta description.', fix: 'Write one.', affectedUrls: ['https://acme.com/'] },
    ],
    termGap: [],
    complete: performanceMeasured,
  };
}

const seoItem = (result: Awaited<ReturnType<typeof fulfillSeoAudit>>) =>
  runFulfillmentQualityChecklist('seo-audit', result).items.find((i) => i.id === 'seo_measured');

beforeEach(() => {
  pdfInputs.length = 0;
  saved.length = 0;
});

describe('seo-audit fulfillment', () => {
  it('delivers a measured PDF, pages CSV and measurements JSON and passes the measurement gate', async () => {
    const measure = jest.fn(async () => ({ measurement: measurement(true), cached: false }));
    const result = await fulfillSeoAudit(ctx, { loadIntake: async () => ({ siteUrl: 'https://acme.com/', competitorUrls: [] }), measure });
    expect(measure.mock.calls[0]).toEqual([{ siteUrl: 'https://acme.com/', competitorUrls: [] }, '/tmp/seo-test/user-seo/pay-seo-1/seo-measurement-cache.json']);
    expect(result.artifacts.map((a) => a.filename)).toEqual([
      'seo-audit-report.pdf',
      'seo_audit_md.md',
      'seo-audit-pages.csv',
      'seo-audit-measurements.json',
    ]);
    const pdfText = pdfInputs[0].sections.map((s) => s.body).join('\n');
    expect(pdfText).toContain('Source: PageSpeed Insights (Lighthouse 12.8.2). Device: mobile emulation. Measured: 2026-12-26 10:02 UTC.');
    expect(pdfText).toContain('INP 210 ms — needs improvement');
    expect(result.metadata?.seoMeasurement).toMatchObject({ siteUrl: 'https://acme.com/', pagesCrawled: 1, performanceStatus: 'measured', performanceSource: 'pagespeed_insights', lcpMs: 2600, fieldData: true });
    expect(seoItem(result)).toMatchObject({ passed: true });
    const json = JSON.parse(saved.find((s) => s.filename === 'seo-audit-measurements.json')!.content);
    expect(json.site.crawl.pages[0].topicText).toBeUndefined();
  });

  it('stays partial and fails QA when performance was not measured', async () => {
    const result = await fulfillSeoAudit(ctx, {
      loadIntake: async () => ({ siteUrl: 'https://acme.com/', competitorUrls: [] }),
      measure: async () => ({ measurement: measurement(false), cached: true }),
    });
    expect(result.status).toBe('partial');
    expect(result.metadata?.reason).toBe('seo_performance_not_measured');
    expect(seoItem(result)).toMatchObject({ passed: false });
    expect(pdfInputs[0].sections.find((s) => s.heading === 'Core Web Vitals and page speed')!.body).toContain('NOT MEASURED');
  });

  it('without a site URL it measures nothing and blocks release', async () => {
    const measure = jest.fn();
    const result = await fulfillSeoAudit(ctx, { loadIntake: async () => null, measure });
    expect(measure).not.toHaveBeenCalled();
    expect(result.status).toBe('partial');
    expect(result.metadata?.reason).toBe('seo_site_url_missing');
    const item = seoItem(result);
    expect(item?.passed).toBe(false);
    expect(item?.message).toMatch(/requires the buyer site URL/);
  });
});
