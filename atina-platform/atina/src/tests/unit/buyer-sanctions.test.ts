import * as db from '../../database/connection';
import {
  BUYER_REGIONS,
  b2bBuyerError,
  countryRequiresRegion,
  normalizeRegionCode,
  regionError,
} from '../../modules/payments/lib/b2b-buyer';
import {
  DEFAULT_BLOCKED_BUYER_COUNTRIES,
  DEFAULT_BLOCKED_BUYER_REGIONS,
  buyerBlock,
  buyerSanctionsPolicy,
  invalidSanctionsCodes,
} from '../../modules/payments/lib/buyer-sanctions';
import {
  BUYER_BLOCKED_MESSAGE,
  BuyerBlockedError,
  assertBuyerNotSanctioned,
} from '../../modules/payments/service/buyer-sanctions.guard';

jest.mock('../../database/connection');
jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import logger from '../../utils/logger';

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;

describe('buyer sanctions policy', () => {
  it('blocks IR, KP, SY, CU and the occupied Ukrainian regions by default', () => {
    const policy = buyerSanctionsPolicy({});
    expect([...policy.blockedCountries].sort()).toEqual(['CU', 'IR', 'KP', 'SY']);
    expect([...policy.blockedRegions].sort()).toEqual(['UA-09', 'UA-14', 'UA-23', 'UA-40', 'UA-43', 'UA-65']);
    expect([...DEFAULT_BLOCKED_BUYER_COUNTRIES].sort()).toEqual(['CU', 'IR', 'KP', 'SY']);
    const uaCodes = BUYER_REGIONS.UA.map(([code]) => code);
    for (const region of DEFAULT_BLOCKED_BUYER_REGIONS) expect(uaCodes).toContain(region);
  });

  it('keeps the defaults when the env vars are blank', () => {
    const policy = buyerSanctionsPolicy({ BLOCKED_BUYER_COUNTRIES: '  ', BLOCKED_BUYER_REGIONS: '' });
    expect(policy.blockedCountries.has('IR')).toBe(true);
    expect(policy.blockedRegions.has('UA-43')).toBe(true);
  });

  it('reads comma/space separated codes from env, case-insensitively', () => {
    const policy = buyerSanctionsPolicy({
      BLOCKED_BUYER_COUNTRIES: 'ir, kp;SY  cu,BY',
      BLOCKED_BUYER_REGIONS: 'ua-43 UA-40',
    });
    expect([...policy.blockedCountries].sort()).toEqual(['BY', 'CU', 'IR', 'KP', 'SY']);
    expect([...policy.blockedRegions].sort()).toEqual(['UA-40', 'UA-43']);
  });

  it('`none` disables a list', () => {
    const policy = buyerSanctionsPolicy({ BLOCKED_BUYER_COUNTRIES: 'none', BLOCKED_BUYER_REGIONS: 'NONE' });
    expect(policy.blockedCountries.size).toBe(0);
    expect(policy.blockedRegions.size).toBe(0);
  });

  it('ignores unknown codes and reports them', () => {
    const env = { BLOCKED_BUYER_COUNTRIES: 'IR,XX,IRN', BLOCKED_BUYER_REGIONS: 'UA-43,UA-99,RU-CR' };
    const policy = buyerSanctionsPolicy(env);
    expect([...policy.blockedCountries]).toEqual(['IR']);
    expect([...policy.blockedRegions]).toEqual(['UA-43']);
    expect(invalidSanctionsCodes(env)).toEqual(['XX', 'IRN', 'UA-99', 'RU-CR']);
    expect(invalidSanctionsCodes({})).toEqual([]);
  });

  it('buyerBlock refuses blocked countries and regions only', () => {
    const policy = buyerSanctionsPolicy({});
    expect(buyerBlock('ir', null, policy)).toEqual({ scope: 'country', country: 'IR', region: null });
    expect(buyerBlock('KP', undefined, policy)).toMatchObject({ scope: 'country', country: 'KP' });
    expect(buyerBlock('UA', 'UA-43', policy)).toEqual({ scope: 'region', country: 'UA', region: 'UA-43' });
    expect(buyerBlock('UA', 'ua-65', policy)).toEqual({ scope: 'region', country: 'UA', region: 'UA-65' });
    expect(buyerBlock('UA', 'UA-46', policy)).toBeNull();
    expect(buyerBlock('UA', 'UA-30', policy)).toBeNull();
    expect(buyerBlock('DE', 'UA-43', policy)).toBeNull();
    expect(buyerBlock('DE', null, policy)).toBeNull();
    expect(buyerBlock(null, null, policy)).toBeNull();
  });

  it('follows the env when no policy is passed', () => {
    const prev = process.env.BLOCKED_BUYER_COUNTRIES;
    process.env.BLOCKED_BUYER_COUNTRIES = 'DE';
    try {
      expect(buyerBlock('DE', null)).toMatchObject({ scope: 'country', country: 'DE' });
      expect(buyerBlock('IR', null)).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.BLOCKED_BUYER_COUNTRIES;
      else process.env.BLOCKED_BUYER_COUNTRIES = prev;
    }
  });
});

