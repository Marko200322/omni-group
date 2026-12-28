import dns from 'dns';
import http from 'http';
import https from 'https';
import type { LookupFunction } from 'net';
import { isAllowedResolvedIp, normalizeSeoSiteUrl, SeoUrlError } from './seo-url-guard';

export const SEO_USER_AGENT = 'Mozilla/5.0 (compatible; OmniSEOAudit/1.0; +https://omnigrouptech.com)';

export type SeoFetchResponse = {
  url: string;
  finalUrl: string;
  status: number;
  redirects: string[];
  contentType: string;
  headers: Record<string, string>;
  body: string;
  bytes: number;
  ttfbMs: number;
  totalMs: number;
  truncated: boolean;
  error?: string;
};

export type SeoFetchOptions = {
  method?: 'GET' | 'HEAD';
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
};

export type SeoFetcher = (url: string, opts?: SeoFetchOptions) => Promise<SeoFetchResponse>;

/** Resolves like dns.lookup but refuses non-public addresses, so redirects and DNS changes cannot reach internal hosts. */
export const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const list = (addresses as dns.LookupAddress[]).filter((a) => isAllowedResolvedIp(a.address));
    if (!list.length) {
      return callback(new Error(`Blocked non-public address for ${hostname}`), '', 0);
    }
    if ((options as dns.LookupOptions).all) {
      return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    }
    return callback(null, list[0].address, list[0].family);
  });
};

function requestOnce(
  url: string,
  opts: Required<Pick<SeoFetchOptions, 'method' | 'maxBytes' | 'timeoutMs'>>,
): Promise<Omit<SeoFetchResponse, 'url' | 'finalUrl' | 'redirects' | 'totalMs'>> {
  return new Promise((resolve) => {
    const started = Date.now();
    const target = new URL(url);
    const client = target.protocol === 'https:' ? https : http;
    const req = client.request(
      target,
      {
        method: opts.method,
        lookup: publicOnlyLookup,
        timeout: opts.timeoutMs,
        headers: {
          'User-Agent': SEO_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
          'Accept-Encoding': 'identity',
        },
      },
      (res) => {
        const ttfbMs = Date.now() - started;
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) {
          if (v != null) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        let truncated = false;
        res.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > opts.maxBytes) {
            truncated = true;
            res.destroy();
            return;
          }
          chunks.push(chunk);
        });
        const finish = () =>
          resolve({
            status: res.statusCode ?? 0,
            contentType: headers['content-type'] ?? '',
            headers,
            body: Buffer.concat(chunks).toString('utf8'),
            bytes,
            ttfbMs,
            truncated,
          });
        res.on('end', finish);
        res.on('close', finish);
        res.on('error', finish);
      },
    );
    req.on('timeout', () => req.destroy(new Error(`Timed out after ${opts.timeoutMs} ms`)));
    req.on('error', (err) =>
      resolve({
        status: 0,
        contentType: '',
        headers: {},
        body: '',
        bytes: 0,
        ttfbMs: Date.now() - started,
        truncated: false,
        error: err.message,
      }),
    );
    req.end();
  });
}

/** GET/HEAD with manual redirects; every hop is re-validated (scheme, port, public address). */
export const seoHttpFetch: SeoFetcher = async (url, opts = {}) => {
  const method = opts.method ?? 'GET';
  const maxBytes = opts.maxBytes ?? 2_000_000;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const maxRedirects = opts.maxRedirects ?? 5;
  const started = Date.now();
  const redirects: string[] = [];
  let current = url;
  for (let hop = 0; ; hop += 1) {
    try {
      current = normalizeSeoSiteUrl(current);
    } catch (err) {
      return {
        url,
        finalUrl: current,
        status: 0,
        redirects,
        contentType: '',
        headers: {},
        body: '',
        bytes: 0,
        ttfbMs: 0,
        totalMs: Date.now() - started,
        truncated: false,
        error: err instanceof SeoUrlError ? err.message : String(err),
      };
    }
    const res = await requestOnce(current, { method, maxBytes, timeoutMs });
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location && hop < maxRedirects) {
      redirects.push(current);
      current = new URL(location, current).toString();
      continue;
    }
    return { ...res, url, finalUrl: current, redirects, totalMs: Date.now() - started };
  }
};
