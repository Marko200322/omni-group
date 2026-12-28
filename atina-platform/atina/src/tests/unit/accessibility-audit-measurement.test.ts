import os from 'os';
import path from 'path';
import fs from 'fs';
import { checkPageHtml, A11Y_HTML_RULES } from '../../modules/billing/lib/accessibility-audit/a11y-html-checks';
import {
  measureAccessibilityLighthouse,
  parseAccessibilityLhr,
} from '../../modules/billing/lib/accessibility-audit/a11y-lighthouse';
import {
  buildA11yIssues,
  getOrRunAccessibilityAuditMeasurement,
  issuesCsv,
  readAccessibilityAuditIntake,
  runAccessibilityAuditMeasurement,
} from '../../modules/billing/lib/accessibility-audit/a11y-audit-measurement';
import {
  orderIncludesAccessibilityAudit,
  resolveAccessibilityCheckoutIntake,
} from '../../modules/billing/lib/accessibility-audit/a11y-audit-intake';
import {
  buildAccessibilityAuditDoc,
  buildAccessibilityStatementDraft,
} from '../../modules/billing/lib/accessibility-audit/a11y-audit-report';
import { scanClientText } from '../../modules/billing/lib/client-text-hygiene';
import { SeoUrlError } from '../../modules/billing/lib/seo-audit/seo-url-guard';
import type { SeoFetcher, SeoFetchResponse } from '../../modules/billing/lib/seo-audit/seo-http';

const BAD_PAGE = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, user-scalable=no">
</head><body>
<img src="/hero.jpg">
<img src="/logo.png" alt="Acme">
<img src="/spacer.gif" alt="">
<a href="/services"><img src="/icon.svg"></a>
<a href="/about">Read more</a>
<a href="/contact" aria-label="Contact us">Read more</a>
<button class="todo-menu"><svg></svg></button>
<form><input type="email" id="email"><label for="name">Name</label><input id="name"><input type="hidden" name="t"></form>
<iframe src="https://maps.example.com/embed"></iframe>
<video src="/promo.mp4" autoplay></video>
<div aria-hidden="true"><a href="/hidden">Hidden link</a></div>
<span tabindex="3">x</span>
<h2>Services</h2><h4>Plumbing</h4><h3></h3>
<table><tr><td>a</td></tr><tr><td>b</td></tr></table>
</body></html>`;

const GOOD_PAGE = `<!doctype html><html lang="en"><head><title>Acme — plumbers</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body><a href="#main">Skip to content</a><main id="main"><h1>Acme</h1><h2>Services</h2>
<img src="/a.jpg" alt="Van"><a href="/services">Our services</a>
<label>Email <input type="email"></label><button>Send</button></main></body></html>`;

const ids = (html: string) => checkPageHtml('https://acme.com/', html).findings.map((f) => f.ruleId).sort();

describe('accessibility HTML checks', () => {
  it('flags the WCAG failures it can decide from markup', () => {
    expect(ids(BAD_PAGE)).toEqual(
      [
        'html-lang',
        'document-title',
        'image-alt',
        'link-name',
        'link-vague',
        'button-name',
        'form-label',
        'frame-title',
        'meta-viewport-zoom',
        'autoplay-audio',
        'video-captions',
        'bypass-blocks',
        'table-headers',
        'aria-hidden-focus',
        'positive-tabindex',
        'heading-missing-h1',
        'heading-order',
        'empty-heading',
      ].sort(),
    );
    const r = checkPageHtml('https://acme.com/', BAD_PAGE);
    expect(r.findings.find((f) => f.ruleId === 'image-alt')).toMatchObject({ count: 2 });
    expect(r.findings.find((f) => f.ruleId === 'form-label')).toMatchObject({ count: 1, examples: ['input#email attr="email"'] });
    expect(r.elementsChecked).toMatchObject({ images: 4, buttons: 1, iframes: 1 });
    expect(Object.keys(A11Y_HTML_RULES)).toEqual(expect.arrayContaining(r.findings.map((f) => f.ruleId)));
  });

  it('passes a clean page and never copies page text into examples', () => {
    expect(ids(GOOD_PAGE)).toEqual([]);
    const examples = checkPageHtml('https://acme.com/', BAD_PAGE).findings.flatMap((f) => f.examples);
    expect(examples.join(' ')).not.toMatch(/Read more|Hidden link|Plumbing/);
    // "todo" classes would trip the delivery hygiene gate; such descriptors are dropped.
    expect(examples.some((e) => /todo/i.test(e))).toBe(false);
  });

  it('matches axe on names from child titles and on invisible spacer images', () => {
    const page = `<html lang="en"><head><title>News</title></head><body><main><h1>News</h1>
