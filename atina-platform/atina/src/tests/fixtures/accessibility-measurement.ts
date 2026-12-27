import { checkPageHtml } from '../../modules/billing/lib/accessibility-audit/a11y-html-checks';
import { buildA11yIssues, type AccessibilityAuditMeasurement } from '../../modules/billing/lib/accessibility-audit/a11y-audit-measurement';
import type { A11yLighthouseResult } from '../../modules/billing/lib/accessibility-audit/a11y-lighthouse';

const PAGE = `<html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1>
<img src="/p1.jpg"><form><input id="q"></form><a href="/cart"><svg></svg></a></main></body></html>`;

/** Two crawled pages with HTML issues plus one Lighthouse run (measured or not). */
export function sampleAccessibilityMeasurement(browserMeasured = true): AccessibilityAuditMeasurement {
  const pages = [checkPageHtml('https://acme.shop/', PAGE), checkPageHtml('https://acme.shop/products', PAGE)];
  const lighthouse: A11yLighthouseResult[] = [
    browserMeasured
      ? {
          status: 'measured',
          url: 'https://acme.shop/',
          source: 'pagespeed_insights',
          tool: 'Google PageSpeed Insights (Lighthouse 12.8.2, axe-core)',
          measuredAt: '2026-12-27T09:02:00.000Z',
          score: 81,
          failures: [{ id: 'color-contrast', title: 'Background and foreground colors do not have a sufficient contrast ratio.', wcag: ['1.4.3'], level: 'AA', elements: 7, selectors: ['footer p'] }],
          passedAudits: 22,
          manualAudits: 10,
        }
      : { status: 'not_measured', url: 'https://acme.shop/', attempted: ['lighthouse_local'], reason: 'the browser test on our server could not load the page', attemptedAt: '2026-12-27T09:02:00.000Z' },
  ];
  return {
    version: 1,
    intake: { siteUrl: 'https://acme.shop/' },
    startedAt: '2026-12-27T09:00:00.000Z',
    finishedAt: '2026-12-27T09:03:00.000Z',
    crawl: { startUrl: 'https://acme.shop/', origin: 'https://acme.shop', reachable: true, error: null, pageLimit: 20, pageLimitReached: false, pagesFetched: 2 },
    pages,
    lighthouse,
    issues: buildA11yIssues(pages, lighthouse),
    complete: browserMeasured,
  };
}
