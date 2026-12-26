import {
  ISO_COUNTRY_CODES,
  b2bBuyerError,
  countryRequiresVatId,
  isIsoCountryCode,
  normalizeCountryCode,
  vatIdError,
} from '../../modules/payments/lib/b2b-buyer';
import { B2bBuyerError } from '../../modules/payments/lib/b2b-buyer-error';

describe('b2b-buyer', () => {
  it('knows every ISO 3166-1 alpha-2 country once, plus XK', () => {
    expect(new Set(ISO_COUNTRY_CODES).size).toBe(ISO_COUNTRY_CODES.length);
    expect(ISO_COUNTRY_CODES.length).toBe(250);
    expect(ISO_COUNTRY_CODES.every((c) => /^[A-Z]{2}$/.test(c))).toBe(true);
    for (const code of ['DE', 'RS', 'US', 'XK', 'UA', 'GB']) expect(isIsoCountryCode(code)).toBe(true);
  });

  it('normalizes case and whitespace, rejects unknown codes', () => {
    expect(normalizeCountryCode(' de ')).toBe('DE');
    expect(normalizeCountryCode('UK')).toBeNull();
    expect(normalizeCountryCode('EU')).toBeNull();
    expect(normalizeCountryCode('')).toBeNull();
    expect(normalizeCountryCode(42)).toBeNull();
  });

  it.each([
    ['DE', 'DE123456789'],
    ['DE', 'de 123 456 789'],
    ['DE', '123456789'],
    ['AT', 'ATU12345678'],
    ['GR', 'EL123456789'],
    ['GR', '123456789'],
    ['FR', 'FR1A123456789'],
    ['NL', 'NL123456789B01'],
    ['IE', 'IE1234567WA'],
    ['IE', 'IE1A23456W'],
    ['ES', 'ESX1234567X'],
    ['SE', 'SE123456789001'],
    ['GB', 'GB123456789'],
    ['GB', 'GB 123 4567 89'],
    ['CH', 'CHE-123.456.789 MWST'],
    ['NO', 'NO123456789MVA'],
    ['RS', '123456789'],
    ['RS', 'RS123456789'],
  ])('accepts a well-formed VAT id for %s (%s)', (country, vatId) => {
    expect(vatIdError(country, vatId)).toBeNull();
  });

  it.each([
    ['DE', 'DE12345678'],
    ['DE', 'FR12345678901'],
    ['AT', 'AT12345678'],
    ['NL', 'NL123456789'],
    ['GB', 'GB12345'],
    ['RS', '12345678'],
  ])('rejects a malformed VAT id for %s (%s)', (country, vatId) => {
    expect(vatIdError(country, vatId)).toBe('b2b_vat_id_invalid');
  });

  it('requires a VAT id in the EU, UK, CH, NO and RS, but not elsewhere', () => {
    for (const c of ['DE', 'FR', 'GB', 'CH', 'NO', 'RS']) {
      expect(countryRequiresVatId(c)).toBe(true);
      expect(vatIdError(c, '')).toBe('b2b_vat_id_required');
    }
    for (const c of ['US', 'CA', 'AU', 'BR', 'JP', 'AE']) {
      expect(countryRequiresVatId(c)).toBe(false);
      expect(vatIdError(c, undefined)).toBeNull();
    }
  });

  it('checks a free-form tax id only for sane characters where no format is known', () => {
    expect(vatIdError('US', '12-3456789')).toBeNull();
    expect(vatIdError('AU', '51 824 753 556')).toBeNull();
    expect(vatIdError('US', '<script>')).toBe('b2b_vat_id_invalid');
    expect(vatIdError('US', 'x')).toBe('b2b_vat_id_invalid');
  });

  it('reports the first missing business detail', () => {
    const ok = { company: 'Acme', country: 'DE', vatId: 'DE123456789', termsAccepted: true };
    expect(b2bBuyerError(ok)).toBeNull();
    expect(b2bBuyerError({ ...ok, company: 'A' })).toBe('b2b_company_required');
    expect(b2bBuyerError({ ...ok, country: null })).toBe('b2b_country_required');
    expect(b2bBuyerError({ ...ok, country: 'ZZ' })).toBe('b2b_country_invalid');
    expect(b2bBuyerError({ ...ok, vatId: '' })).toBe('b2b_vat_id_required');
    expect(b2bBuyerError({ ...ok, termsAccepted: false })).toBe('b2b_terms_required');
  });

  it('B2bBuyerError carries a stable upper-case code and a 400 status', () => {
    const err = new B2bBuyerError('b2b_vat_id_invalid');
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe('B2B_VAT_ID_INVALID');
    expect(err.message).toMatch(/VAT/);
  });
});
