import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

export type SeoPerformanceSource = 'pagespeed_insights' | 'lighthouse_local';

export type SeoLabMetrics = {
  performanceScore: number | null;
  seoScore: number | null;
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
  fcpMs: number | null;
  speedIndexMs: number | null;
  serverResponseMs: number | null;
  totalByteWeight: number | null;
};

/** Real-user (CrUX) p75 values; only PageSpeed Insights returns them, and only for sites with enough traffic. */
export type SeoFieldMetrics = {
  scope: 'url' | 'origin';
  lcpMs: number | null;
  inpMs: number | null;
  cls: number | null;
  overall: string | null;
};

export type SeoPerformanceResult =
  | {
      status: 'measured';
      url: string;
      source: SeoPerformanceSource;
      tool: string;
      strategy: 'mobile';
      measuredAt: string;
      lab: SeoLabMetrics;
      field: SeoFieldMetrics | null;
      opportunities: Array<{ title: string; savingsMs: number | null }>;
    }
  | {
      status: 'not_measured';
      url: string;
      attempted: SeoPerformanceSource[];
      reason: string;
      attemptedAt: string;
    };

type LighthouseAudit = { score?: number | null; numericValue?: number; title?: string; details?: { type?: string; overallSavingsMs?: number } };
type LighthouseResult = {
  lighthouseVersion?: string;
  fetchTime?: string;
  finalDisplayedUrl?: string;
  runtimeError?: { code?: string; message?: string };
  categories?: Record<string, { score?: number | null }>;
  audits?: Record<string, LighthouseAudit>;
};

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseLighthouseResult(lhr: LighthouseResult): {
  lab: SeoLabMetrics;
  opportunities: Array<{ title: string; savingsMs: number | null }>;
} {
  const a = lhr.audits ?? {};
  const score = (key: string) => {
    const s = lhr.categories?.[key]?.score;
    return typeof s === 'number' ? Math.round(s * 100) : null;
  };
  const opportunities = Object.values(a)
    .filter((audit) => audit.details?.type === 'opportunity' && (audit.details.overallSavingsMs ?? 0) >= 100)
    .sort((x, y) => (y.details?.overallSavingsMs ?? 0) - (x.details?.overallSavingsMs ?? 0))
    .slice(0, 6)
    .map((audit) => ({ title: audit.title ?? 'Opportunity', savingsMs: num(audit.details?.overallSavingsMs) }));
  return {
    lab: {
      performanceScore: score('performance'),
      seoScore: score('seo'),
      lcpMs: num(a['largest-contentful-paint']?.numericValue),
      cls: num(a['cumulative-layout-shift']?.numericValue),
      tbtMs: num(a['total-blocking-time']?.numericValue),
      fcpMs: num(a['first-contentful-paint']?.numericValue),
      speedIndexMs: num(a['speed-index']?.numericValue),
      serverResponseMs: num(a['server-response-time']?.numericValue),
      totalByteWeight: num(a['total-byte-weight']?.numericValue),
    },
    opportunities,
  };
}

type CruxMetric = { percentile?: number; category?: string };
type CruxBlock = { overall_category?: string; metrics?: Record<string, CruxMetric> };

export function parseCruxField(loading: CruxBlock | undefined, scope: 'url' | 'origin'): SeoFieldMetrics | null {
  const m = loading?.metrics;
  if (!m || !Object.keys(m).length) return null;
  const clsRaw = num(m.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile);
  return {
    scope,
    lcpMs: num(m.LARGEST_CONTENTFUL_PAINT_MS?.percentile),
    inpMs: num(m.INTERACTION_TO_NEXT_PAINT?.percentile),
    cls: clsRaw == null ? null : clsRaw / 100,
    overall: loading?.overall_category ?? null,
  };
}

export type SeoPerformanceDeps = {
  pagespeedApiKey?: string | null;
  fetchJson?: (url: string, timeoutMs: number) => Promise<{ status: number; json: unknown }>;
  runLighthouse?: (url: string, timeoutMs: number) => Promise<LighthouseResult>;
  chromePath?: string | null;
  now?: () => Date;
};

async function defaultFetchJson(url: string, timeoutMs: number) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  return { status: res.status, json: (await res.json().catch(() => null)) as unknown };
}

export function resolveChromePath(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/usr/local/bin/google-chrome',
  ].filter((p): p is string => Boolean(p && p.trim()));
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

function lighthouseCliPath(): string {
  return path.join(path.dirname(require.resolve('lighthouse/package.json')), 'cli', 'index.js');
}

