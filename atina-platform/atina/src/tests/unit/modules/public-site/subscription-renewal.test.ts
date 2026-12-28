const repo = {
  listOwnerSubscriptionSites: jest.fn(),
  getProjectSubscriptionState: jest.fn(),
  writeProjectSubscriptionState: jest.fn(),
  setClientSiteStatusById: jest.fn(),
};

jest.mock('../../../../modules/public-site/repository/public-site.repository', () => ({
  PublicSiteRepository: jest.fn().mockImplementation(() => repo),
}));
jest.mock('../../../../modules/crm/service/crm.service', () => ({
  CrmService: jest.fn().mockImplementation(() => ({})),
}));

import { PublicSiteService } from '../../../../modules/public-site/service/public-site.service';
import { applySubscriptionPayment } from '../../../../modules/public-site/lib/subscription-periods';

const BUILT = new Date('2027-02-05T10:00:00Z');

const site = (over: Record<string, unknown> = {}) => ({
  id: 'site-1',
  owner_user_id: 'user-1',
  project_id: 'proj-1',
  slug: 'kestrel-vale-abc',
  custom_domain: 'kestrelvale.com',
  custom_domain_verified_at: new Date('2027-02-06T10:00:00Z'),
  title: 'Kestrel Vale Ltd',
  tagline: null,
  site_type: 'business',
  branding: {},
  pages: ['home', 'services', 'about', 'pricing', 'faq', 'contact'].map((slug) => ({ slug })),
  status: 'published',
  published_at: BUILT,
  created_at: BUILT,
  updated_at: BUILT,
  deliverable_id: 'website-subscription',
  order_payment_id: 'pay-1',
  subscription: null,
  ...over,
});

describe('PublicSiteService.renewSubscriptionSite', () => {
  const service = new PublicSiteService();
  const firstMonth = applySubscriptionPayment(null, { paymentId: 'pay-1', paidAt: BUILT }).state;

  beforeEach(() => {
    jest.clearAllMocks();
    repo.writeProjectSubscriptionState.mockResolvedValue(true);
  });

  it('keeps slug and domain, records the month with its edit allowance and leaves a live site as is', async () => {
    repo.listOwnerSubscriptionSites.mockResolvedValue([site({ subscription: firstMonth })]);
    repo.getProjectSubscriptionState.mockResolvedValue(firstMonth);
    const r = await service.renewSubscriptionSite({
      userId: 'user-1',
      paymentId: 'pay-2',
      deliverableId: 'website-subscription',
      paidAt: new Date('2027-03-03T08:00:00Z'),
    });
    expect(r?.site).toMatchObject({
      slug: 'kestrel-vale-abc',
      customDomain: 'kestrelvale.com',
      customDomainVerified: true,
      projectId: 'proj-1',
      publicUrl: '/sites/kestrel-vale-abc',
    });
    expect(r?.site.pageSlugs).toHaveLength(6);
    expect(r?.period).toMatchObject({ periodNumber: 2, start: '2027-03-05T10:00:00.000Z', editMinutes: 60 });
    expect(r?.republished).toBe(false);
    expect(repo.setClientSiteStatusById).not.toHaveBeenCalled();
    const [projectId, previous, next] = repo.writeProjectSubscriptionState.mock.calls[0];
    expect(projectId).toBe('proj-1');
    expect(previous).toBe(firstMonth);
    expect(next.paidThrough).toBe('2027-04-05T10:00:00.000Z');
  });

  it('puts a site taken offline at a lapse back online', async () => {
    repo.listOwnerSubscriptionSites.mockResolvedValue([site({ status: 'draft', published_at: null })]);
    repo.getProjectSubscriptionState.mockResolvedValue(null);
    repo.setClientSiteStatusById.mockResolvedValue(site({ status: 'published' }));
    const r = await service.renewSubscriptionSite({ userId: 'user-1', paymentId: 'pay-2', deliverableId: 'website-subscription' });
    expect(repo.setClientSiteStatusById).toHaveBeenCalledWith('site-1', true);
    expect(r?.republished).toBe(true);
    expect(r?.site.status).toBe('published');
  });

  it('does not record a payment twice when the delivery is retried', async () => {
    const both = applySubscriptionPayment(firstMonth, { paymentId: 'pay-2', paidAt: new Date('2027-03-03T08:00:00Z') }).state;
    repo.listOwnerSubscriptionSites.mockResolvedValue([site({ subscription: both })]);
    repo.getProjectSubscriptionState.mockResolvedValue(both);
    const r = await service.renewSubscriptionSite({ userId: 'user-1', paymentId: 'pay-2', deliverableId: 'website-subscription' });
    expect(r?.alreadyRecorded).toBe(true);
    expect(r?.period.periodNumber).toBe(2);
    expect(repo.writeProjectSubscriptionState).not.toHaveBeenCalled();
  });

  it('re-reads and retries when another payment changed the periods at the same time', async () => {
    const other = applySubscriptionPayment(firstMonth, { paymentId: 'pay-x', paidAt: new Date('2027-03-01T08:00:00Z') }).state;
    repo.listOwnerSubscriptionSites.mockResolvedValue([site({ subscription: firstMonth })]);
    repo.getProjectSubscriptionState.mockResolvedValueOnce(firstMonth).mockResolvedValueOnce(other);
    repo.writeProjectSubscriptionState.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const r = await service.renewSubscriptionSite({
      userId: 'user-1',
      paymentId: 'pay-2',
      deliverableId: 'website-subscription',
      paidAt: new Date('2027-03-03T08:00:00Z'),
    });
    expect(repo.writeProjectSubscriptionState).toHaveBeenCalledTimes(2);
    expect(r?.period.periodNumber).toBe(3);
  });

  it('returns null so a new site is built when the buyer has none, or this payment built it', async () => {
    repo.listOwnerSubscriptionSites.mockResolvedValue([site({ deliverable_id: 'website-business' })]);
    expect(await service.renewSubscriptionSite({ userId: 'user-1', paymentId: 'pay-2', deliverableId: 'website-subscription' })).toBeNull();
    repo.listOwnerSubscriptionSites.mockResolvedValue([site({ order_payment_id: 'pay-2' })]);
    expect(await service.renewSubscriptionSite({ userId: 'user-1', paymentId: 'pay-2', deliverableId: 'website-subscription' })).toBeNull();
    expect(repo.writeProjectSubscriptionState).not.toHaveBeenCalled();
  });
});
