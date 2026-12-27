import { normalizeSeoSiteUrl, SeoUrlError } from '../seo-audit/seo-url-guard';
import { isLocalGrowthDeliverable, LOCAL_GROWTH_MAX_PHRASES } from './local-growth-plans';

/** What the buyer tells us at checkout; stored on the payment as `metadata.localGrowth`. */
export type LocalGrowthIntake = {
  /** Business name exactly as it appears on Google. */
  businessName: string;
  city: string;
  siteUrl: string | null;
  /** Empty = use the industry's default phrases for the city. */
  searchPhrases: string[];
};

export class LocalGrowthIntakeError extends Error {}

const CONTROL_CHARS = /\p{Cc}+/gu;

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function normalizeSearchPhrases(raw: readonly unknown[] | null | undefined): string[] {
  const out: string[] = [];
  for (const item of raw ?? []) {
    const phrase = cleanText(item, 80);
    if (phrase.length < 2) continue;
    if (out.some((p) => p.toLowerCase() === phrase.toLowerCase())) continue;
    out.push(phrase);
    if (out.length >= LOCAL_GROWTH_MAX_PHRASES) break;
  }
  return out;
}

export type LocalGrowthIntakeInput = {
  deliverableId: string;
  localBusinessName?: string | null;
  localCity?: string | null;
  localSiteUrl?: string | null;
  localSearchPhrases?: readonly string[] | null;
};

/**
 * Checkout intake for the Local Growth plans. Returns null for other packages. A renewal may omit
 * the fields: the buyer's previous Local Growth intake is reused, so each paid month measures the
 * same business. Throws `LocalGrowthIntakeError` when neither is available or the site URL is unusable.
 */
export function resolveLocalGrowthCheckoutIntake(
  input: LocalGrowthIntakeInput,
  previous?: LocalGrowthIntake | null,
): LocalGrowthIntake | null {
  if (!isLocalGrowthDeliverable(input.deliverableId)) return null;
  const businessName = cleanText(input.localBusinessName, 120);
  const city = cleanText(input.localCity, 80);
  if (!businessName && !city && previous) return previous;
  if (businessName.length < 2) {
    throw new LocalGrowthIntakeError('Local Growth needs your business name as it appears on Google.');
  }
  if (city.length < 2) {
    throw new LocalGrowthIntakeError('Local Growth needs the city or area where your customers are.');
  }
  let siteUrl: string | null = null;
  if (input.localSiteUrl?.trim()) {
    try {
      siteUrl = normalizeSeoSiteUrl(input.localSiteUrl);
    } catch (err) {
      if (err instanceof SeoUrlError) throw new LocalGrowthIntakeError(`Website: ${err.message}`);
      throw err;
    }
  }
  return { businessName, city, siteUrl, searchPhrases: normalizeSearchPhrases(input.localSearchPhrases) };
}

export function readLocalGrowthIntake(metadata: unknown): LocalGrowthIntake | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = (metadata as Record<string, unknown>).localGrowth;
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const businessName = cleanText(r.businessName, 120);
  const city = cleanText(r.city, 80);
  if (businessName.length < 2 || city.length < 2) return null;
  const siteUrl = typeof r.siteUrl === 'string' && r.siteUrl.trim() ? r.siteUrl.trim() : null;
  const searchPhrases = Array.isArray(r.searchPhrases) ? normalizeSearchPhrases(r.searchPhrases) : [];
  return { businessName, city, siteUrl, searchPhrases };
}

function parseMetadata(meta: unknown): unknown {
  return typeof meta === 'string' ? JSON.parse(meta) : meta;
}

export async function loadLocalGrowthIntake(paymentId: string): Promise<LocalGrowthIntake | null> {
  const { query } = await import('../../../../database/connection');
  const { rows } = await query<{ metadata: unknown }>('SELECT metadata FROM payments WHERE id = $1', [paymentId]);
  return readLocalGrowthIntake(parseMetadata(rows[0]?.metadata));
}

/** The buyer's most recent Local Growth intake on any earlier payment (renewals reuse it). */
export async function loadPreviousLocalGrowthIntake(userId: string): Promise<LocalGrowthIntake | null> {
  const { query } = await import('../../../../database/connection');
  const { rows } = await query<{ metadata: unknown }>(
    `SELECT metadata FROM payments
      WHERE user_id = $1
        AND metadata ? 'localGrowth'
        AND status <> 'failed'
      ORDER BY created_at DESC
      LIMIT 1`,
    [userId],
  );
  return readLocalGrowthIntake(parseMetadata(rows[0]?.metadata));
}
