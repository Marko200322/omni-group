/**
 * Express `trust proxy` value from `TRUST_PROXY`.
 *
 * Default trusts only loopback + private (RFC1918 / ULA) + link-local peers: in docker-compose prod
 * those are Caddy and the Next.js BFF on `omni_net`, so `req.ip` becomes the visitor IP they put in
 * `X-Forwarded-For`, while a client connecting straight to a published port from the internet keeps
 * its own socket address (its `X-Forwarded-For` is ignored).
 *
 * Accepted: `false`/`off`/`0` (never trust), a hop count (`1`, `2`), `true` (trust everything — only
 * when nothing but a proxy can reach the API), or a comma list of express names / IPs / CIDRs
 * (`loopback`, `linklocal`, `uniquelocal`, `172.18.0.0/16`).
 */
export const DEFAULT_TRUST_PROXY = 'loopback, linklocal, uniquelocal';

export type TrustProxySetting = boolean | number | string;

export function parseTrustProxy(raw: string | undefined): TrustProxySetting {
  const value = (raw ?? '').trim();
  if (value === '') return DEFAULT_TRUST_PROXY;

  const lower = value.toLowerCase();
  if (['false', 'off', 'no', 'none', '0'].includes(lower)) return false;
  if (['true', 'on', 'yes', 'all'].includes(lower)) return true;
  if (/^\d+$/.test(value)) return Number(value);

  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');
}
