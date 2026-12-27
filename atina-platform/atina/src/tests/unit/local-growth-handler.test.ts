import fs from 'fs';
import os from 'os';
import path from 'path';

const STORE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-handler-'));
const pdfInputs: Array<{ title: string; sections: Array<{ heading: string; body: string }> }> = [];

jest.mock('../../integrations', () => ({
  ...jest.requireActual('../../integrations'),
  getAiClient: () => ({ isConfigured: () => false }),
}));

jest.mock('../../modules/billing/service/deliverable-document-pdf.service', () => ({
  generateDeliverablePdf: jest.fn(async (input: { title: string; sections: Array<{ heading: string; body: string }> }) => {
    pdfInputs.push(input);
    return { buffer: Buffer.from('%PDF-1.4 local growth'), pageCount: 6, byteLength: 24000 };
  }),
  generateDeliverablePdfBuffer: jest.fn(async () => Buffer.from('%PDF-1.4 local growth')),
}));

jest.mock('../../modules/billing/service/deliverable-artifact-store.service', () => ({
  DeliverableArtifactStoreService: jest.fn().mockImplementation(() => {
    const dir = (u: string, p: string) => path.join(STORE_ROOT, u, p);
    const save = (input: { userId: string; paymentId: string; filename: string; type: string; downloadLabel?: string; content?: string; buffer?: Buffer }) => {
      const full = path.join(dir(input.userId, input.paymentId), input.filename);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, input.content ?? input.buffer ?? '');
      return { type: input.type, filename: input.filename, storagePath: full, downloadLabel: input.downloadLabel };
    };
    return { saveBuffer: save, saveText: save, dir };
  }),
}));

jest.mock('../../modules/billing/service/client-deliverable-bootstrap.service', () => ({
  ClientDeliverableBootstrapService: jest.fn().mockImplementation(() => ({
    openKickoffSupportTicket: jest.fn(async () => 'ticket-lg-1'),
  })),
}));

jest.mock('../../modules/billing/lib/deliverable-handlers/commercial-companion', () => {
  const actual = jest.requireActual('../../modules/billing/lib/deliverable-handlers/commercial-companion');
  return {
    ...actual,
    attachServiceAndCommercialCompanion: jest.fn(async (_ctx: unknown, base: { metadata?: Record<string, unknown> }) => ({
      projectId: 'proj-lg-1',
      kickoffTicketId: base.metadata?.kickoffTicketId,
      portalEntitlements: null,
      companionArtifact: { type: 'commercial_companion', filename: 'commercial-delivery-pack.md', storagePath: '' },
      metadata: { serviceCompanion: true, kickoffTicketId: base.metadata?.kickoffTicketId, commercialCompanion: true },
    })),
  };
});

import { fulfillLocalGrowth, type LocalGrowthHandlerDeps } from '../../modules/billing/lib/deliverable-handlers/local-growth.handler';
import { resolveDeliverableFulfillmentHandler } from '../../modules/billing/lib/deliverable-handlers/registry';
import { runFulfillmentQualityChecklist } from '../../modules/billing/lib/fulfillment-quality-checklist';
import { buildOrderIdentity } from '../../modules/billing/lib/order-identity';
import type { FulfillmentContext, FulfillmentResult } from '../../modules/billing/lib/deliverable-handlers/types';
import type { LocalGrowthMeasurement } from '../../modules/billing/lib/local-growth/local-growth-measurement';

const ctx = (deliverableId: string, industryCategory = 'pets'): FulfillmentContext => ({
  paymentId: `pay-${deliverableId}`,
  userId: 'user-lg',
  deliverableId,
  jobId: 'job-lg-1',
  clientName: 'Happy Paws',
  industryCategory,
  purchaseType: 'deliverable',
  generationHints: { orderIdentity: buildOrderIdentity(`pay-${deliverableId}`, 'job-lg-1') },
});

const intake = { businessName: 'Happy Paws Vets', city: 'Bristol', siteUrl: null, searchPhrases: [] };

function measurement(status: 'measured' | 'not_measured', planId: string, phrases: number): LocalGrowthMeasurement {
  const measuredOk = status === 'measured';
  return {
    version: 1,
    measuredAt: '2027-02-10T09:00:00.000Z',
    planId,
    intake,
    phrases: Array.from({ length: phrases }, (_, i) => `vet ${i} Bristol`),
    status,
    reason: measuredOk ? null : 'places_not_configured',
    place: measuredOk
      ? {
          id: 'pl-1',
          name: 'Happy Paws Vets',
          address: '3 Park St, Bristol',
          rating: 4.7,
          reviewCount: 61,
          websiteUri: null,
          mapsUri: 'https://maps.google.com/?cid=9',
          primaryType: 'Veterinarian',
          phone: '0117 496 0000',
          businessStatus: 'OPERATIONAL',
          hasOpeningHours: true,
          photoCount: 10,
          hasDescription: true,
          reviews: [{ rating: 5, relativeTime: 'a week ago', publishTime: null, authorFirstName: 'Ana', hasText: true, languageCode: 'en' }],
        }
      : null,
    candidates: [],
    rankings: measuredOk
      ? Array.from({ length: phrases }, (_, i) => ({ phrase: `vet ${i} Bristol`, position: i + 2, resultsChecked: 20, leader: { name: 'City Vets', rating: 4.9, reviewCount: 300 } }))
      : [],
    competitors: measuredOk && planId === 'local-growth-plus'
      ? [{ name: 'City Vets', position: 1, rating: 4.9, reviewCount: 300, hasWebsite: true }]
      : [],
    site: null,
    apiCalls: measuredOk ? phrases + 2 : 0,
  };
}

