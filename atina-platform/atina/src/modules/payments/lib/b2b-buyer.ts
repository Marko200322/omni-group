/**
 * B2B-only buyer rules: country (ISO 3166-1 alpha-2), company name, VAT/tax id and B2B terms.
 * Kept free of imports so the web app can load this file in its tests and compare it with its
 * own copy (apps/omnigroup-web/src/lib/b2b-buyer.ts).
 */

/** Bump when the B2B terms text changes; stored with each acceptance. */
export const B2B_TERMS_VERSION = '2027-02-05';

/**
 * SHA-256 of the archived terms source for {@link B2B_TERMS_VERSION}
 * (apps/omnigroup-web/src/legal/terms/<version>.tsx, LF line endings), stored with each acceptance.
 */
export const B2B_TERMS_SHA256 = '61218eedd819445b5a6c1bb333a2550d9989f7769bd82ee814dfb0f028164376';

/** ISO 3166-1 alpha-2, plus XK (Kosovo, user-assigned but used by banks and the EU). */
export const ISO_COUNTRY_CODES: readonly string[] = [
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ',
  'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS',
  'BT', 'BV', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD', 'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM', 'CN',
  'CO', 'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ', 'EC', 'EE',
  'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK', 'FM', 'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF',
  'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY', 'HK', 'HM',
  'HN', 'HR', 'HT', 'HU', 'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR', 'IS', 'IT', 'JE', 'JM',
  'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY', 'KZ', 'LA', 'LB', 'LC',
  'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME', 'MF', 'MG', 'MH', 'MK',
  'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA',
  'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ', 'OM', 'PA', 'PE', 'PF', 'PG',
  'PH', 'PK', 'PL', 'PM', 'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS', 'RU', 'RW',
  'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS',
  'ST', 'SV', 'SX', 'SY', 'SZ', 'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK', 'TL', 'TM', 'TN', 'TO',
  'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'UM', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE', 'VG', 'VI',
  'VN', 'VU', 'WF', 'WS', 'XK', 'YE', 'YT', 'ZA', 'ZM', 'ZW',
];

const ISO_COUNTRY_SET = new Set(ISO_COUNTRY_CODES);

/**
 * Countries whose businesses must give a VAT id at checkout, with the format checked offline
 * (no VIES lookup). The prefix may be omitted by the buyer; Greece uses EL, Switzerland CHE and a
 * Serbian PIB has no prefix. Every other country: the tax id is optional.
 */
