import { scanClientText } from '../client-text-hygiene';
import { resolveChromePath, runLighthouseCli } from '../seo-audit/seo-performance';

export type A11yLighthouseSource = 'pagespeed_insights' | 'lighthouse_local';

export type A11yLighthouseFailure = {
  /** axe-core rule id as reported by Lighthouse, e.g. "color-contrast". */
  id: string;
  title: string;
  wcag: string[];
  level: 'A' | 'AA' | 'best-practice';
  elements: number;
  /** CSS selectors of the first failing elements (no page text). */
  selectors: string[];
};

export type A11yLighthouseResult =
  | {
      status: 'measured';
      url: string;
      source: A11yLighthouseSource;
      tool: string;
      measuredAt: string;
      score: number | null;
      failures: A11yLighthouseFailure[];
      passedAudits: number;
      /** Audits Lighthouse lists for a person to check (not pass/fail). */
      manualAudits: number;
    }
  | {
      status: 'not_measured';
      url: string;
      attempted: A11yLighthouseSource[];
      reason: string;
      attemptedAt: string;
    };

type AuditItem = { node?: { selector?: string } };
type Audit = {
  id?: string;
  title?: string;
  score?: number | null;
  scoreDisplayMode?: string;
  details?: { items?: AuditItem[] };
};
type Lhr = {
  lighthouseVersion?: string;
  fetchTime?: string;
  runtimeError?: { code?: string; message?: string };
  categories?: { accessibility?: { score?: number | null; auditRefs?: Array<{ id: string }> } };
  audits?: Record<string, Audit>;
};

