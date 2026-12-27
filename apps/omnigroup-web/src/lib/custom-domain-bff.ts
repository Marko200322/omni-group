import { clientSafeBffError } from './atina-bff-route-handlers';

export const CLIENT_SITE_SLUG_RE = /^[a-z0-9-]{1,128}$/i;

/** Upstream 400/409 become stable codes the domain form can explain; details stay server-side. */
export function customDomainBffError(status: number, message?: string) {
  if (status === 409) return clientSafeBffError('domain_taken', message, 409);
  if (status === 400 || status === 422) return clientSafeBffError('domain_invalid', message, 400);
  if (status === 404) return clientSafeBffError('site_not_found', message, 404);
  return clientSafeBffError('custom_domain_failed', message, status || 502);
}
