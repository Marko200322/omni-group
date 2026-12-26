export const COOKIE_CONSENT_KEY = 'ogt_cookie_consent';
export const COOKIE_CONSENT_EVENT = 'ogt-cookie-consent';
/** Fired by any "Cookie settings" control to reopen the banner. */
export const COOKIE_SETTINGS_OPEN_EVENT = 'ogt-cookie-settings-open';
/** Fired by the banner whenever it appears or disappears. */
export const COOKIE_BANNER_EVENT = 'ogt-cookie-banner';

export type CookieConsentLevel = 'essential' | 'analytics';

/** Cookies set by the optional GTM / Google Ads / Meta scripts. Essential cookies never match. */
const OPTIONAL_COOKIE_PATTERN = /^(_ga|_ga_.+|_gid|_gat(_.+)?|_gcl_.+|_fbp|_fbc)$/;

export function readCookieConsent(): CookieConsentLevel | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.localStorage.getItem(COOKIE_CONSENT_KEY);
    if (value === 'analytics' || value === 'essential') return value;
  } catch {
    return null;
  }
  return null;
}

export function hasAnalyticsConsent(): boolean {
  return readCookieConsent() === 'analytics';
}

/** Stores the choice. Returns true when it withdraws an earlier analytics consent. */
export function writeCookieConsent(level: CookieConsentLevel): boolean {
  if (typeof window === 'undefined') return false;
  const withdrawn = readCookieConsent() === 'analytics' && level === 'essential';
  try {
    window.localStorage.setItem(COOKIE_CONSENT_KEY, level);
  } catch {
    /* ignore quota / private mode */
  }
  if (withdrawn) clearOptionalCookies();
  window.dispatchEvent(new Event(COOKIE_CONSENT_EVENT));
  return withdrawn;
}

export function openCookieSettings(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(COOKIE_SETTINGS_OPEN_EVENT));
}

export function isCookieBannerOpen(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.cookieBanner === 'open';
}

export function isOptionalCookieName(name: string): boolean {
  return OPTIONAL_COOKIE_PATTERN.test(name);
}

/** Domains a tracker may have scoped its cookies to: host-only, then every parent domain. */
export function cookieDomainCandidates(hostname: string): string[] {
  const parts = hostname.split('.').filter(Boolean);
  const candidates = [''];
  if (parts.length < 2 || /^\d+$/.test(parts[parts.length - 1] ?? '')) return candidates;
  for (let i = 0; i <= parts.length - 2; i += 1) {
    candidates.push(`.${parts.slice(i).join('.')}`);
  }
  return candidates;
}

/** Expires every optional tracking cookie visible to this page. Returns the cleared names. */
export function clearOptionalCookies(): string[] {
  if (typeof document === 'undefined') return [];
  const names = document.cookie
    .split(';')
    .map((pair) => pair.split('=')[0]?.trim() ?? '')
    .filter((name) => name && isOptionalCookieName(name));
  const domains = cookieDomainCandidates(window.location.hostname);
  for (const name of names) {
    for (const domain of domains) {
      document.cookie = `${name}=; Max-Age=0; Path=/${domain ? `; Domain=${domain}` : ''}`;
    }
  }
  return names;
}