/** axe-core rule → WCAG 2.2 success criteria (rules Lighthouse runs in its accessibility category). */
export const AXE_RULE_WCAG: Record<string, { wcag: string[]; level: 'A' | 'AA' | 'best-practice' }> = {
  accesskeys: { wcag: [], level: 'best-practice' },
  'aria-allowed-attr': { wcag: ['4.1.2'], level: 'A' },
  'aria-allowed-role': { wcag: [], level: 'best-practice' },
  'aria-command-name': { wcag: ['4.1.2'], level: 'A' },
  'aria-conditional-attr': { wcag: ['4.1.2'], level: 'A' },
  'aria-deprecated-role': { wcag: ['4.1.2'], level: 'A' },
  'aria-dialog-name': { wcag: [], level: 'best-practice' },
  'aria-hidden-body': { wcag: ['4.1.2'], level: 'A' },
  'aria-hidden-focus': { wcag: ['4.1.2'], level: 'A' },
  'aria-input-field-name': { wcag: ['4.1.2'], level: 'A' },
  'aria-meter-name': { wcag: ['1.1.1'], level: 'A' },
  'aria-progressbar-name': { wcag: ['1.1.1'], level: 'A' },
  'aria-prohibited-attr': { wcag: ['4.1.2'], level: 'A' },
  'aria-required-attr': { wcag: ['4.1.2'], level: 'A' },
  'aria-required-children': { wcag: ['1.3.1'], level: 'A' },
  'aria-required-parent': { wcag: ['1.3.1'], level: 'A' },
  'aria-roles': { wcag: ['4.1.2'], level: 'A' },
  'aria-text': { wcag: [], level: 'best-practice' },
  'aria-toggle-field-name': { wcag: ['4.1.2'], level: 'A' },
  'aria-tooltip-name': { wcag: ['4.1.2'], level: 'A' },
  'aria-treeitem-name': { wcag: [], level: 'best-practice' },
  'aria-valid-attr-value': { wcag: ['4.1.2'], level: 'A' },
  'aria-valid-attr': { wcag: ['4.1.2'], level: 'A' },
  'button-name': { wcag: ['4.1.2'], level: 'A' },
  bypass: { wcag: ['2.4.1'], level: 'A' },
  'color-contrast': { wcag: ['1.4.3'], level: 'AA' },
  'definition-list': { wcag: ['1.3.1'], level: 'A' },
  dlitem: { wcag: ['1.3.1'], level: 'A' },
  'document-title': { wcag: ['2.4.2'], level: 'A' },
  'duplicate-id-aria': { wcag: ['4.1.2'], level: 'A' },
  'empty-heading': { wcag: [], level: 'best-practice' },
  'form-field-multiple-labels': { wcag: ['3.3.2'], level: 'A' },
  'frame-title': { wcag: ['4.1.2'], level: 'A' },
  'heading-order': { wcag: [], level: 'best-practice' },
  'html-has-lang': { wcag: ['3.1.1'], level: 'A' },
  'html-lang-valid': { wcag: ['3.1.1'], level: 'A' },
  'html-xml-lang-mismatch': { wcag: ['3.1.1'], level: 'A' },
  'identical-links-same-purpose': { wcag: [], level: 'best-practice' },
  'image-alt': { wcag: ['1.1.1'], level: 'A' },
  'image-redundant-alt': { wcag: [], level: 'best-practice' },
  'input-button-name': { wcag: ['4.1.2'], level: 'A' },
  'input-image-alt': { wcag: ['1.1.1', '4.1.2'], level: 'A' },
  'label-content-name-mismatch': { wcag: ['2.5.3'], level: 'A' },
  label: { wcag: ['1.3.1', '4.1.2'], level: 'A' },
  'landmark-one-main': { wcag: [], level: 'best-practice' },
  'link-in-text-block': { wcag: ['1.4.1'], level: 'A' },
  'link-name': { wcag: ['2.4.4', '4.1.2'], level: 'A' },
  list: { wcag: ['1.3.1'], level: 'A' },
  listitem: { wcag: ['1.3.1'], level: 'A' },
  'meta-refresh': { wcag: ['2.2.1'], level: 'A' },
  'meta-viewport': { wcag: ['1.4.4'], level: 'AA' },
  'object-alt': { wcag: ['1.1.1'], level: 'A' },
  'select-name': { wcag: ['4.1.2'], level: 'A' },
  'skip-link': { wcag: [], level: 'best-practice' },
  tabindex: { wcag: [], level: 'best-practice' },
  'table-duplicate-name': { wcag: [], level: 'best-practice' },
  'table-fake-caption': { wcag: ['1.3.1'], level: 'A' },
  'target-size': { wcag: ['2.5.8'], level: 'AA' },
  'td-has-header': { wcag: ['1.3.1'], level: 'A' },
  'td-headers-attr': { wcag: ['1.3.1'], level: 'A' },
  'th-has-data-cells': { wcag: ['1.3.1'], level: 'A' },
  'valid-lang': { wcag: ['3.1.2'], level: 'AA' },
  'video-caption': { wcag: ['1.2.2'], level: 'A' },
};

