import { getSiteUrl } from './site-metadata';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Normalised request host (no port), or null when absent. */
export function normalizeRequestHost(raw: string | null | undefined): string | null {
  const host = String(raw ?? '')
    .split(',')[0]!
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/\.+$/, '');
  return host || null;
}

/**
 * True when the page is served on a client's own domain (Caddy routes those hosts to /client-domain),
 * i.e. any host other than the platform site, its subdomains, or a local dev host.
 */
export function isClientDomainHost(hostname: string): boolean {
  const host = normalizeRequestHost(hostname);
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
    return false;
  }
  const site = hostOf(getSiteUrl()).replace(/^www\./, '');
  if (!site) return false;
  return host !== site && !host.endsWith(`.${site}`);
}
