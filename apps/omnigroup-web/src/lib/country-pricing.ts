/**
 * Per-country price index for expert packages, keyed by the buyer's company country (ISO 3166-1 alpha-2).
 * List prices are DE/UK/US level; SaaS plans and the Care plan (GLOBAL_PRICE_BASE_IDS) keep one global price.
 * Mirror of atina billing/lib/country-pricing.ts — keep both in sync.
 */

export type CountryPriceGroup = {
  id: 'standard' | 'south-east-eu' | 'western-balkans';
  label: string;
  index: number;
  countries: readonly string[];
};

/** Countries not listed in a group (DE, AT, CH, UK, IE, Benelux, FR, Nordics, US, CA, AU, NZ, rest of world) pay list price. */
export const DEFAULT_COUNTRY_PRICE_INDEX = 1;

export const COUNTRY_PRICE_GROUPS: readonly CountryPriceGroup[] = [
  {
    id: 'south-east-eu',
    label: 'Southern & Eastern EU',
    index: 0.7,
    countries: ['ES', 'PT', 'IT', 'GR', 'CY', 'MT', 'SI', 'HR', 'CZ', 'SK', 'PL', 'HU', 'RO', 'BG', 'EE', 'LV', 'LT'],
  },
  {
    id: 'western-balkans',
    label: 'Serbia & Western Balkans',
    index: 0.45,
    countries: ['RS', 'BA', 'ME', 'MK', 'AL', 'XK'],
  },
];

export const COUNTRY_PRICE_INDEX: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(COUNTRY_PRICE_GROUPS.flatMap((g) => g.countries.map((c) => [c, g.index]))),
);

function normalizeCountry(country?: string | null): string {
  return typeof country === 'string' ? country.trim().toUpperCase() : '';
}

export function getCountryPriceIndex(country?: string | null): number {
  return COUNTRY_PRICE_INDEX[normalizeCountry(country)] ?? DEFAULT_COUNTRY_PRICE_INDEX;
}

export function getCountryPriceGroup(country?: string | null): CountryPriceGroup | null {
  const code = normalizeCountry(country);
  return COUNTRY_PRICE_GROUPS.find((g) => g.countries.includes(code)) ?? null;
}

/** EUR list price for a buyer in `country`; whole euros, never below €9. */
export function applyCountryPriceIndex(amountEur: number, country?: string | null): number {
  const index = getCountryPriceIndex(country);
  if (amountEur <= 0 || index === DEFAULT_COUNTRY_PRICE_INDEX) return amountEur;
  return Math.max(9, Math.round(amountEur * index));
}
