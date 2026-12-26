import { resolveBaseDeliverableId } from '../industry-package-id';
import { normalizeCompetitorUrls, normalizeSeoSiteUrl, SeoUrlError } from './seo-url-guard';
import type { SeoAuditIntake } from './seo-audit-measurement';

export function orderIncludesSeoAudit(deliverableId: string, comboPartBaseIds?: readonly string[] | null): boolean {
  if (resolveBaseDeliverableId(deliverableId) === 'seo-audit') return true;
  return (comboPartBaseIds ?? []).some((id) => resolveBaseDeliverableId(id) === 'seo-audit');
}

/**
 * Checkout-time intake for orders that include the SEO audit. Returns null for other packages
 * (any URLs sent with them are ignored), and throws `SeoUrlError` when the audit has no usable site URL.
 */
export function resolveSeoAuditCheckoutIntake(input: {
  deliverableId: string;
  comboPartBaseIds?: readonly string[] | null;
  seoSiteUrl?: string | null;
  seoCompetitorUrls?: readonly string[] | null;
}): SeoAuditIntake | null {
  if (!orderIncludesSeoAudit(input.deliverableId, input.comboPartBaseIds)) return null;
  if (!input.seoSiteUrl?.trim()) {
    throw new SeoUrlError('The SEO audit needs your website address (for example https://yourcompany.com).');
  }
  const siteUrl = normalizeSeoSiteUrl(input.seoSiteUrl);
  let competitorUrls: string[];
  try {
    competitorUrls = normalizeCompetitorUrls([...(input.seoCompetitorUrls ?? [])], siteUrl);
  } catch (err) {
    throw new SeoUrlError(`Competitor URL: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { siteUrl, competitorUrls };
}
