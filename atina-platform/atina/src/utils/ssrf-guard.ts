import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';
import type { LookupFunction } from 'net';
import { ValidationError } from './errors';

export const BLOCKED_DESTINATION_MESSAGE = 'Destination address is not allowed';

const BLOCKED = new net.BlockList();
for (const [base, bits] of [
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
] as const) {
  BLOCKED.addSubnet(base, bits, 'ipv4');
}
// IPv4-mapped IPv6 (::ffff:a.b.c.d) is matched against the IPv4 rules by BlockList itself.
for (const [base, bits] of [
  ['::', 96],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
  ['2001:db8::', 32],
] as const) {
  BLOCKED.addSubnet(base, bits, 'ipv6');
}
BLOCKED.addAddress('::1', 'ipv6');

/** True for loopback, private, link-local, CGNAT, multicast, documentation and other non-public addresses. */
export function isBlockedAddress(ip: string): boolean {
  const bare = ip.split('%')[0];
  const family = net.isIP(bare);
  if (family === 4) return BLOCKED.check(bare, 'ipv4');
  if (family === 6) return BLOCKED.check(bare, 'ipv6');
  return true;
}

function privateDestinationsAllowed(): boolean {
  return (process.env.SCRAPER_ALLOW_PRIVATE_HOSTS || '').trim().toLowerCase() === 'true';
}

type DnsLookup = typeof dns.lookup;

/** dns.lookup wrapper that fails when any resolved address is non-public (checked at connect time). */
export function createPublicOnlyLookup(resolve: DnsLookup = dns.lookup): LookupFunction {
  return ((hostname: string, options: dns.LookupOptions, callback: (...args: unknown[]) => void) => {
    const wantAll = Boolean(options?.all);
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err);
      const list = addresses as dns.LookupAddress[];
      if (!privateDestinationsAllowed() && (!list.length || list.some((a) => isBlockedAddress(a.address)))) {
        return callback(new ValidationError(BLOCKED_DESTINATION_MESSAGE));
      }
      if (wantAll) return callback(null, list);
      return callback(null, list[0].address, list[0].family);
    });
  }) as unknown as LookupFunction;
}

/**
 * Rejects URLs whose host is a non-public IP literal (Node skips DNS lookup for literals, so the
 * agent lookup alone cannot catch them).
 */
export function assertPublicHttpUrl(rawUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ValidationError('Invalid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('URL must use http or https');
  }
  if (privateDestinationsAllowed()) return;
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isBlockedAddress(host)) {
    throw new ValidationError(BLOCKED_DESTINATION_MESSAGE);
  }
}

const publicLookup = createPublicOnlyLookup();
const publicHttpAgent = new http.Agent({ lookup: publicLookup });
const publicHttpsAgent = new https.Agent({ lookup: publicLookup });

/** axios options for fetching user-supplied URLs: public destinations only, re-checked on every redirect. */
export function publicDestinationAxiosConfig(): {
  httpAgent: http.Agent;
  httpsAgent: https.Agent;
  beforeRedirect: (options: Record<string, unknown>) => void;
} {
  return {
    httpAgent: publicHttpAgent,
    httpsAgent: publicHttpsAgent,
    beforeRedirect: (options) => {
      const href =
        typeof options.href === 'string'
          ? options.href
          : `${String(options.protocol ?? 'http:')}//${String(options.hostname ?? options.host ?? '')}`;
      assertPublicHttpUrl(href);
    },
  };
}
