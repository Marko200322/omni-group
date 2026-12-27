import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('../../../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

jest.mock('../../../../modules/autonomy-loop/service/autonomy-orchestrator.service', () => ({
  AutonomyOrchestratorService: class AutonomyOrchestratorServiceStub {},
}));

const runAutomatedClientOrder = jest.fn();
jest.mock('../../../../modules/product-factory/service/product-factory.service', () => ({
  ProductFactoryService: jest.fn().mockImplementation(() => ({ runAutomatedClientOrder })),
}));

const openKickoffSupportTicket = jest.fn(async () => 'ticket-kickoff');
const openMonthlyEditTicket = jest.fn(async () => 'ticket-month');
jest.mock('../../../../modules/billing/service/client-deliverable-bootstrap.service', () => ({
  ClientDeliverableBootstrapService: jest.fn().mockImplementation(() => ({
    openKickoffSupportTicket,
    openMonthlyEditTicket,
    grantPortalEntitlements: async () => ({ billingAccess: true, tasksAccess: true, modules: ['billing', 'tasks'] }),
  })),
}));

jest.mock('../../../../modules/billing/service/deliverable-artifact-store.service', () => {
  const nodeFs = jest.requireActual<typeof import('fs')>('fs');
  const nodePath = jest.requireActual<typeof import('path')>('path');
  const root = (jest.requireActual<typeof import('os')>('os').tmpdir as () => string)();
  return {
    DeliverableArtifactStoreService: jest.fn().mockImplementation(() => {
      const dir = (u: string, p: string) => nodePath.join(root, 'website-renewal-artifacts', u, p);
      const save = (input: {
        userId: string;
        paymentId: string;
        filename: string;
        type: string;
        downloadLabel?: string;
        content?: string;
        buffer?: Buffer;
      }) => {
        const d = dir(input.userId, input.paymentId);
        nodeFs.mkdirSync(d, { recursive: true });
        const full = nodePath.join(d, input.filename);
        nodeFs.writeFileSync(full, input.buffer ?? input.content ?? '');
        return { type: input.type, filename: input.filename, storagePath: full, downloadLabel: input.downloadLabel };
      };
      return { saveBuffer: save, saveText: save, dir };
    }),
  };
});

import { INDUSTRY_CATEGORIES } from '../../../../modules/billing/lib/category-pricing';
import {
  fulfillWebsiteSubscriptionRenewal,
  subscriptionRenewalDeps,
  websiteFulfillmentHandler,
  type WebsiteSubscriptionRenewal,
  type WebsiteSubscriptionRenewalDeps,
} from '../../../../modules/billing/lib/deliverable-handlers/website.handler';
import { runFulfillmentQualityChecklist } from '../../../../modules/billing/lib/fulfillment-quality-checklist';
import { KNOWN_CHECKLIST_IDS } from '../../../../modules/billing/lib/omnitrix-spec';
import { buildOrderIdentity } from '../../../../modules/billing/lib/order-identity';
import type { FulfillmentContext, FulfillmentResult } from '../../../../modules/billing/lib/deliverable-handlers/types';
import {
  addOneMonth,
  applySubscriptionPayment,
  pickRenewalSite,
  SUBSCRIPTION_EDIT_MINUTES_PER_MONTH,
} from '../../../../modules/public-site/lib/subscription-periods';

const SLUG = 'kestrel-vale-0a1b2c3d4e5f-lx1';

function ctxFor(industry: string, paymentId = 'pay-month-2'): FulfillmentContext {
  const jobId = `job-${paymentId}`;
  return {
    paymentId,
    jobId,
    userId: 'user-1',
    deliverableId: 'website-subscription',
    clientName: 'Kestrel Vale Ltd',
    industryCategory: industry,
    purchaseType: 'deliverable',
    generationHints: { orderIdentity: buildOrderIdentity(paymentId, jobId) },
  };
}

function renewalFor(overrides: Partial<WebsiteSubscriptionRenewal['site']> = {}): WebsiteSubscriptionRenewal {
  const pageSlugs = ['home', 'services', 'about', 'pricing', 'faq', 'contact'];
  return {
    site: {
      id: 'site-1',
      slug: SLUG,
      title: 'Kestrel Vale Ltd',
      tagline: null,
      siteType: 'business',
      branding: {},
      pages: pageSlugs.map((slug) => ({ slug })),
      status: 'published',
      publishedAt: new Date('2027-02-05T10:00:00Z'),
      customDomain: 'kestrelvale.com',
      customDomainVerified: true,
      publicUrl: `/sites/${SLUG}`,
      projectId: 'proj-site-1',
      deliverableId: 'website-subscription',
      pageSlugs,
      ...overrides,
    },
    period: {
      paymentId: 'pay-month-2',
      periodNumber: 2,
      start: '2027-03-05T10:00:00.000Z',
      end: '2027-04-05T10:00:00.000Z',
      editMinutes: SUBSCRIPTION_EDIT_MINUTES_PER_MONTH,
      recordedAt: '2027-03-03T08:00:00.000Z',
    },
    paidThrough: '2027-04-05T10:00:00.000Z',
    alreadyRecorded: false,
    republished: false,
  };
}

function deps(): WebsiteSubscriptionRenewalDeps {
  return {
    renew: async () => renewalFor(),
    recordFirstMonth: async () => null,
    probe: async (url) => ({
      ok: true,
      status: 200,
      bytes: 24_000,
      detectedTitle: 'Kestrel Vale Ltd',
      omniChrome: false,
      snippet: `Kestrel Vale Ltd — ${url}`,
    }),
    dnsTarget: async () => ({ hostname: 'omnigrouptech.com', ipv4: ['203.0.113.10'], ipv6: [] }),
    openEditTicket: async () => 'ticket-month',
  };
}

function withInvoice(result: FulfillmentResult): FulfillmentResult {
  return {
    ...result,
    metadata: {
      ...result.metadata,
      invoiceLinked: true,
      commercialInvoice: { invoiceId: 'inv-2', invoiceNumber: 'INV-202703-0002' },
    },
  };
}

beforeEach(() => {
  runAutomatedClientOrder.mockReset();
  openKickoffSupportTicket.mockClear();
});

afterAll(() => {
  fs.rmSync(path.join(os.tmpdir(), 'website-renewal-artifacts'), { recursive: true, force: true });
});

describe('website subscription paid months', () => {
  const paidAt = new Date('2027-02-05T10:00:00Z');

  it('starts the first month at payment and extends from the paid-through date when paid on time', () => {
    const first = applySubscriptionPayment(null, { paymentId: 'pay-1', paidAt });
    expect(first.period).toMatchObject({ periodNumber: 1, start: paidAt.toISOString(), editMinutes: 60 });
    expect(first.state.paidThrough).toBe('2027-03-05T10:00:00.000Z');

    const second = applySubscriptionPayment(first.state, { paymentId: 'pay-2', paidAt: new Date('2027-03-03T08:00:00Z') });
    expect(second.period).toMatchObject({
      periodNumber: 2,
      start: '2027-03-05T10:00:00.000Z',
      end: '2027-04-05T10:00:00.000Z',
      editMinutes: SUBSCRIPTION_EDIT_MINUTES_PER_MONTH,
    });
    expect(second.state.periods).toHaveLength(2);
  });

  it('starts a new month at payment after a lapse and records a payment only once', () => {
    const first = applySubscriptionPayment(null, { paymentId: 'pay-1', paidAt });
    const late = applySubscriptionPayment(first.state, { paymentId: 'pay-2', paidAt: new Date('2027-05-20T12:00:00Z') });
    expect(late.period.start).toBe('2027-05-20T12:00:00.000Z');
    const again = applySubscriptionPayment(late.state, { paymentId: 'pay-2', paidAt: new Date('2027-05-21T12:00:00Z') });
    expect(again.alreadyRecorded).toBe(true);
    expect(again.state.periods).toHaveLength(2);
    expect(again.period).toEqual(late.period);
  });

  it('counts the first order of a site built before periods were recorded as month 1', () => {
    const r = applySubscriptionPayment(null, {
      paymentId: 'pay-2',
      paidAt: new Date('2027-03-01T09:00:00Z'),
      baseline: { paymentId: 'pay-1', start: paidAt },
    });
    expect(r.state.periods.map((p) => [p.paymentId, p.periodNumber])).toEqual([
      ['pay-1', 1],
      ['pay-2', 2],
    ]);
    expect(r.period.start).toBe('2027-03-05T10:00:00.000Z');
  });

  it('clamps month ends (31 January → 28 February)', () => {
    expect(addOneMonth(new Date('2027-01-31T10:00:00Z')).toISOString()).toBe('2027-02-28T10:00:00.000Z');
  });
});

describe('picking the site a payment renews', () => {
  const row = (o: { id: string } & Record<string, unknown>) => ({
    status: 'published',
    created_at: new Date('2027-02-05T10:00:00Z'),
    deliverable_id: 'website-subscription',
    order_payment_id: 'pay-1',
    subscription: null,
    ...o,
  });

  it('renews the existing plan site and ignores other site packages and archived sites', () => {
    const rows = [
      row({ id: 'one-off', deliverable_id: 'website-business' }),
      row({ id: 'old', status: 'archived', order_payment_id: 'pay-0' }),
      row({ id: 'plan' }),
    ];
    expect(pickRenewalSite(rows, { paymentId: 'pay-2', deliverableId: 'website-subscription' })?.id).toBe('plan');
    expect(pickRenewalSite([row({ id: 'x', deliverable_id: 'landing' })], { paymentId: 'pay-2', deliverableId: 'website-subscription' })).toBeNull();
  });

  it('builds fresh when this payment already built a site (first-month QA retry)', () => {
    const rows = [row({ id: 'attempt-1', order_payment_id: 'pay-1' })];
    expect(pickRenewalSite(rows, { paymentId: 'pay-1', deliverableId: 'website-subscription' })).toBeNull();
  });

  it('keeps a retried renewal on the site that already holds the payment, else the month that ends first', () => {
    const held = applySubscriptionPayment(null, { paymentId: 'pay-9', paidAt: new Date('2027-03-01T00:00:00Z') }).state;
    const later = applySubscriptionPayment(null, { paymentId: 'pay-8', paidAt: new Date('2027-03-20T00:00:00Z') }).state;
    const rows = [
      row({ id: 'a', order_payment_id: 'pay-a', subscription: later }),
      row({ id: 'b', order_payment_id: 'pay-b', subscription: held }),
    ];
    expect(pickRenewalSite(rows, { paymentId: 'pay-8', deliverableId: 'website-subscription' })?.id).toBe('a');
    expect(pickRenewalSite(rows, { paymentId: 'pay-new', deliverableId: 'website-subscription' })?.id).toBe('b');
  });
});

describe('website subscription renewal fulfillment', () => {
  it('never builds a new site when the buyer already has one', async () => {
    const renew = jest.spyOn(subscriptionRenewalDeps, 'renew').mockResolvedValue(renewalFor());
    const probe = jest.spyOn(subscriptionRenewalDeps, 'probe').mockImplementation(deps().probe);
    const dns = jest.spyOn(subscriptionRenewalDeps, 'dnsTarget').mockImplementation(deps().dnsTarget);
    try {
      const result = await websiteFulfillmentHandler.fulfill(ctxFor('dental'));
      expect(runAutomatedClientOrder).not.toHaveBeenCalled();
      expect(result.publicUrl).toBe(`/sites/${SLUG}`);
      expect(result.projectId).toBe('proj-site-1');
      expect(openMonthlyEditTicket).toHaveBeenCalledWith(
        expect.objectContaining({ periodNumber: 2, editMinutes: 60, siteUrl: 'https://kestrelvale.com', slaHours: 24 }),
      );
      expect(openKickoffSupportTicket).not.toHaveBeenCalled();
    } finally {
      renew.mockRestore();
      probe.mockRestore();
      dns.mockRestore();
    }
  });

  it('passes the full QA checklist in all 50 industries with the paid month in the pack', async () => {
    expect(KNOWN_CHECKLIST_IDS.has('subscription_period_recorded')).toBe(true);
    for (const cat of INDUSTRY_CATEGORIES) {
      const result = withInvoice(await fulfillWebsiteSubscriptionRenewal(ctxFor(cat.slug), renewalFor(), deps()));
      const checklist = runFulfillmentQualityChecklist(`website-subscription__${cat.slug}`, result);
      const fails = checklist.items.filter((i) => !i.passed).map((i) => `${i.id}: ${i.message}`);
      expect({ slug: cat.slug, fails }).toEqual({ slug: cat.slug, fails: [] });
      expect(checklist.items.some((i) => i.id === 'subscription_period_recorded')).toBe(true);
      const md = fs.readFileSync(result.artifacts.find((a) => a.type === 'site_delivery_pack_md')!.storagePath, 'utf8');
      expect(md).toContain('This paid month');
      expect(md).toContain('2027-03-05 to 2027-04-05');
      expect(md).toContain('https://kestrelvale.com');
    }
    expect(runAutomatedClientOrder).not.toHaveBeenCalled();
  });

  it('records the renewal and reports a domain that is not connected yet without claiming it live', async () => {
    const result = await fulfillWebsiteSubscriptionRenewal(
      ctxFor('legal'),
      renewalFor({ customDomain: null, customDomainVerified: false }),
      deps(),
    );
    expect(result.metadata?.customDomainSetup).toMatchObject({ domainVerified: false, domainLive: false });
    expect(result.metadata?.subscriptionRenewal).toMatchObject({ siteSlug: SLUG, siteReused: true });
    expect(result.metadata?.subscriptionPeriod).toMatchObject({ periodNumber: 2, editMinutes: 60 });
  });

  it('fails the renewal check when the result points at a different site', async () => {
    const result = withInvoice(await fulfillWebsiteSubscriptionRenewal(ctxFor('legal'), renewalFor(), deps()));
    const moved = { ...result, publicUrl: '/sites/some-other-site' };
    const item = runFulfillmentQualityChecklist('website-subscription', moved).items.find(
      (i) => i.id === 'subscription_period_recorded',
    );
    expect(item?.passed).toBe(false);
  });

  it('refuses to confirm a month when the site is not reachable', async () => {
    const d = deps();
    d.probe = async () => ({ ok: false, status: 502, bytes: 0, detectedTitle: '', omniChrome: false, snippet: '' });
    await expect(fulfillWebsiteSubscriptionRenewal(ctxFor('legal'), renewalFor(), d)).rejects.toThrow(/not reachable/);
  });
});
