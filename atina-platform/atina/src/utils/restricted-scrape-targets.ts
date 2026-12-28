import { config } from '../config';

/**
 * Hosts whose terms forbid automated scraping. Blocked unless SCRAPE_RESTRICTED_PLATFORMS_ENABLED=true,
 * which requires a legal review first (there is no robots.txt check).
 */
export const LEGAL_REVIEW_SCRAPE_HOSTS = ['linkedin.com', 'upwork.com', 'fiverr.com'] as const;

export function isLegalReviewScrapeTarget(url: string | null | undefined): boolean {
  if (!url) return false;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return false;
  }
  return LEGAL_REVIEW_SCRAPE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

export function restrictedScrapeTargetsEnabled(): boolean {
  return config.hunt?.restrictedPlatformsEnabled === true;
}

export function isScrapeTargetAllowed(url: string | null | undefined): boolean {
  return restrictedScrapeTargetsEnabled() || !isLegalReviewScrapeTarget(url);
}

export const RESTRICTED_SCRAPE_TARGET_MESSAGE =
  'Scraping LinkedIn, Upwork and Fiverr is disabled pending legal review (SCRAPE_RESTRICTED_PLATFORMS_ENABLED).';
