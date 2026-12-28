const repo = {
  getOwnedClientSite: jest.fn(),
  setCustomDomain: jest.fn(),
  markCustomDomainVerified: jest.fn(),
  findLiveSiteByCustomDomain: jest.fn(),
  getClientSiteBySlug: jest.fn(),
  replaceClientSitePages: jest.fn(),
  setClientSiteStatusById: jest.fn(),
  listOwnerSitesWithOrder: jest.fn(),
};

jest.mock('../../../../modules/public-site/repository/public-site.repository', () => ({
  PublicSiteRepository: jest.fn().mockImplementation(() => repo),
}));
jest.mock('../../../../modules/crm/service/crm.service', () => ({
  CrmService: jest.fn().mockImplementation(() => ({})),
}));

import {
  checkCustomDomainDns,
  customDomainDnsInstructions,
  customDomainHostAliases,
  isCustomDomainEligibleDeliverable,
  isPlatformDomain,
  normalizeCustomDomain,
  type DnsResolver,
} from '../../../../modules/public-site/lib/custom-domain';
import { PublicSiteService } from '../../../../modules/public-site/service/public-site.service';

const TARGET = { hostname: 'omnigrouptech.com', ipv4: ['203.0.113.10'], ipv6: [] as string[] };

function resolver(records: { a?: Record<string, string[]>; aaaa?: Record<string, string[]>; cname?: Record<string, string[]> }): DnsResolver {
  const lookup = (map: Record<string, string[]> | undefined) => async (host: string) => {
    const hit = map?.[host];
    if (!hit) throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' });
    return hit;
  };
  return {
    resolve4: lookup({ 'omnigrouptech.com': TARGET.ipv4, ...records.a }),
    resolve6: lookup(records.aaaa),
    resolveCname: lookup(records.cname),
  } as unknown as DnsResolver;
}

describe('custom domain helpers', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.CUSTOM_DOMAIN_DNS_TARGET = 'omnigrouptech.com';
    delete process.env.CUSTOM_DOMAIN_DNS_IPV4;
  });
  afterAll(() => {
    process.env = env;
  });

  it('normalises user input to a public hostname and rejects non-domains', () => {
    expect(normalizeCustomDomain('https://Kestrel-Vale.co.uk/about?x=1')).toBe('kestrel-vale.co.uk');
    expect(normalizeCustomDomain('www.example.com.')).toBe('www.example.com');
    expect(normalizeCustomDomain('münchen-bäckerei.de')).toMatch(/^xn--mnchen-bckerei-[a-z0-9]+\.de$/);
    for (const bad of ['', 'localhost', 'intranet', '10.0.0.1', 'shop.local', 'a@b.com', 'exa mple.com', '-bad.com', 'x.c']) {
      expect({ bad, out: normalizeCustomDomain(bad) }).toEqual({ bad, out: null });
    }
  });

  it('never accepts the platform domains and pairs apex with www', () => {
    expect(isPlatformDomain('omnigrouptech.com')).toBe(true);
    expect(isPlatformDomain('client.omnigrouptech.com')).toBe(true);
    expect(isPlatformDomain('kestrelvale.com')).toBe(false);
    expect(customDomainHostAliases('kestrelvale.com')).toEqual(['kestrelvale.com', 'www.kestrelvale.com']);
    expect(customDomainHostAliases('www.kestrelvale.com')).toEqual(['www.kestrelvale.com', 'kestrelvale.com']);
  });

  it('passes the DNS check only when every record points at the platform', async () => {
    const ok = await checkCustomDomainDns('kestrelvale.com', resolver({ a: { 'kestrelvale.com': ['203.0.113.10'] } }), TARGET);
    expect(ok.ok).toBe(true);
    const viaCname = await checkCustomDomainDns(
      'shop.kestrelvale.com',
      resolver({ cname: { 'shop.kestrelvale.com': ['omnigrouptech.com.'] } }),
      TARGET,
    );
    expect(viaCname.ok).toBe(true);

    const cases: Array<[Parameters<typeof resolver>[0], string]> = [
      [{}, 'no_records'],
      [{ a: { 'kestrelvale.com': ['198.51.100.7'] } }, 'points_elsewhere'],
      [{ a: { 'kestrelvale.com': ['203.0.113.10', '198.51.100.7'] } }, 'extra_a_records'],
      [{ a: { 'kestrelvale.com': ['203.0.113.10'] }, aaaa: { 'kestrelvale.com': ['2001:db8::1'] } }, 'stale_aaaa_records'],
    ];
    for (const [records, reason] of cases) {
      const r = await checkCustomDomainDns('kestrelvale.com', resolver(records), TARGET);
      expect({ reason, ok: r.ok, got: r.reason }).toEqual({ reason, ok: false, got: reason });
    }
    const unknown = await checkCustomDomainDns('kestrelvale.com', resolver({}), { ...TARGET, ipv4: [] });
    expect(unknown.reason).toBe('target_unknown');
  });

  it('explains the records to add', () => {
    const lines = customDomainDnsInstructions('kestrelvale.com', TARGET);
    expect(lines.join('\n')).toContain('A record for host "@" → 203.0.113.10');
    expect(lines.join('\n')).toContain('CNAME for host "www" → omnigrouptech.com');
  });

  it('limits custom domains to the website subscription (base or industry SKU)', () => {
    expect(isCustomDomainEligibleDeliverable('website-subscription')).toBe(true);
    expect(isCustomDomainEligibleDeliverable('website-subscription__dental')).toBe(true);
    expect(isCustomDomainEligibleDeliverable('website-business')).toBe(false);
    expect(isCustomDomainEligibleDeliverable(null)).toBe(false);
  });
});