describe('buyer region (Ukraine)', () => {
  it('lists all 27 Ukrainian regions once', () => {
    const codes = BUYER_REGIONS.UA.map(([code]) => code);
    expect(codes).toHaveLength(27);
    expect(new Set(codes).size).toBe(27);
    for (const code of codes) expect(code).toMatch(/^UA-\d{2}$/);
  });

  it('requires and validates the region only for Ukraine', () => {
    expect(countryRequiresRegion('UA')).toBe(true);
    expect(countryRequiresRegion('ua')).toBe(true);
    expect(countryRequiresRegion('DE')).toBe(false);
    expect(regionError('UA', '')).toBe('b2b_region_required');
    expect(regionError('UA', undefined)).toBe('b2b_region_required');
    expect(regionError('UA', 'UA-99')).toBe('b2b_region_invalid');
    expect(regionError('UA', ' ua-46 ')).toBeNull();
    expect(regionError('DE', undefined)).toBeNull();
    expect(normalizeRegionCode('UA', ' ua-46 ')).toBe('UA-46');
    expect(normalizeRegionCode('DE', 'UA-46')).toBeNull();
  });

  it('b2bBuyerError checks the region after the country', () => {
    const ua = { company: 'Kyiv Soft LLC', country: 'UA', termsAccepted: true };
    expect(b2bBuyerError(ua)).toBe('b2b_region_required');
    expect(b2bBuyerError({ ...ua, region: 'UA-30' })).toBeNull();
    expect(b2bBuyerError({ ...ua, region: 'UA-30', termsAccepted: false })).toBe('b2b_terms_required');
  });
});

describe('assertBuyerNotSanctioned', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as never);
  });

  it('lets other buyers through without writing anything', async () => {
    await expect(assertBuyerNotSanctioned({ country: 'DE', source: 'checkout', userId: 'u1' })).resolves.toBeUndefined();
    await expect(
      assertBuyerNotSanctioned({ country: 'UA', region: 'UA-46', source: 'registration', email: 'a@b.c' }),
    ).resolves.toBeUndefined();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('refuses a blocked checkout with a polite 403 and audits it against the user', async () => {
    const err = await assertBuyerNotSanctioned({
      country: 'SY',
      source: 'checkout',
      userId: 'user-1',
      checkout: 'stripe_plan',
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BuyerBlockedError);
    expect(err).toMatchObject({
      statusCode: 403,
      code: 'BUYER_COUNTRY_BLOCKED',
      message: BUYER_BLOCKED_MESSAGE,
      details: { scope: 'country', country: 'SY' },
    });
    expect(BUYER_BLOCKED_MESSAGE).toMatch(/sorry/i);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockQuery.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('INSERT INTO audit_events');
    expect(sql).toContain("'buyer_country_blocked'");
    expect(params.slice(0, 3)).toEqual(['user-1', 'user', 'user-1']);
    expect(JSON.parse(params[3] as string)).toEqual({
      source: 'checkout',
      scope: 'country',
      country: 'SY',
      region: null,
      checkout: 'stripe_plan',
    });
  });

  it('includes the region for a blocked Ukrainian region', async () => {
    await expect(
      assertBuyerNotSanctioned({ country: 'UA', region: 'UA-40', source: 'registration', email: 'x@y.z' }),
    ).rejects.toMatchObject({ details: { scope: 'region', country: 'UA', region: 'UA-40' } });
    const [, params] = mockQuery.mock.calls[0] as unknown as [string, unknown[]];
    expect(params.slice(0, 3)).toEqual([null, 'registration', 'x@y.z']);
  });

  it('still refuses when the audit write fails', async () => {
    mockQuery.mockRejectedValueOnce(new Error('db down'));
    await expect(assertBuyerNotSanctioned({ country: 'KP', source: 'checkout', userId: 'u2' })).rejects.toBeInstanceOf(
      BuyerBlockedError,
    );
    expect(logger.error).toHaveBeenCalledWith(
      'Failed to write buyer_country_blocked audit event',
      expect.objectContaining({ error: 'db down', country: 'KP' }),
    );
  });
});