const VAT_ID_RULES: Readonly<Record<string, { prefix: string; pattern: RegExp; example: string }>> = {
  AT: { prefix: 'AT', pattern: /^ATU\d{8}$/, example: 'ATU12345678' },
  BE: { prefix: 'BE', pattern: /^BE[01]\d{9}$/, example: 'BE0123456789' },
  BG: { prefix: 'BG', pattern: /^BG\d{9,10}$/, example: 'BG123456789' },
  CY: { prefix: 'CY', pattern: /^CY\d{8}[A-Z]$/, example: 'CY12345678X' },
  CZ: { prefix: 'CZ', pattern: /^CZ\d{8,10}$/, example: 'CZ12345678' },
  DE: { prefix: 'DE', pattern: /^DE\d{9}$/, example: 'DE123456789' },
  DK: { prefix: 'DK', pattern: /^DK\d{8}$/, example: 'DK12345678' },
  EE: { prefix: 'EE', pattern: /^EE\d{9}$/, example: 'EE123456789' },
  ES: { prefix: 'ES', pattern: /^ES[A-Z0-9]\d{7}[A-Z0-9]$/, example: 'ESX1234567X' },
  FI: { prefix: 'FI', pattern: /^FI\d{8}$/, example: 'FI12345678' },
  FR: { prefix: 'FR', pattern: /^FR[A-HJ-NP-Z0-9]{2}\d{9}$/, example: 'FR12345678901' },
  GR: { prefix: 'EL', pattern: /^EL\d{9}$/, example: 'EL123456789' },
  HR: { prefix: 'HR', pattern: /^HR\d{11}$/, example: 'HR12345678901' },
  HU: { prefix: 'HU', pattern: /^HU\d{8}$/, example: 'HU12345678' },
  IE: { prefix: 'IE', pattern: /^IE(\d{7}[A-W][A-I]?|\d[A-Z+*]\d{5}[A-W])$/, example: 'IE1234567WA' },
  IT: { prefix: 'IT', pattern: /^IT\d{11}$/, example: 'IT12345678901' },
  LT: { prefix: 'LT', pattern: /^LT(\d{9}|\d{12})$/, example: 'LT123456789' },
  LU: { prefix: 'LU', pattern: /^LU\d{8}$/, example: 'LU12345678' },
  LV: { prefix: 'LV', pattern: /^LV\d{11}$/, example: 'LV12345678901' },
  MT: { prefix: 'MT', pattern: /^MT\d{8}$/, example: 'MT12345678' },
  NL: { prefix: 'NL', pattern: /^NL\d{9}B\d{2}$/, example: 'NL123456789B01' },
  PL: { prefix: 'PL', pattern: /^PL\d{10}$/, example: 'PL1234567890' },
  PT: { prefix: 'PT', pattern: /^PT\d{9}$/, example: 'PT123456789' },
  RO: { prefix: 'RO', pattern: /^RO\d{2,10}$/, example: 'RO12345678' },
  SE: { prefix: 'SE', pattern: /^SE\d{10}01$/, example: 'SE123456789001' },
  SI: { prefix: 'SI', pattern: /^SI\d{8}$/, example: 'SI12345678' },
  SK: { prefix: 'SK', pattern: /^SK\d{10}$/, example: 'SK1234567890' },
  GB: { prefix: 'GB', pattern: /^GB(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/, example: 'GB123456789' },
  CH: { prefix: 'CHE', pattern: /^CHE\d{9}(MWST|TVA|IVA)?$/, example: 'CHE123456789MWST' },
  NO: { prefix: 'NO', pattern: /^NO\d{9}(MVA)?$/, example: 'NO123456789MVA' },
  RS: { prefix: '', pattern: /^\d{9}$/, example: '123456789' },
};

/** Free-form tax id for countries without a checked format (EIN, ABN, GSTIN, CNPJ…). */
const GENERIC_TAX_ID = /^[A-Z0-9][A-Z0-9 ./-]{2,63}$/;

export type B2bBuyerErrorCode =
  | 'b2b_company_required'
  | 'b2b_country_required'
  | 'b2b_country_invalid'
  | 'b2b_region_required'
  | 'b2b_region_invalid'
  | 'b2b_vat_id_required'
  | 'b2b_vat_id_invalid'
  | 'b2b_terms_required';

export const B2B_BUYER_ERROR_MESSAGES: Readonly<Record<B2bBuyerErrorCode, string>> = {
  b2b_company_required: 'Omni sells to businesses only. Enter your company name.',
  b2b_country_required: 'Select the country where your company is registered.',
  b2b_country_invalid: 'Select a valid country (ISO 3166-1 code).',
  b2b_region_required: 'Select the region where your company is registered.',
  b2b_region_invalid: 'Select a valid region for the selected country.',
  b2b_vat_id_required: 'Businesses registered in this country must enter their VAT ID.',
  b2b_vat_id_invalid: 'This VAT / tax ID does not look valid for the selected country.',
  b2b_terms_required: 'Accept the B2B terms to continue.',
};

/**
 * Countries whose buyers must also name their region (ISO 3166-2), so that sanctioned regions can
 * be refused. Ukraine: Crimea, Sevastopol and the occupied Donetsk, Luhansk, Zaporizhzhia and
 * Kherson oblasts are under EU sanctions while the rest of the country is not.
 */
export const BUYER_REGIONS: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  UA: [
    ['UA-71', 'Cherkasy Oblast'], ['UA-74', 'Chernihiv Oblast'], ['UA-77', 'Chernivtsi Oblast'],
    ['UA-43', 'Crimea (Autonomous Republic)'], ['UA-12', 'Dnipropetrovsk Oblast'], ['UA-14', 'Donetsk Oblast'],
    ['UA-26', 'Ivano-Frankivsk Oblast'], ['UA-63', 'Kharkiv Oblast'], ['UA-65', 'Kherson Oblast'],
    ['UA-68', 'Khmelnytskyi Oblast'], ['UA-35', 'Kirovohrad Oblast'], ['UA-30', 'Kyiv (city)'],
    ['UA-32', 'Kyiv Oblast'], ['UA-09', 'Luhansk Oblast'], ['UA-46', 'Lviv Oblast'], ['UA-48', 'Mykolaiv Oblast'],
    ['UA-51', 'Odesa Oblast'], ['UA-53', 'Poltava Oblast'], ['UA-56', 'Rivne Oblast'],
    ['UA-40', 'Sevastopol (city)'], ['UA-59', 'Sumy Oblast'], ['UA-61', 'Ternopil Oblast'],
    ['UA-05', 'Vinnytsia Oblast'], ['UA-07', 'Volyn Oblast'], ['UA-21', 'Zakarpattia Oblast'],
    ['UA-23', 'Zaporizhzhia Oblast'], ['UA-18', 'Zhytomyr Oblast'],
  ],
};

