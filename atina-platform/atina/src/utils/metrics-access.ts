import crypto from 'crypto';
import net from 'net';
import type { Request } from 'express';

/** Loopback, RFC 1918, CGNAT (k8s/Tailscale), link-local and IPv6 ULA. IPv4-mapped IPv6 is matched by BlockList. */
const INTERNAL = new net.BlockList();
for (const [base, bits] of [
  ['127.0.0.0', 8],
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['100.64.0.0', 10],
  ['169.254.0.0', 16],
] as const) {
  INTERNAL.addSubnet(base, bits, 'ipv4');
}
INTERNAL.addAddress('::1', 'ipv6');
INTERNAL.addSubnet('fc00::', 7, 'ipv6');
INTERNAL.addSubnet('fe80::', 10, 'ipv6');

function isInternalAddress(ip: string): boolean {
  const bare = ip.split('%')[0];
  const family = net.isIP(bare);
  if (family === 4) return INTERNAL.check(bare, 'ipv4');
  if (family === 6) return INTERNAL.check(bare, 'ipv6');
  return false;
}

const FORWARDING_HEADERS = ['x-forwarded-for', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'true-client-ip'];

function presentedToken(req: Request): string {
  const auth = req.get('authorization') || '';
  const bearer = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (bearer) return bearer[1].trim();
  return (req.get('x-metrics-token') || '').trim();
}

function tokenMatches(presented: string, expected: string): boolean {
  if (!presented || !expected) return false;
  const a = crypto.createHash('sha256').update(presented).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Direct connection from loopback or a private network, not relayed by a proxy.
 * Uses the raw socket address (not req.ip), so TRUST_PROXY settings and spoofed
 * X-Forwarded-For cannot turn a public request into an internal one; requests that
 * came through Caddy carry forwarding headers and are treated as external.
 */
export function isDirectInternalRequest(req: Request): boolean {
  const remote = req.socket?.remoteAddress || '';
  if (!isInternalAddress(remote)) return false;
  return FORWARDING_HEADERS.every((h) => req.headers[h] === undefined);
}

/** /metrics is readable with METRICS_TOKEN (Bearer or X-Metrics-Token) or from the internal network. */
export function metricsAccessAllowed(req: Request, token: string): boolean {
  if (tokenMatches(presentedToken(req), token)) return true;
  return isDirectInternalRequest(req);
}
