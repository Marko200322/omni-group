/**
 * SEO audit checkout intake: the buyer's site (required) and up to three competitor sites.
 * Atina re-validates and only fetches public hosts; this is the form/BFF shape check.
 */
export const SEO_MAX_COMPETITORS = 3;

export type SeoAuditCheckoutInput = {
  seoSiteUrl?: string;
  seoCompetitorUrls?: string[];
};

/** `seo-audit`, its industry SKUs (`seo-audit__retail`), or a custom combo that includes it. */
export function needsSeoAuditIntake(deliverableId: string, comboParts?: readonly string[] | null): boolean {
  const base = (id: string) => id.split('__')[0];
  if (base(deliverableId) === 'seo-audit') return true;
  return (comboParts ?? []).some((p) => base(p) === 'seo-audit');
}

/** Normalized https URL, or null when the text cannot be a public website address. */
export function normalizeSiteUrlInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 300) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (!url.hostname.includes('.') || /^(localhost|.*\.local|.*\.internal)$/i.test(url.hostname)) return null;
  url.hash = '';
  return url.toString();
}

/** Competitors as typed in the textarea: one per line or comma-separated. */
export function splitCompetitorInput(text: string): string[] {
  return text
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Form check before checkout. Returns the payload, or an error sentence for the buyer. */
export function buildSeoAuditPayload(
  siteText: string,
  competitorText: string,
): { ok: true; payload: Required<SeoAuditCheckoutInput> } | { ok: false; error: string } {
  const site = normalizeSiteUrlInput(siteText);
  if (!site) return { ok: false, error: 'Enter your website address for the SEO audit, for example https://yourcompany.com.' };
  const rawCompetitors = splitCompetitorInput(competitorText);
  if (rawCompetitors.length > SEO_MAX_COMPETITORS) {
    return { ok: false, error: `Add at most ${SEO_MAX_COMPETITORS} competitor websites.` };
  }
  const competitors: string[] = [];
  for (const entry of rawCompetitors) {
    const normalized = normalizeSiteUrlInput(entry);
    if (!normalized) return { ok: false, error: `"${entry.slice(0, 60)}" is not a website address.` };
    competitors.push(normalized);
  }
  return { ok: true, payload: { seoSiteUrl: site, seoCompetitorUrls: competitors } };
}

/** BFF: pass the fields through only when they have the right shape; Atina decides if they are required. */
export function parseSeoAuditBffInput(body: Record<string, unknown>): SeoAuditCheckoutInput {
  const out: SeoAuditCheckoutInput = {};
  if (body.seoSiteUrl !== undefined && body.seoSiteUrl !== null && body.seoSiteUrl !== '') {
    if (typeof body.seoSiteUrl !== 'string' || body.seoSiteUrl.trim().length > 300) {
      throw new Error('seo_site_url_invalid');
    }
    out.seoSiteUrl = body.seoSiteUrl.trim();
  }
  if (body.seoCompetitorUrls !== undefined && body.seoCompetitorUrls !== null) {
    const list = body.seoCompetitorUrls;
    if (
      !Array.isArray(list) ||
      list.length > SEO_MAX_COMPETITORS ||
      list.some((u) => typeof u !== 'string' || u.trim().length < 4 || u.trim().length > 300)
    ) {
      throw new Error('seo_competitor_urls_invalid');
    }
    if (list.length) out.seoCompetitorUrls = list.map((u) => (u as string).trim());
  }
  return out;
}
