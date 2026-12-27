import dns from 'dns';
import { domainToASCII } from 'url';
import { config } from '../../../config';
import { resolveBaseDeliverableId } from '../../billing/lib/industry-package-id';

/** Packages whose client site may be served on the client's own domain. */
export const CUSTOM_DOMAIN_DELIVERABLE_IDS = new Set(['website-subscription']);

export function isCustomDomainEligibleDeliverable(deliverableId: string | null | undefined): boolean {
  if (!deliverableId?.trim()) return false;
  return CUSTOM_DOMAIN_DELIVERABLE_IDS.has(resolveBaseDeliverableId(deliverableId.trim()));
}

const LABEL_RE = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;
const RESERVED_TLDS = new Set(['localhost', 'local', 'internal', 'test', 'example', 'invalid', 'onion', 'lan', 'home']);

/** Lowercase ASCII hostname, or null when the input is not a public domain name. */
export function normalizeCustomDomain(raw: string | null | undefined): string | null {
  let s = String(raw ?? '').trim().toLowerCase();
  if (!s || s.includes('@') || /\s/.test(s)) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0] ?? '';
  s = s.replace(/:\d+$/, '').replace(/\.+$/, '');
  if (!s) return null;
  const ascii = domainToASCII(s);
  if (!ascii || ascii.length > 253) return null;
  const labels = ascii.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL_RE.test(l))) return null;
  const tld = labels[labels.length - 1]!;
  if (!TLD_RE.test(tld) || RESERVED_TLDS.has(tld)) return null;
  return ascii;
}

function hostOf(url: string | null | undefined): string | null {
  if (!url?.trim()) return null;
  try {
    return new URL(url.includes('://') ? url : `https://${url}`).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

/** Platform hostnames (marketing/API) — never accepted as a client domain. */
export function platformHosts(): string[] {
  const hosts = [
    hostOf(config.app.webUrl),
    hostOf(config.app.url),
    hostOf(process.env.CUSTOM_DOMAIN_DNS_TARGET),
    hostOf(process.env.SITE_DOMAIN),
  ]
    .filter((h): h is string => Boolean(h) && h !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(h!))
    .map((h) => h.replace(/^www\./, ''));
  return Array.from(new Set(hosts));
}

export function isPlatformDomain(domain: string): boolean {
  return platformHosts().some((h) => domain === h || domain.endsWith(`.${h}`));
}

/** The stored domain and its www / apex twin are served by the same site. */
export function customDomainHostAliases(domain: string): string[] {
  return domain.startsWith('www.') ? [domain, domain.slice(4)] : [domain, `www.${domain}`];
}

export type CustomDomainDnsTarget = {
  /** CNAME target for subdomains (and ALIAS/ANAME apex records where the DNS host supports them). */
  hostname: string;
  /** A record values for the apex domain. */
  ipv4: string[];
  /** AAAA values of the target host; any other AAAA on the client domain blocks the check. */
  ipv6: string[];
};

export type DnsResolver = Pick<typeof dns.promises, 'resolve4' | 'resolve6' | 'resolveCname'>;

async function safeLookup(fn: () => Promise<string[]>): Promise<string[]> {
  try {
    return await fn();
  } catch {
    return [];
  }
}

function parseIpv4List(raw: string | undefined): string[] {
  return String(raw ?? '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter((s) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(s));
}

export async function resolveCustomDomainDnsTarget(
  resolver: DnsResolver = dns.promises,
): Promise<CustomDomainDnsTarget> {
  const hostname = hostOf(process.env.CUSTOM_DOMAIN_DNS_TARGET) ?? hostOf(config.app.webUrl) ?? 'localhost';
  let ipv4 = parseIpv4List(process.env.CUSTOM_DOMAIN_DNS_IPV4);
  if (!ipv4.length) ipv4 = await safeLookup(() => resolver.resolve4(hostname));
  const ipv6 = await safeLookup(() => resolver.resolve6(hostname));
  return { hostname, ipv4, ipv6 };
}

export type CustomDomainDnsCheck = {
  ok: boolean;
  domain: string;
  foundA: string[];
  foundAAAA: string[];
  foundCname: string[];
  expected: CustomDomainDnsTarget;
  reason?: 'no_records' | 'points_elsewhere' | 'extra_a_records' | 'stale_aaaa_records' | 'target_unknown';
};

/**
 * The domain must resolve only to the platform (all A records ours, or a CNAME to the target host);
 * a leftover A record at the old host would make certificate issuance and visits flaky.
 */
export async function checkCustomDomainDns(
  domain: string,
  resolver: DnsResolver = dns.promises,
  target?: CustomDomainDnsTarget,
): Promise<CustomDomainDnsCheck> {
  const expected = target ?? (await resolveCustomDomainDnsTarget(resolver));
  const [foundA, foundAAAA, foundCnameRaw] = await Promise.all([
    safeLookup(() => resolver.resolve4(domain)),
    safeLookup(() => resolver.resolve6(domain)),
    safeLookup(() => resolver.resolveCname(domain)),
  ]);
  const foundCname = foundCnameRaw.map((c) => c.toLowerCase().replace(/\.+$/, ''));
  const base = { domain, foundA, foundAAAA, foundCname, expected };
  if (foundCname.includes(expected.hostname)) return { ...base, ok: true };
  if (foundAAAA.some((ip) => !expected.ipv6.includes(ip))) {
    return { ...base, ok: false, reason: 'stale_aaaa_records' };
  }
  if (!expected.ipv4.length) return { ...base, ok: false, reason: 'target_unknown' };
  if (!foundA.length) return { ...base, ok: false, reason: 'no_records' };
  const ours = foundA.filter((ip) => expected.ipv4.includes(ip));
  if (!ours.length) return { ...base, ok: false, reason: 'points_elsewhere' };
  if (ours.length < foundA.length) return { ...base, ok: false, reason: 'extra_a_records' };
  return { ...base, ok: true };
}

export function customDomainDnsInstructions(domain: string, target: CustomDomainDnsTarget): string[] {
  const apex = domain.startsWith('www.') ? domain.slice(4) : domain;
  const lines: string[] = [];
  if (target.ipv4.length) {
    lines.push(
      `Main domain (${apex}): A record for host "@" → ${target.ipv4.join(', ')}, plus CNAME for host "www" → ${target.hostname}`,
    );
  }
  if (!domain.startsWith('www.')) {
    lines.push(`Subdomain instead (for example shop.${apex}): CNAME for that host → ${target.hostname}`);
  }
  lines.push('Delete any other A or AAAA records on the same host, then press "Check DNS" (changes can take up to a few hours).');
  return lines;
}
