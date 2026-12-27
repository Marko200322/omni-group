import { resolveBaseDeliverableId } from '../industry-package-id';
import { normalizeSeoSiteUrl, SeoUrlError } from '../seo-audit/seo-url-guard';
import type { AccessibilityAuditIntake } from './a11y-audit-measurement';

export function orderIncludesAccessibilityAudit(deliverableId: string, comboPartBaseIds?: readonly string[] | null): boolean {
  if (resolveBaseDeliverableId(deliverableId) === 'accessibility-audit') return true;
  return (comboPartBaseIds ?? []).some((id) => resolveBaseDeliverableId(id) === 'accessibility-audit');
}

/**
 * Checkout-time intake for orders that include the accessibility audit. Returns null for other packages,
 * and throws `SeoUrlError` when the audit has no usable site URL. A combo with the SEO audit may send
 * only the SEO site URL; the same site is then tested.
 */
export function resolveAccessibilityCheckoutIntake(input: {
  deliverableId: string;
  comboPartBaseIds?: readonly string[] | null;
  accessibilitySiteUrl?: string | null;
  seoSiteUrl?: string | null;
}): AccessibilityAuditIntake | null {
  if (!orderIncludesAccessibilityAudit(input.deliverableId, input.comboPartBaseIds)) return null;
  const raw = input.accessibilitySiteUrl?.trim() || input.seoSiteUrl?.trim();
  if (!raw) {
    throw new SeoUrlError('The accessibility audit needs your website address (for example https://yourcompany.com).');
  }
  return { siteUrl: normalizeSeoSiteUrl(raw) };
}
