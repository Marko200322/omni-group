import { BUYER_REGIONS, ISO_COUNTRY_CODES } from './b2b-buyer';

/** Full EU/UN sanctions: Cuba, Iran, North Korea, Syria. */
export const DEFAULT_BLOCKED_BUYER_COUNTRIES: readonly string[] = ['CU', 'IR', 'KP', 'SY'];

/** Crimea, Sevastopol and the occupied Donetsk, Luhansk, Zaporizhzhia and Kherson oblasts of Ukraine. */
export const DEFAULT_BLOCKED_BUYER_REGIONS: readonly string[] = ['UA-09', 'UA-14', 'UA-23', 'UA-40', 'UA-43', 'UA-65'];

export type BuyerSanctionsPolicy = {
  blockedCountries: ReadonlySet<string>;
  blockedRegions: ReadonlySet<string>;
};

export type BuyerBlock = {
  scope: 'country' | 'region';
  country: string;
  region: string | null;
};

const COUNTRY_SET = new Set(ISO_COUNTRY_CODES);
const REGION_SET = new Set(Object.values(BUYER_REGIONS).flatMap((list) => list.map(([code]) => code)));

/**
 * Comma/space separated codes. Unset or blank keeps the defaults; `none` blocks nothing.
 * Codes that are not known ISO codes are ignored (and reported by `invalidSanctionsCodes`).
 */
function parseCodeList(raw: string | undefined, fallback: readonly string[], known: Set<string>): string[] {
  const text = (raw ?? '').trim();
  if (!text) return [...fallback];
  if (text.toLowerCase() === 'none') return [];
  return [...new Set(text.split(/[\s,;]+/).map((c) => c.trim().toUpperCase()).filter((c) => known.has(c)))];
}

/** `BLOCKED_BUYER_COUNTRIES` (ISO 3166-1) and `BLOCKED_BUYER_REGIONS` (ISO 3166-2, Ukraine) from env. */
export function buyerSanctionsPolicy(env: NodeJS.ProcessEnv = process.env): BuyerSanctionsPolicy {
  return {
    blockedCountries: new Set(parseCodeList(env.BLOCKED_BUYER_COUNTRIES, DEFAULT_BLOCKED_BUYER_COUNTRIES, COUNTRY_SET)),
    blockedRegions: new Set(parseCodeList(env.BLOCKED_BUYER_REGIONS, DEFAULT_BLOCKED_BUYER_REGIONS, REGION_SET)),
  };
}

/** Codes in the env lists that will be ignored, for a startup warning. */
export function invalidSanctionsCodes(env: NodeJS.ProcessEnv = process.env): string[] {
  const unknown = (raw: string | undefined, known: Set<string>) =>
    (raw ?? '')
      .split(/[\s,;]+/)
      .map((c) => c.trim().toUpperCase())
      .filter((c) => c && c !== 'NONE' && !known.has(c));
  return [...unknown(env.BLOCKED_BUYER_COUNTRIES, COUNTRY_SET), ...unknown(env.BLOCKED_BUYER_REGIONS, REGION_SET)];
}

/** Why this buyer location is refused, or null when it may register and buy. */
export function buyerBlock(
  country: string | null | undefined,
  region: string | null | undefined,
  policy: BuyerSanctionsPolicy = buyerSanctionsPolicy(),
): BuyerBlock | null {
  const c = (country ?? '').trim().toUpperCase();
  if (!c) return null;
  const r = region ? region.trim().toUpperCase() || null : null;
  if (policy.blockedCountries.has(c)) return { scope: 'country', country: c, region: r };
  if (r && r.startsWith(`${c}-`) && policy.blockedRegions.has(r)) return { scope: 'region', country: c, region: r };
  return null;
}
