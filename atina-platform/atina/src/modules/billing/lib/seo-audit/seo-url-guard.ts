import net from 'net';

export const SEO_MAX_COMPETITORS = 3;

export class SeoUrlError extends Error {}

const BLOCKED_HOSTNAMES = /^(localhost|localhost\.localdomain|ip6-localhost|ip6-loopback)$|\.(localhost|local|internal|lan|home|corp|intranet)$/i;

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const PRIVATE_V4: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

function isPrivateIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  return PRIVATE_V4.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (value & mask) === (ipv4ToInt(base) & mask);
  });
}

/** True for loopback, private, link-local, CGNAT, multicast, documentation and cloud-metadata ranges. */
export function isNonPublicIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIpv4(ip);
  if (family !== 6) return true;
  const lower = ip.toLowerCase();
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  if (lower === '::' || lower === '::1') return true;
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(lower) || lower.startsWith('64:ff9b:') || lower.startsWith('2001:db8');
}

/**
 * SEO_AUDIT_FAKE_IP_DNS=1 is for hosts whose DNS answers with fake IPs in 198.18.0.0/15 and routes them
 * through an egress proxy (sandboxed VMs). Only that range is trusted, and only for DNS answers:
 * IP literals in buyer URLs stay blocked.
 */
export function isAllowedResolvedIp(ip: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isNonPublicIp(ip)) return true;
  if (env.SEO_AUDIT_FAKE_IP_DNS !== '1' || net.isIP(ip) !== 4) return false;
  return ipv4ToInt(ip) >>> 17 === ipv4ToInt('198.18.0.0') >>> 17;
}

/**
 * Normalizes a buyer-supplied site URL: http(s) only, default ports, no credentials,
 * public hostname (IP literals must be public). Returns the URL without hash.
 */
export function normalizeSeoSiteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new SeoUrlError('Site URL is empty');
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new SeoUrlError(`Not a valid URL: ${trimmed.slice(0, 80)}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SeoUrlError('Only http and https sites can be audited');
  }
  if (url.username || url.password) throw new SeoUrlError('URLs with credentials are not accepted');
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw new SeoUrlError('Only sites on the standard ports 80/443 can be audited');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isNonPublicIp(host)) throw new SeoUrlError('Private or local addresses cannot be audited');
  } else if (BLOCKED_HOSTNAMES.test(host) || !host.includes('.')) {
    throw new SeoUrlError('The site must be on a public domain');
  }
  url.hash = '';
  return url.toString();
}

export function normalizeCompetitorUrls(raw: readonly string[] | null | undefined, siteUrl: string): string[] {
  const siteHost = new URL(siteUrl).hostname.replace(/^www\./, '');
  const out: string[] = [];
  for (const entry of raw ?? []) {
    if (typeof entry !== 'string' || !entry.trim()) continue;
    const normalized = normalizeSeoSiteUrl(entry);
    const host = new URL(normalized).hostname.replace(/^www\./, '');
    if (host === siteHost) continue;
    if (out.some((u) => new URL(u).hostname.replace(/^www\./, '') === host)) continue;
    out.push(normalized);
  }
  if (out.length > SEO_MAX_COMPETITORS) {
    throw new SeoUrlError(`At most ${SEO_MAX_COMPETITORS} competitor URLs`);
  }
  return out;
}
