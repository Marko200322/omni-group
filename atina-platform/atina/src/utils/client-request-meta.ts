import type { Request } from 'express';
import { headerFirst } from './http-headers';

export type ClientRequestMeta = { ip?: string; userAgent?: string };

/**
 * Visitor IP and user agent for audit trails (terms and contract acceptance). `req.ip` honours
 * `TRUST_PROXY`, so behind the web BFF it is the visitor's address; the BFF sends the visitor's
 * user agent as `X-Client-User-Agent` because its own requests carry Node's.
 */
export function clientRequestMeta(req: Pick<Request, 'ip' | 'headers' | 'socket'>): ClientRequestMeta {
  const ip = (req.ip || req.socket?.remoteAddress || '').trim().slice(0, 64) || undefined;
  const ua = headerFirst(req.headers?.['x-client-user-agent']) || headerFirst(req.headers?.['user-agent']) || '';
  const userAgent = ua.replace(/[\r\n]+/g, ' ').trim().slice(0, 512) || undefined;
  return { ip, userAgent };
}