export function countryRequiresRegion(country: string | null | undefined): boolean {
  return Boolean(country && BUYER_REGIONS[country.toUpperCase()]);
}

/** Upper-cased region code when it belongs to the country's list, else null. */
export function normalizeRegionCode(country: string | null | undefined, region: unknown): string | null {
  if (!country || typeof region !== 'string') return null;
  const code = region.trim().toUpperCase();
  return BUYER_REGIONS[country.toUpperCase()]?.some(([c]) => c === code) ? code : null;
}

export function regionError(
  country: string,
  region: string | null | undefined,
): Extract<B2bBuyerErrorCode, 'b2b_region_required' | 'b2b_region_invalid'> | null {
  if (!countryRequiresRegion(country)) return null;
  if (!region || !String(region).trim()) return 'b2b_region_required';
  return normalizeRegionCode(country, region) ? null : 'b2b_region_invalid';
}

export function normalizeCountryCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return ISO_COUNTRY_SET.has(code) ? code : null;
}

export function isIsoCountryCode(value: unknown): boolean {
  return normalizeCountryCode(value) !== null;
}

export function countryRequiresVatId(country: string | null | undefined): boolean {
  return Boolean(country && VAT_ID_RULES[country.toUpperCase()]);
}

export function vatIdExample(country: string | null | undefined): string | null {
  return (country && VAT_ID_RULES[country.toUpperCase()]?.example) || null;
}

function compactTaxId(value: string): string {
  return value.replace(/[\s.\-/]/g, '').toUpperCase();
}

/**
 * Format check of a VAT/tax id for the buyer's country. Returns the error code, or null when the
 * id is acceptable (including "no id" for countries where it is optional).
 */
export function vatIdError(
  country: string,
  vatId: string | null | undefined,
): Extract<B2bBuyerErrorCode, 'b2b_vat_id_required' | 'b2b_vat_id_invalid'> | null {
  const raw = (vatId ?? '').trim();
  const rule = VAT_ID_RULES[country.toUpperCase()];
  if (!rule) {
    if (!raw) return null;
    return GENERIC_TAX_ID.test(raw.toUpperCase()) ? null : 'b2b_vat_id_invalid';
  }
  if (!raw) return 'b2b_vat_id_required';
  let compact = compactTaxId(raw);
  if (country.toUpperCase() === 'RS' && compact.startsWith('RS')) compact = compact.slice(2);
  if (rule.prefix && !compact.startsWith(rule.prefix)) compact = `${rule.prefix}${compact}`;
  return rule.pattern.test(compact) ? null : 'b2b_vat_id_invalid';
}

export type B2bBuyerFields = {
  company?: string | null;
  country?: string | null;
  /** ISO 3166-2 region; required only where `countryRequiresRegion` (Ukraine). */
  region?: string | null;
  vatId?: string | null;
  termsAccepted?: boolean;
};

/** First problem with a buyer's B2B details, or null when checkout/registration may proceed. */
export function b2bBuyerError(buyer: B2bBuyerFields): B2bBuyerErrorCode | null {
  const company = (buyer.company ?? '').trim();
  if (company.length < 2) return 'b2b_company_required';
  if (!buyer.country || !String(buyer.country).trim()) return 'b2b_country_required';
  const country = normalizeCountryCode(buyer.country);
  if (!country) return 'b2b_country_invalid';
  const region = regionError(country, buyer.region);
  if (region) return region;
  const vat = vatIdError(country, buyer.vatId);
  if (vat) return vat;
  if (buyer.termsAccepted !== true) return 'b2b_terms_required';
  return null;
}