<a href="vote?id=1"><div class="votearrow" title="upvote"></div></a>
<img src="s.gif" height="10" width="0"><img src="pixel.gif" width="1" height="1"><img src="y18.svg" width="18" height="18">
</main></body></html>`;
    const r = checkPageHtml('https://news.example/', page);
    expect(r.findings.find((f) => f.ruleId === 'link-name')).toBeUndefined();
    expect(r.findings.find((f) => f.ruleId === 'image-alt')).toMatchObject({ count: 1, examples: ['img src="y18.svg"'] });
  });
});

const LHR = {
  lighthouseVersion: '12.8.2',
  fetchTime: '2026-12-27T09:00:00.000Z',
  categories: {
    accessibility: {
      score: 0.78,
      auditRefs: [{ id: 'color-contrast' }, { id: 'image-alt' }, { id: 'heading-order' }, { id: 'document-title' }, { id: 'focus-traps' }],
    },
  },
  audits: {
    'color-contrast': {
      id: 'color-contrast',
      title: 'Background and foreground colors do not have a sufficient contrast ratio.',
      score: 0,
      scoreDisplayMode: 'binary',
      details: { items: [{ node: { selector: 'footer > p' } }, { node: { selector: 'a.btn' } }, { node: { selector: '.todo' } }] },
    },
    'image-alt': { id: 'image-alt', title: 'Image elements do not have `[alt]` attributes', score: 0, scoreDisplayMode: 'binary', details: { items: [{ node: { selector: 'img.hero' } }] } },
    'heading-order': { id: 'heading-order', title: 'Heading elements are not in a sequentially-descending order', score: 0, scoreDisplayMode: 'binary', details: { items: [] } },
    'document-title': { id: 'document-title', title: 'Document has a `<title>` element', score: 1, scoreDisplayMode: 'binary' },
    'focus-traps': { id: 'focus-traps', title: 'User focus is not accidentally trapped', score: null, scoreDisplayMode: 'manual' },
  },
};

describe('Lighthouse accessibility parsing and fallback', () => {
  it('reads score, failing axe rules with WCAG criteria, passes and manual checks', () => {
    const parsed = parseAccessibilityLhr(LHR);
    expect(parsed.score).toBe(78);
    expect(parsed.passedAudits).toBe(1);
    expect(parsed.manualAudits).toBe(1);
    expect(parsed.failures.map((f) => f.id)).toEqual(['color-contrast', 'image-alt', 'heading-order']);
    expect(parsed.failures[0]).toMatchObject({ wcag: ['1.4.3'], level: 'AA', elements: 3, selectors: ['footer > p', 'a.btn'] });
    expect(parsed.failures[0].title).toBe('Background and foreground colors do not have a sufficient contrast ratio');
    expect(parsed.failures[1].title).toBe('Image elements do not have [alt] attributes');
  });

  it('uses PageSpeed Insights when a key exists, else the local browser, else reports not measured', async () => {
    const psi = await measureAccessibilityLighthouse('https://acme.com/', {
      pagespeedApiKey: 'k',
      fetchJson: async (u) => {
        expect(u).toContain('category=accessibility');
        return { status: 200, json: { lighthouseResult: LHR } };
      },
    });
    expect(psi).toMatchObject({ status: 'measured', source: 'pagespeed_insights', score: 78 });

    const local = await measureAccessibilityLighthouse('https://acme.com/', {
      pagespeedApiKey: 'k',
      fetchJson: async () => ({ status: 429, json: null }),
      runLighthouse: async () => LHR,
    });
    expect(local).toMatchObject({ status: 'measured', source: 'lighthouse_local' });

    const none = await measureAccessibilityLighthouse('https://acme.com/', {
      pagespeedApiKey: '',
      chromePath: null,
      now: () => new Date('2026-12-27T09:00:00Z'),
    });
    expect(none).toMatchObject({ status: 'not_measured', attempted: [], reason: 'no browser test was available on our server' });
    if (none.status === 'not_measured') expect(scanClientText(none.reason)).toEqual([]);
  });
});

function res(url: string, status: number, body: string, contentType = 'text/html'): SeoFetchResponse {
  return { url, finalUrl: url, status, redirects: [], contentType, headers: {}, body, bytes: body.length, ttfbMs: 50, totalMs: 60, truncated: false };
}

const SITE: Record<string, string> = {
  'https://acme.com/': GOOD_PAGE.replace('<a href="/services">', '<a href="/services">').replace('</main>', '<a href="/contact">Contact</a></main>'),
  'https://acme.com/services': BAD_PAGE,
  'https://acme.com/contact': GOOD_PAGE,
};
const fakeFetcher: SeoFetcher = async (url) => (SITE[url] ? res(url, 200, SITE[url]) : res(url, 404, 'nope', 'text/plain'));

describe('accessibility audit measurement', () => {
  const now = () => new Date('2026-12-27T09:00:00.000Z');
  const lighthouse = jest.fn(async (url: string) => ({
    status: 'measured' as const,
    url,
    source: 'lighthouse_local' as const,
    tool: 'Lighthouse 12.8.2 with axe-core',
    measuredAt: '2026-12-27T09:01:00.000Z',
    ...parseAccessibilityLhr(LHR),
  }));

  it('crawls, checks every HTML page, browser-tests key pages and merges issues', async () => {
    const m = await runAccessibilityAuditMeasurement({ siteUrl: 'https://acme.com/' }, { fetcher: fakeFetcher, lighthouse, now });
    expect(m.pages.map((p) => p.url).sort()).toEqual(['https://acme.com/', 'https://acme.com/contact', 'https://acme.com/services']);
    expect(lighthouse).toHaveBeenCalledTimes(3);
    expect(m.complete).toBe(true);
    expect(m.crawl).toMatchObject({ reachable: true, error: null });
    const imageAlt = m.issues.find((i) => i.id === 'image-alt')!;
    expect(imageAlt.source).toBe('html');
    expect(imageAlt.pages).toEqual(expect.arrayContaining(['https://acme.com/services', 'https://acme.com/']));
    const contrast = m.issues.find((i) => i.id === 'color-contrast')!;
    expect(contrast).toMatchObject({ source: 'lighthouse', severity: 'high', occurrences: 9 });
    expect(m.issues[0].severity).toBe('high');
    const csv = issuesCsv(m);
    expect(csv.split('\n')[0]).toBe('issue,source,wcag,level,priority,page,occurrences_on_page,examples,fix');
    expect(csv).toContain('https://acme.com/services');
  });

  it('is incomplete when the site cannot be reached or no browser test ran', async () => {
    const down: SeoFetcher = async (url) => ({ ...res(url, 0, ''), error: 'ENOTFOUND' });
    const m = await runAccessibilityAuditMeasurement({ siteUrl: 'https://down.example/' }, { fetcher: down, lighthouse, now });
    expect(m.complete).toBe(false);
    expect(m.crawl.reachable).toBe(false);

    const noBrowser = await runAccessibilityAuditMeasurement(
      { siteUrl: 'https://acme.com/' },
      { fetcher: fakeFetcher, now, lighthouse: async (url) => ({ status: 'not_measured', url, attempted: [], reason: 'x', attemptedAt: now().toISOString() }) },
    );
    expect(noBrowser.complete).toBe(false);
    expect(noBrowser.pages.length).toBe(3);
  });

  it('reuses a fresh cached measurement for the same site', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-')), 'cache.json');
    const first = await getOrRunAccessibilityAuditMeasurement({ siteUrl: 'https://acme.com/' }, file, { fetcher: fakeFetcher, lighthouse, now });
    const second = await getOrRunAccessibilityAuditMeasurement({ siteUrl: 'https://acme.com/' }, file, { fetcher: fakeFetcher, lighthouse, now });
    expect([first.cached, second.cached]).toEqual([false, true]);
    const other = await getOrRunAccessibilityAuditMeasurement({ siteUrl: 'https://acme.com/contact' }, file, { fetcher: fakeFetcher, lighthouse, now });
    expect(other.cached).toBe(false);
  });

  it('builds a substantive, hygiene-clean report and statement draft from the measurement', async () => {
    const m = await runAccessibilityAuditMeasurement({ siteUrl: 'https://acme.com/' }, { fetcher: fakeFetcher, lighthouse, now });
    const doc = buildAccessibilityAuditDoc({ clientName: 'Acme Plumbing', industryLabel: 'Home services', industrySlug: 'home_services', measurement: m });
    expect(doc.sections.length).toBeGreaterThanOrEqual(8);
    const text = doc.sections.map((s) => `${s.heading}\n${s.body}`).join('\n');
    expect(text.length).toBeGreaterThan(4000);
    expect(doc.sections.every((s) => s.body.length >= 160)).toBe(true);
    expect(text).toContain('Prepared for Acme Plumbing');
    expect(text).toContain('accessibility score 78/100');
    expect(text).toContain('not legal advice');
    expect(text).toMatch(/Week 1/);
    expect(scanClientText(text, 'report.md')).toEqual([]);
    const statement = buildAccessibilityStatementDraft({ clientName: 'Acme Plumbing', measurement: m });
    expect(statement).toContain('partially conformant');
    expect(scanClientText(statement, 'accessibility-statement-draft.md')).toEqual([]);
    expect(scanClientText(issuesCsv(m), 'accessibility-issues.csv')).toEqual([]);
    expect(scanClientText(JSON.stringify(m), 'accessibility-measurements.json')).toEqual([]);
  });

  it('says nothing was measured when the browser test did not run', async () => {
    const m = await runAccessibilityAuditMeasurement(
      { siteUrl: 'https://acme.com/' },
      { fetcher: fakeFetcher, now, lighthouse: async (url) => ({ status: 'not_measured', url, attempted: ['lighthouse_local'], reason: 'the browser test on our server could not load the page', attemptedAt: now().toISOString() }) },
    );
    const doc = buildAccessibilityAuditDoc({ clientName: 'Acme', measurement: m });
    const browser = doc.sections.find((s) => s.heading.startsWith('Browser test'))!;
    expect(browser.body).toContain('NOT MEASURED');
    expect(doc.sections[0].body).toContain('colour contrast and other rendered checks are not reported');
  });

  it('merges a browser-only finding across pages without double counting HTML findings', () => {
    const page = checkPageHtml('https://acme.com/services', BAD_PAGE);
    const run = { status: 'measured' as const, url: 'https://acme.com/services', source: 'lighthouse_local' as const, tool: 't', measuredAt: 'x', ...parseAccessibilityLhr(LHR) };
    const issues = buildA11yIssues([page], [run, { ...run, url: 'https://acme.com/' }]);
    expect(issues.find((i) => i.id === 'image-alt')!.occurrences).toBe(2);
    expect(issues.find((i) => i.id === 'color-contrast')!).toMatchObject({ occurrences: 6, pages: ['https://acme.com/services', 'https://acme.com/'] });
  });
});

describe('accessibility audit intake', () => {
  it('is required for the package, its industry SKUs and combos that include it', () => {
    expect(orderIncludesAccessibilityAudit('accessibility-audit__retail')).toBe(true);
    expect(orderIncludesAccessibilityAudit('custom-combo', ['landing', 'accessibility-audit'])).toBe(true);
    expect(orderIncludesAccessibilityAudit('seo-audit')).toBe(false);
    expect(resolveAccessibilityCheckoutIntake({ deliverableId: 'landing', accessibilitySiteUrl: 'x' })).toBeNull();
    expect(() => resolveAccessibilityCheckoutIntake({ deliverableId: 'accessibility-audit' })).toThrow(SeoUrlError);
    expect(() => resolveAccessibilityCheckoutIntake({ deliverableId: 'accessibility-audit', accessibilitySiteUrl: 'http://127.0.0.1' })).toThrow(SeoUrlError);
    expect(resolveAccessibilityCheckoutIntake({ deliverableId: 'accessibility-audit', accessibilitySiteUrl: 'acme.com' })).toEqual({ siteUrl: 'https://acme.com/' });
    expect(
      resolveAccessibilityCheckoutIntake({ deliverableId: 'custom-combo', comboPartBaseIds: ['seo-audit', 'accessibility-audit'], seoSiteUrl: 'https://acme.com' }),
    ).toEqual({ siteUrl: 'https://acme.com/' });
  });

  it('reads the stored intake from payment metadata and rejects garbage', () => {
    expect(readAccessibilityAuditIntake({ accessibilityAudit: { siteUrl: 'https://acme.com' } })).toEqual({ siteUrl: 'https://acme.com/' });
    expect(readAccessibilityAuditIntake({ accessibilityAudit: { siteUrl: 'file:///etc/passwd' } })).toBeNull();
    expect(readAccessibilityAuditIntake({ seoAudit: { siteUrl: 'https://acme.com' } })).toBeNull();
    expect(readAccessibilityAuditIntake(null)).toBeNull();
  });
});