/** Runs the Lighthouse CLI in a child process so a Chrome crash or hang can never take the API down. */
export function runLighthouseCli(
  url: string,
  timeoutMs: number,
  chromePath: string,
  categories: readonly string[] = ['performance', 'seo'],
): Promise<LighthouseResult> {
  return new Promise((resolve, reject) => {
    const args = [
      lighthouseCliPath(),
      url,
      '--output=json',
      '--output-path=stdout',
      '--quiet',
      `--only-categories=${categories.join(',')}`,
      '--form-factor=mobile',
      '--max-wait-for-load=45000',
      '--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage --disable-gpu --no-first-run',
    ];
    const child = spawn(process.execPath, args, {
      env: { ...process.env, CHROME_PATH: chromePath },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Lighthouse timed out after ${Math.round(timeoutMs / 1000)} s`));
    }, timeoutMs);
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => {
      err = (err + d.toString()).slice(-2000);
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const raw = Buffer.concat(out).toString('utf8');
      try {
        resolve(JSON.parse(raw) as LighthouseResult);
      } catch {
        reject(new Error(`Lighthouse exited with code ${code}: ${err.trim().split('\n').pop() ?? 'no output'}`));
      }
    });
  });
}

export async function measurePerformance(url: string, deps: SeoPerformanceDeps = {}): Promise<SeoPerformanceResult> {
  const now = deps.now ?? (() => new Date());
  const attempted: SeoPerformanceSource[] = [];
  const reasons: string[] = [];
  const key = deps.pagespeedApiKey ?? process.env.PAGESPEED_API_KEY ?? null;

  if (key && key.trim()) {
    attempted.push('pagespeed_insights');
    const api =
      'https://www.googleapis.com/pagespeedonline/v5/runPagespeed?' +
      new URLSearchParams([
        ['url', url],
        ['strategy', 'mobile'],
        ['category', 'performance'],
        ['category', 'seo'],
        ['key', key.trim()],
      ]).toString();
    try {
      const { status, json } = await (deps.fetchJson ?? defaultFetchJson)(api, 120_000);
      const body = json as {
        lighthouseResult?: LighthouseResult;
        loadingExperience?: CruxBlock & { id?: string };
        originLoadingExperience?: CruxBlock;
        error?: { message?: string };
      } | null;
      if (status === 200 && body?.lighthouseResult && !body.lighthouseResult.runtimeError?.code) {
        const parsed = parseLighthouseResult(body.lighthouseResult);
        return {
          status: 'measured',
          url,
          source: 'pagespeed_insights',
          tool: `PageSpeed Insights (Lighthouse ${body.lighthouseResult.lighthouseVersion ?? ''})`.replace(' )', ')'),
          strategy: 'mobile',
          measuredAt: body.lighthouseResult.fetchTime ?? now().toISOString(),
          lab: parsed.lab,
          field:
            parseCruxField(body.loadingExperience, 'url') ?? parseCruxField(body.originLoadingExperience, 'origin'),
          opportunities: parsed.opportunities,
        };
      }
      reasons.push(
        `PageSpeed Insights: ${body?.error?.message?.slice(0, 160) ?? body?.lighthouseResult?.runtimeError?.message ?? `HTTP ${status}`}`,
      );
    } catch (e) {
      reasons.push(`PageSpeed Insights: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const chromePath = deps.chromePath === undefined ? resolveChromePath() : deps.chromePath;
  if (deps.runLighthouse || chromePath) {
    attempted.push('lighthouse_local');
    try {
      const lhr = await (deps.runLighthouse ?? ((u, t) => runLighthouseCli(u, t, chromePath!)))(url, 150_000);
      if (lhr.runtimeError?.code) throw new Error(`${lhr.runtimeError.code}: ${lhr.runtimeError.message ?? ''}`.trim());
      const parsed = parseLighthouseResult(lhr);
      if (parsed.lab.lcpMs == null && parsed.lab.performanceScore == null) {
        throw new Error('Lighthouse returned no performance metrics');
      }
      return {
        status: 'measured',
        url,
        source: 'lighthouse_local',
        tool: `Lighthouse ${lhr.lighthouseVersion ?? ''} (lab run on our server, mobile emulation)`.replace('  ', ' '),
        strategy: 'mobile',
        measuredAt: lhr.fetchTime ?? now().toISOString(),
        lab: parsed.lab,
        field: null,
        opportunities: parsed.opportunities,
      };
    } catch (e) {
      reasons.push(`Local Lighthouse: ${e instanceof Error ? e.message : String(e)}`);
    }
  } else {
    reasons.push('Local Lighthouse: no Chromium found (set CHROME_PATH)');
  }

  if (!key || !key.trim()) reasons.push('PAGESPEED_API_KEY is not set');
  return { status: 'not_measured', url, attempted, reason: reasons.join('; '), attemptedAt: now().toISOString() };
}