describe('PublicSiteService custom domains', () => {
  const service = new PublicSiteService();
  const site = (over: Record<string, unknown> = {}) => ({
    id: 'site-1',
    owner_user_id: 'user-1',
    project_id: 'proj-1',
    slug: 'kestrel-vale-abc',
    custom_domain: null,
    custom_domain_verified_at: null,
    title: 'Kestrel Vale Ltd',
    tagline: null,
    site_type: 'business',
    branding: {},
    pages: [{ slug: 'home', title: 'Home', body: 'Old', kind: 'home' }],
    status: 'published',
    published_at: new Date(),
    created_at: new Date(),
    updated_at: new Date(),
    deliverable_id: 'website-subscription',
    ...over,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CUSTOM_DOMAIN_DNS_TARGET = 'omnigrouptech.com';
    process.env.CUSTOM_DOMAIN_DNS_IPV4 = '203.0.113.10';
  });

  it('saves a normalised domain and returns the DNS instructions', async () => {
    repo.getOwnedClientSite.mockResolvedValue(site());
    repo.setCustomDomain.mockImplementation(async (_id: string, domain: string) => site({ custom_domain: domain }));
    const r = await service.setCustomDomain('user-1', 'kestrel-vale-abc', 'https://KestrelVale.com/');
    expect(repo.setCustomDomain).toHaveBeenCalledWith('site-1', 'kestrelvale.com');
    expect(r.domain).toBe('kestrelvale.com');
    expect(r.verified).toBe(false);
    expect(r.liveUrl).toBeNull();
    expect(r.instructions.join('\n')).toContain('203.0.113.10');
  });

  it('refuses sites from other packages, platform domains and taken domains', async () => {
    repo.getOwnedClientSite.mockResolvedValueOnce(site({ deliverable_id: 'website-business' }));
    await expect(service.setCustomDomain('user-1', 'kestrel-vale-abc', 'kestrelvale.com')).rejects.toThrow(
      /Website subscription/,
    );
    repo.getOwnedClientSite.mockResolvedValueOnce(site());
    await expect(service.setCustomDomain('user-1', 'kestrel-vale-abc', 'shop.omnigrouptech.com')).rejects.toThrow(
      /platform/,
    );
    repo.getOwnedClientSite.mockResolvedValueOnce(site());
    repo.setCustomDomain.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(service.setCustomDomain('user-1', 'kestrel-vale-abc', 'kestrelvale.com')).rejects.toThrow(
      /already connected/,
    );
    repo.getOwnedClientSite.mockResolvedValueOnce(null);
    await expect(service.getCustomDomain('user-2', 'kestrel-vale-abc')).rejects.toThrow(/not found/i);
  });

  it('marks the domain verified only after a passing DNS check', async () => {
    repo.getOwnedClientSite.mockResolvedValue(site({ custom_domain: 'kestrelvale.com' }));
    const failing = await service.verifyCustomDomain('user-1', 'kestrel-vale-abc', resolver({}));
    expect(failing.check.ok).toBe(false);
    expect(repo.markCustomDomainVerified).not.toHaveBeenCalled();

    const verifiedAt = new Date();
    repo.markCustomDomainVerified.mockResolvedValue(
      site({ custom_domain: 'kestrelvale.com', custom_domain_verified_at: verifiedAt }),
    );
    const passing = await service.verifyCustomDomain(
      'user-1',
      'kestrel-vale-abc',
      resolver({ a: { 'kestrelvale.com': ['203.0.113.10'] } }),
    );
    expect(repo.markCustomDomainVerified).toHaveBeenCalledWith('site-1', 'kestrelvale.com');
    expect(passing.verified).toBe(true);
    expect(passing.liveUrl).toBe('https://kestrelvale.com');
  });

  it('answers the Caddy ask and the host lookup only for verified, published sites', async () => {
    repo.findLiveSiteByCustomDomain.mockResolvedValueOnce(site({ custom_domain: 'kestrelvale.com' }));
    expect(await service.isCustomDomainAllowed('www.kestrelvale.com')).toBe(true);
    expect(repo.findLiveSiteByCustomDomain).toHaveBeenLastCalledWith(['www.kestrelvale.com', 'kestrelvale.com']);

    repo.findLiveSiteByCustomDomain.mockResolvedValueOnce(null);
    expect(await service.isCustomDomainAllowed('unknown.example.org')).toBe(false);
    expect(await service.isCustomDomainAllowed('omnigrouptech.com')).toBe(false);
    expect(await service.isCustomDomainAllowed('not a host')).toBe(false);

    repo.findLiveSiteByCustomDomain.mockResolvedValueOnce(null);
    await expect(service.getClientSiteByDomain('kestrelvale.com')).rejects.toThrow(/not found/i);
  });

  it('lets staff edit one page of a client site', async () => {
    repo.getClientSiteBySlug.mockResolvedValue(site());
    repo.replaceClientSitePages.mockImplementation(async (_id: string, pages: unknown[]) => site({ pages }));
    const r = await service.adminUpdateClientSitePage('kestrel-vale-abc', 'home', { body: 'New opening hours' });
    expect(repo.replaceClientSitePages).toHaveBeenCalledWith('site-1', [
      { slug: 'home', title: 'Home', body: 'New opening hours', kind: 'home' },
    ]);
    expect((r.pages as Array<{ body: string }>)[0]!.body).toBe('New opening hours');
    await expect(service.adminUpdateClientSitePage('kestrel-vale-abc', 'missing', { body: 'x' })).rejects.toThrow(
      /not found/i,
    );
  });

  it('lets staff take a lapsed site offline', async () => {
    repo.getClientSiteBySlug.mockResolvedValue(site());
    repo.setClientSiteStatusById.mockResolvedValue(site({ status: 'draft', published_at: null }));
    const r = await service.adminSetClientSitePublished('kestrel-vale-abc', false);
    expect(repo.setClientSiteStatusById).toHaveBeenCalledWith('site-1', false);
    expect(r.status).toBe('draft');
  });

  it('takes only the lapsed plan site offline from a billing hook', async () => {
    repo.listOwnerSitesWithOrder.mockResolvedValue([
      { ...site(), order_payment_id: 'pay-1' },
      { ...site({ id: 'site-2', slug: 'other-plan' }), order_payment_id: 'pay-2' },
      { ...site({ id: 'site-3', slug: 'one-off', deliverable_id: 'website-business__dental' }), order_payment_id: 'pay-1' },
    ]);
    repo.setClientSiteStatusById.mockResolvedValue(site({ status: 'draft', published_at: null }));
    const r = await service.setSubscriptionSitesPublished({ userId: 'user-1', publish: false, paymentId: 'pay-1' });
    expect(repo.listOwnerSitesWithOrder).toHaveBeenCalledWith('user-1');
    expect(repo.setClientSiteStatusById).toHaveBeenCalledTimes(1);
    expect(repo.setClientSiteStatusById).toHaveBeenCalledWith('site-1', false);
    expect(r.sites).toHaveLength(1);
  });
});