function deps(status: 'measured' | 'not_measured', planId: string, phrases: number, history = { monthNumber: 1, previous: null }): LocalGrowthHandlerDeps {
  return {
    loadIntake: async () => intake,
    loadHistory: async () => history,
    measure: jest.fn(async () => ({ measurement: measurement(status, planId, phrases), cached: false })),
  };
}

const withInvoice = (r: FulfillmentResult): FulfillmentResult => ({
  ...r,
  metadata: { ...r.metadata, invoiceLinked: true, commercialInvoice: { invoiceId: 'inv-1', invoiceNumber: 'INV-1' } },
});

beforeEach(() => {
  pdfInputs.length = 0;
});

describe('local growth fulfillment', () => {
  it.each([
    ['local-growth', 3, 4],
    ['local-growth-plus', 5, 8],
  ])('%s delivers a measured month pack that passes the full QA checklist', async (id, phrases, posts) => {
    const result = await fulfillLocalGrowth(ctx(id), deps('measured', id, phrases));
    expect(result.status).toBe('completed');
    expect(result.artifacts.map((a) => a.filename)).toEqual([
      'local-growth-2027-02.pdf',
      'local_growth_report_md.md',
      'google-profile-posts-2027-02.md',
      'local-growth-measurements-2027-02.json',
      `${id}-sla-onboarding.md`,
      'commercial-delivery-pack.md',
    ]);
    expect(result.metadata).toMatchObject({
      localGrowthMonth: 1,
      localGrowthPosts: posts,
      kickoffTicketId: 'ticket-lg-1',
      localGrowthMeasurement: { status: 'measured', placeFound: true, phrasesMeasured: phrases },
      localGrowthSnapshot: { period: '2027-02', reviewCount: 61 },
    });
    const checklist = runFulfillmentQualityChecklist(`${id}__pets`, withInvoice(result));
    expect(checklist.items.filter((i) => !i.passed)).toEqual([]);
    expect(checklist.items.map((i) => i.id)).toEqual(
      expect.arrayContaining(['local_growth_measured', 'local_growth_pack', 'client_text_hygiene', 'doc_substance', 'order_bound_content', 'min_problems_covered']),
    );
    const pdfText = pdfInputs[0]!.sections.map((s) => `${s.heading}\n${s.body}`).join('\n');
    expect(pdfText).toContain('Problems this package addresses');
    expect(pdfText).toContain('Pet owners searching nearby find other vets or groomers first');
  });

  it('holds the pack when Google could not be measured', async () => {
    const result = await fulfillLocalGrowth(ctx('local-growth'), deps('not_measured', 'local-growth', 3));
    expect(result.status).toBe('partial');
    expect(result.metadata?.reason).toBe('local_growth_not_measured');
    expect(result.metadata?.localGrowthSnapshot).toBeNull();
    const item = runFulfillmentQualityChecklist('local-growth', withInvoice(result)).items.find((i) => i.id === 'local_growth_measured');
    expect(item).toMatchObject({ passed: false });
    expect(item?.message).toContain('places_not_configured');
  });

  it('compares with the previous month on a renewal', async () => {
    const previous = {
      period: '2027-01', monthNumber: 1, measuredAt: '2027-01-10T09:00:00.000Z', found: true, rating: 4.6, reviewCount: 55, photoCount: 10,
      rankings: [{ phrase: 'vet 0 Bristol', position: 4 }], competitors: [], siteSignals: null,
    };
    const result = await fulfillLocalGrowth(ctx('local-growth'), deps('measured', 'local-growth', 3, { monthNumber: 2, previous } as never));
    expect(result.metadata?.localGrowthMonth).toBe(2);
    const changes = pdfInputs[0]!.sections.find((s) => s.heading === 'Changes since last month')!.body;
    expect(changes).toContain('Reviews: 55 → 61 (+6)');
    expect(changes).toContain('"vet 0 Bristol": #4 → #2');
  });

  it('does not deliver anything without the checkout intake', async () => {
    const measure = jest.fn();
    const result = await fulfillLocalGrowth(ctx('local-growth'), { loadIntake: async () => null, loadHistory: jest.fn(), measure });
    expect(measure).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'partial', artifacts: [], metadata: { reason: 'local_growth_intake_missing' } });
  });

  it('is registered for base and industry ids', () => {
    expect(resolveDeliverableFulfillmentHandler('local-growth')?.ids).toEqual(['local-growth', 'local-growth-plus']);
    expect(resolveDeliverableFulfillmentHandler('local-growth-plus__home_services')).not.toBeNull();
  });
});
