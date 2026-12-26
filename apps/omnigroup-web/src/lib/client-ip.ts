const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:]+(:\d{1,3}(\.\d{1,3}){3})?$/i;

export function isPlausibleIp(value: string): boolean {
  if (IPV4.test(value)) return true;
  return value.includes(':') && value.length <= 45 && IPV6.test(value);
}

/**
 * Visitor IP as seen by the reverse proxy in front of this app: the right-most `X-Forwarded-For`
 * entry is the one the nearest proxy (Caddy) appended, so earlier, client-supplied entries are
 * never used. Returns null for missing / malformed values.
 */
export function pickClientIp(forwardedFor: string | null | undefined): string | null {
  if (!forwardedFor) return null;
  const parts = forwardedFor
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const last = parts[parts.length - 1];
  if (!last) return null;
  const bare = last.startsWith('[') && last.includes(']') ? last.slice(1, last.indexOf(']')) : last;
  return isPlausibleIp(bare) ? bare : null;
}

/**
 * Rate-limit key for BFF routes. Uses the same right-most `X-Forwarded-For` entry as
 * {@link pickClientIp}: the left-most entries are whatever the client sent, so keying on them lets
 * anyone reset their bucket by rotating a fake prefix.
 */
export function rateLimitClientIp(headers: { get(name: string): string | null }): string {
  const fromProxy = pickClientIp(headers.get('x-forwarded-for'));
  if (fromProxy) return fromProxy;
  const realIp = headers.get('x-real-ip')?.trim();
  return realIp && isPlausibleIp(realIp) ? realIp : 'unknown';
}

/** Forwarding is opt-in: only safe when the web container is reachable solely through Caddy. */
export function isClientIpForwardingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (env.BFF_FORWARD_CLIENT_IP ?? '').trim().toLowerCase() === 'true';
}

export function clientIpForwardHeadersFrom(
  forwardedFor: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): Record<string, string> {
  if (!isClientIpForwardingEnabled(env)) return {};
  const ip = pickClientIp(forwardedFor);
  return ip ? { 'X-Forwarded-For': ip } : {};
}

export const CLIENT_USER_AGENT_HEADER = 'X-Client-User-Agent';

/**
 * Visitor user agent for Atina's acceptance audit trail (B2B terms, contracts). Server-side fetches
 * otherwise reach the API with Node's own user agent.
 */
export function clientUserAgentForwardHeadersFrom(userAgent: string | null | undefined): Record<string, string> {
  const ua = (userAgent ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 512);
  return ua ? { [CLIENT_USER_AGENT_HEADER]: ua } : {};
}
