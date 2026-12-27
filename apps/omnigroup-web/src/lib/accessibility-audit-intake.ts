/**
 * Accessibility audit checkout intake: the buyer's website (required). Atina re-validates and
 * only fetches public hosts; this is the form/BFF shape check.
 */
import { normalizeSiteUrlInput } from '@/lib/seo-audit-intake';

export type AccessibilityAuditCheckoutInput = {
  accessibilitySiteUrl?: string;
};

/** `accessibility-audit`, its industry SKUs (`accessibility-audit__retail`), or a custom combo that includes it. */
export function needsAccessibilityAuditIntake(deliverableId: string, comboParts?: readonly string[] | null): boolean {
  const base = (id: string) => id.split('__')[0];
  if (base(deliverableId) === 'accessibility-audit') return true;
  return (comboParts ?? []).some((p) => base(p) === 'accessibility-audit');
}

/** Form check before checkout. Returns the payload, or an error sentence for the buyer. */
export function buildAccessibilityAuditPayload(
  siteText: string,
): { ok: true; payload: Required<AccessibilityAuditCheckoutInput> } | { ok: false; error: string } {
  const site = normalizeSiteUrlInput(siteText);
  if (!site) {
    return { ok: false, error: 'Enter your website address for the accessibility audit, for example https://yourcompany.com.' };
  }
  return { ok: true, payload: { accessibilitySiteUrl: site } };
}

/** BFF: pass the field through only when it has the right shape; Atina decides if it is required. */
export function parseAccessibilityAuditBffInput(body: Record<string, unknown>): AccessibilityAuditCheckoutInput {
  const raw = body.accessibilitySiteUrl;
  if (raw === undefined || raw === null || raw === '') return {};
  if (typeof raw !== 'string' || raw.trim().length < 4 || raw.trim().length > 300) {
    throw new Error('accessibility_site_url_invalid');
  }
  return { accessibilitySiteUrl: raw.trim() };
}