export function parseAccessibilityLhr(lhr: Lhr): {
  score: number | null;
  failures: A11yLighthouseFailure[];
  passedAudits: number;
  manualAudits: number;
} {
  const audits = lhr.audits ?? {};
  const refs = lhr.categories?.accessibility?.auditRefs?.map((r) => r.id) ?? Object.keys(audits);
  const failures: A11yLighthouseFailure[] = [];
  let passedAudits = 0;
  let manualAudits = 0;
  for (const id of refs) {
    const a = audits[id];
    if (!a) continue;
    if (a.scoreDisplayMode === 'manual') {
      manualAudits += 1;
      continue;
    }
    if (a.scoreDisplayMode !== 'binary') continue;
    if (a.score === 1) {
      passedAudits += 1;
      continue;
    }
    if (a.score !== 0) continue;
    const items = a.details?.items ?? [];
    const map = AXE_RULE_WCAG[id] ?? { wcag: [], level: 'best-practice' as const };
    failures.push({
      id,
      title: (a.title ?? id).replace(/`/g, '').trim().replace(/\.$/, '').slice(0, 160),
      wcag: map.wcag,
      level: map.level,
      elements: items.length,
      selectors: items
        .map((i) => (i.node?.selector ?? '').trim())
        .filter((s) => s && !scanClientText(s).length)
        .slice(0, 5)
        .map((s) => s.slice(0, 120)),
    });
  }
  const raw = lhr.categories?.accessibility?.score;
  const rank = (f: A11yLighthouseFailure) => (f.level === 'best-practice' ? 1 : 0);
  failures.sort((x, y) => rank(x) - rank(y) || y.elements - x.elements);
  return { score: typeof raw === 'number' ? Math.round(raw * 100) : null, failures, passedAudits, manualAudits };
}

export type A11yLighthouseDeps = {
  pagespeedApiKey?: string | null;
  fetchJson?: (url: string, timeoutMs: number) => Promise<{ status: number; json: unknown }>;
  runLighthouse?: (url: string, timeoutMs: number) => Promise<Lhr>;
  chromePath?: string | null;
  now?: () => Date;
};

async function defaultFetchJson(url: string, timeoutMs: number) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  return { status: res.status, json: (await res.json().catch(() => null)) as unknown };
}

/**
 * Lighthouse accessibility category (axe-core in a real browser, so colour contrast is measured).
 * Reasons in the result are client-facing: they end up in the PDF when nothing could be measured.
 */
export async function measureAccessibilityLighthouse(
  url: string,
  deps: A11yLighthouseDeps = {},
): Promise<A11yLighthouseResult> {
  const now = deps.now ?? (() => new Date());
  const attempted: A11yLighthouseSource[] = [];
  const reasons: string[] = [];
  const key = deps.pagespeedApiKey ?? process.env.PAGESPEED_API_KEY ?? null;

  if (key && key.trim()) {
    attempted.push('pagespeed_insights');
    const api =
      'https://www.googleapis.com/pagespeedonline/v5/runPagespeed?' +
      new URLSearchParams([
        ['url', url],
        ['strategy', 'mobile'],
        ['category', 'accessibility'],
        ['key', key.trim()],
      ]).toString();
    try {
      const { status, json } = await (deps.fetchJson ?? defaultFetchJson)(api, 120_000);
      const body = json as { lighthouseResult?: Lhr } | null;
      const lhr = body?.lighthouseResult;
      if (status === 200 && lhr && !lhr.runtimeError?.code && lhr.categories?.accessibility) {
        return {
          status: 'measured',
          url,
          source: 'pagespeed_insights',
          tool: `Google PageSpeed Insights (Lighthouse ${lhr.lighthouseVersion ?? ''}, axe-core)`.replace(' ,', ','),
          measuredAt: lhr.fetchTime ?? now().toISOString(),
          ...parseAccessibilityLhr(lhr),
        };
      }
      reasons.push(`Google PageSpeed Insights could not test the page (HTTP ${status})`);
    } catch {
      reasons.push('Google PageSpeed Insights did not answer in time');
    }
  }

  const chromePath = deps.chromePath === undefined ? resolveChromePath() : deps.chromePath;
  if (deps.runLighthouse || chromePath) {
    attempted.push('lighthouse_local');
    try {
      const lhr = await (deps.runLighthouse ??
        ((u: string, t: number) => runLighthouseCli(u, t, chromePath!, ['accessibility']) as Promise<Lhr>))(url, 150_000);
      if (lhr.runtimeError?.code || !lhr.categories?.accessibility) {
        throw new Error('no accessibility result');
      }
      return {
        status: 'measured',
        url,
        source: 'lighthouse_local',
        tool: `Lighthouse ${lhr.lighthouseVersion ?? ''} with axe-core (browser test on our server, mobile emulation)`.replace('  ', ' '),
        measuredAt: lhr.fetchTime ?? now().toISOString(),
        ...parseAccessibilityLhr(lhr),
      };
    } catch {
      reasons.push('the browser test on our server could not load the page');
    }
  } else {
    reasons.push('no browser test was available on our server');
  }

  return { status: 'not_measured', url, attempted, reason: reasons.join('; '), attemptedAt: now().toISOString() };
}
