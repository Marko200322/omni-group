/**
 * Local Growth checkout intake: business name and city as on Google, optional website and search phrases.
 * Atina re-validates and only fetches public hosts; this is the form/BFF shape check.
 */
import { normalizeSiteUrlInput } from './seo-audit-intake';

export const LOCAL_GROWTH_MAX_PHRASES = 5;

export type LocalGrowthCheckoutInput = {
  localBusinessName?: string;
  localCity?: string;
  localSiteUrl?: string;
  localSearchPhrases?: string[];
};

/** `local-growth`, `local-growth-plus` and their industry SKUs. Monthly plans are never combo parts. */
export function needsLocalGrowthIntake(deliverableId: string): boolean {
  const base = deliverableId.split('__')[0];
  return base === 'local-growth' || base === 'local-growth-plus';
}

/** Phrases as typed in the textarea: one per line or comma-separated. */
export function splitSearchPhrases(text: string): string[] {
  return text
    .split(/[\n,]+/)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
}

/** Form check before checkout. Returns the payload, or an error sentence for the buyer. */
export function buildLocalGrowthPayload(
  businessName: string,
  city: string,
  siteText: string,
  phraseText: string,
): { ok: true; payload: LocalGrowthCheckoutInput } | { ok: false; error: string } {
  const name = businessName.trim().replace(/\s+/g, ' ');
  const place = city.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 120) {
    return { ok: false, error: 'Enter your business name as it appears on Google.' };
  }
  if (place.length < 2 || place.length > 80) {
    return { ok: false, error: 'Enter the city or area where your customers are.' };
  }
  const payload: LocalGrowthCheckoutInput = { localBusinessName: name, localCity: place };
  if (siteText.trim()) {
    const site = normalizeSiteUrlInput(siteText);
    if (!site) return { ok: false, error: 'Enter your website address, for example https://yourcompany.com, or leave it empty.' };
    payload.localSiteUrl = site;
  }
  const phrases = splitSearchPhrases(phraseText);
  if (phrases.length > LOCAL_GROWTH_MAX_PHRASES) {
    return { ok: false, error: `Add at most ${LOCAL_GROWTH_MAX_PHRASES} search phrases.` };
  }
  const tooLong = phrases.find((p) => p.length < 2 || p.length > 80);
  if (tooLong) return { ok: false, error: `"${tooLong.slice(0, 40)}" is not a usable search phrase (2–80 characters).` };
  if (phrases.length) payload.localSearchPhrases = phrases;
  return { ok: true, payload };
}

function optionalText(body: Record<string, unknown>, key: string, min: number, max: number): string | undefined {
  const value = body[key];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new Error('local_growth_intake_invalid');
  }
  return value.trim();
}

/** BFF: pass the fields through only when they have the right shape; Atina decides if they are required. */
export function parseLocalGrowthBffInput(body: Record<string, unknown>): LocalGrowthCheckoutInput {
  const out: LocalGrowthCheckoutInput = {};
  const name = optionalText(body, 'localBusinessName', 2, 120);
  const city = optionalText(body, 'localCity', 2, 80);
  const site = optionalText(body, 'localSiteUrl', 4, 300);
  if (name) out.localBusinessName = name;
  if (city) out.localCity = city;
  if (site) out.localSiteUrl = site;
  if (body.localSearchPhrases !== undefined && body.localSearchPhrases !== null) {
    const list = body.localSearchPhrases;
    if (
      !Array.isArray(list) ||
      list.length > LOCAL_GROWTH_MAX_PHRASES ||
      list.some((p) => typeof p !== 'string' || p.trim().length < 2 || p.trim().length > 80)
    ) {
      throw new Error('local_growth_intake_invalid');
    }
    if (list.length) out.localSearchPhrases = list.map((p) => (p as string).trim());
  }
  return out;
}
