import { resolveCheckoutIndustry } from '../../modules/billing/lib/checkout-industry';

describe('resolveCheckoutIndustry', () => {
  it('uses the industry locked into an industry SKU, ignoring the body', () => {
    expect(resolveCheckoutIndustry({ deliverableIds: ['landing__healthcare'], requested: 'retail' })).toEqual({
      ok: true,
      industryCategory: 'healthcare',
      locked: true,
    });
  });

  it('accepts a chosen category or vertical for a base package', () => {
    expect(resolveCheckoutIndustry({ deliverableIds: ['setup-quick'], requested: ' Retail ' })).toEqual({
      ok: true,
      industryCategory: 'retail',
      locked: false,
    });
    expect(resolveCheckoutIndustry({ deliverableIds: ['landing'], requested: 'healthcare-dental' })).toMatchObject({
      ok: true,
      industryCategory: 'healthcare-dental',
    });
  });

  it('refuses a base package with no industry instead of defaulting to professional services', () => {
    expect(resolveCheckoutIndustry({ deliverableIds: ['setup-quick', 'setup-quick'], requested: '' })).toMatchObject({
      ok: false,
      code: 'industry_required',
    });
    expect(resolveCheckoutIndustry({ deliverableIds: ['audit'] })).toMatchObject({ ok: false, code: 'industry_required' });
  });

  it('refuses an unknown industry', () => {
    expect(resolveCheckoutIndustry({ deliverableIds: ['audit'], requested: 'moon-mining' })).toMatchObject({
      ok: false,
      code: 'industry_unknown',
    });
  });
});
