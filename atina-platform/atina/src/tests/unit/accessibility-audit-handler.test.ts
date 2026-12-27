const pdfInputs: Array<{ title: string; sections: Array<{ heading: string; body: string }> }> = [];
const saved: Array<{ filename: string; type: string; content: string }> = [];

jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

jest.mock('../../modules/billing/service/deliverable-document-pdf.service', () => ({
  generateDeliverablePdf: jest.fn(async (input: { title: string; sections: Array<{ heading: string; body: string }> }) => {
    pdfInputs.push(input);
    return { buffer: Buffer.from('%PDF-1.4 a11y'), pageCount: 6, byteLength: 24000 };
  }),
  generateDeliverablePdfBuffer: jest.fn(async () => Buffer.from('%PDF-1.4 a11y')),
}));

jest.mock('../../modules/billing/service/deliverable-artifact-store.service', () => ({
  DeliverableArtifactStoreService: jest.fn().mockImplementation(() => {
    const save = (input: { filename: string; type: string; downloadLabel?: string; content?: string; buffer?: Buffer }) => {
      saved.push({ filename: input.filename, type: input.type, content: input.content ?? input.buffer?.toString('utf8') ?? '' });
      return { type: input.type, filename: input.filename, storagePath: `/tmp/a11y/${input.filename}`, downloadLabel: input.downloadLabel };
    };
    return { saveBuffer: save, saveText: save, dir: (u: string, p: string) => `/tmp/a11y-test/${u}/${p}` };
  }),
}));

jest.mock('../../modules/billing/lib/deliverable-handlers/commercial-companion', () => ({
  ...jest.requireActual('../../modules/billing/lib/deliverable-handlers/commercial-companion'),
  attachServiceAndCommercialCompanion: jest.fn(async () => ({})),
  mergeServiceCompanion: jest.fn((base: unknown) => base),
}));

import {
  accessibilityAuditFulfillmentHandler,
  fulfillAccessibilityAudit,
} from '../../modules/billing/lib/deliverable-handlers/accessibility-audit.handler';
import { runFulfillmentQualityChecklist } from '../../modules/billing/lib/fulfillment-quality-checklist';
import { getAcceptanceContract } from '../../modules/billing/lib/deliverable-acceptance-contract';
import { sampleAccessibilityMeasurement as measurement } from '../fixtures/accessibility-measurement';
import { scanClientText } from '../../modules/billing/lib/client-text-hygiene';
import { buildOrderIdentity } from '../../modules/billing/lib/order-identity';
import type { FulfillmentContext } from '../../modules/billing/lib/deliverable-handlers/types';

const ctx: FulfillmentContext = {
  paymentId: 'pay-a11y-1',
  userId: 'user-a11y',
  deliverableId: 'accessibility-audit',
  jobId: 'job-a11y-1',
  clientName: 'Acme Shop',
  industryCategory: 'ecommerce',
  purchaseType: 'deliverable',
  generationHints: { orderIdentity: buildOrderIdentity('pay-a11y-1', 'job-a11y-1') },
};

const loadIntake = async () => ({ siteUrl: 'https://acme.shop/' });

beforeEach(() => {
  pdfInputs.length = 0;
  saved.length = 0;
});

describe('accessibility-audit fulfillment', () => {
  it('handles the base package id and has an acceptance contract with the measurement gate', () => {
    expect(accessibilityAuditFulfillmentHandler.ids).toEqual(['accessibility-audit']);
    expect(getAcceptanceContract('accessibility-audit')?.criteria.map((c) => c.id)).toContain('a11y_measured');
  });

  it('delivers a measured PDF, issues CSV, statement draft and JSON and passes QA', async () => {
    const measure = jest.fn(async () => ({ measurement: measurement(true), cached: false }));
    const result = await fulfillAccessibilityAudit(ctx, { loadIntake, measure });
    expect(measure.mock.calls[0]).toEqual([{ siteUrl: 'https://acme.shop/' }, '/tmp/a11y-test/user-a11y/pay-a11y-1/accessibility-measurement-cache.json']);
    expect(result.artifacts.map((a) => a.filename)).toEqual([
      'accessibility-audit-report.pdf',
      'accessibility_audit_md.md',
      'accessibility-issues.csv',
      'accessibility-statement-draft.md',
      'accessibility-measurements.json',
    ]);
    expect(result.status).toBe('completed');
    expect(result.metadata?.accessibilityMeasurement).toMatchObject({ siteUrl: 'https://acme.shop/', pagesChecked: 2, browserTestsMeasured: 1, lowestScore: 81 });
    const pdfText = pdfInputs[0].sections.map((s) => s.body).join('\n');
    expect(pdfText).toContain('e-commerce service under the EAA');
    expect(pdfText).toContain('Text contrast fails on 1 tested page(s).');

    // Companion attach is mocked; the rest of the checklist must pass on the handler output alone.
    const checklist = runFulfillmentQualityChecklist('accessibility-audit', {
      ...result,
      projectId: 'proj-1',
      metadata: { ...result.metadata, kickoffTicketId: 'tick-1', commercialInvoiceLinked: true },
    });
    const byId = Object.fromEntries(checklist.items.map((i) => [i.id, i]));
    expect(byId.a11y_measured).toMatchObject({ passed: true });
    expect(byId.doc_substance).toMatchObject({ passed: true });
    const textArtifacts = saved.filter((a) => /\.(md|csv|json)$/.test(a.filename));
    expect(textArtifacts.map((a) => a.filename).sort()).toEqual([
      'accessibility-issues.csv',
      'accessibility-measurements.json',
      'accessibility-statement-draft.md',
      'accessibility_audit_md.md',
    ]);
    for (const a of textArtifacts) {
      expect({ file: a.filename, findings: scanClientText(a.content, a.filename) }).toEqual({ file: a.filename, findings: [] });
    }
  });

  it('stays partial and fails QA when no browser test was measured', async () => {
    const result = await fulfillAccessibilityAudit(ctx, { loadIntake, measure: async () => ({ measurement: measurement(false), cached: true }) });
    expect(result.status).toBe('partial');
    expect(result.metadata?.reason).toBe('accessibility_browser_test_not_measured');
    const item = runFulfillmentQualityChecklist('accessibility-audit', result).items.find((i) => i.id === 'a11y_measured');
    expect(item).toMatchObject({ passed: false });
    expect(pdfInputs[0].sections.find((s) => s.heading.startsWith('Browser test'))!.body).toContain('NOT MEASURED');
  });

  it('without a site URL it tests nothing and blocks release', async () => {
    const measure = jest.fn();
    const result = await fulfillAccessibilityAudit(ctx, { loadIntake: async () => null, measure });
    expect(measure).not.toHaveBeenCalled();
    expect(result.status).toBe('partial');
    expect(result.metadata?.reason).toBe('accessibility_site_url_missing');
    const item = runFulfillmentQualityChecklist('accessibility-audit', result).items.find((i) => i.id === 'a11y_measured');
    expect(item?.passed).toBe(false);
    expect(item?.message).toMatch(/requires the buyer site URL/);
  });
});
