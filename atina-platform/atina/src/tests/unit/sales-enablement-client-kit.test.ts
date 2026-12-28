/** The sales-enablement pack is a kit for the client's own sales team, not our catalog pitched at the client. */
jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

import { docBodyBlob } from '../../modules/billing/lib/order-identity';
import {
  assessDocumentQuality,
  documentSubstancePasses,
  substanceThresholdFor,
} from '../../modules/billing/lib/deliverable-handlers/artifact-helpers';
import { resolveIndustryDocumentSubstance } from '../../modules/billing/lib/industry-document-substance';
import { DeliverableDocumentGeneratorService } from '../../modules/billing/service/deliverable-document-generator.service';

const FORBIDDEN = [
  'Quick setup',
  '€',
  'verticalSlug',
  'research_data',
  'platform resale',
  'payment reference',
  'deliverable unlock',
  'client-hunter',
  'titanis',
  'craftor',
];

describe('sales-enablement client kit (offline fallback)', () => {
  const docs = new DeliverableDocumentGeneratorService();

  it.each([
    ['admin_support', 'Ashby Linden'],
    ['healthcare', 'Cedar Family Clinic'],
    ['construction', 'Ridgeway Builders'],
  ])('%s kit sells %s services, not our packages', async (industry, clientName) => {
    const doc = await docs.generateSalesEnablement({ clientName, industryCategory: industry });
    const blob = docBodyBlob(doc);
    const lower = blob.toLowerCase();

    for (const term of FORBIDDEN) {
      expect(lower).not.toContain(term.toLowerCase());
    }
    expect(blob).not.toMatch(/\bTAM\b/);

    const label = resolveIndustryDocumentSubstance(industry).labelEn;
    expect(blob).toContain(label);
    expect(blob).toContain(clientName);
    expect(blob).toContain(`${clientName} sales team`);
    expect(blob).toMatch(/\{\{offer\}\}/);
    expect(blob).toMatch(/\{\{price\}\}/);

    const headings = doc.sections.map((s) => s.heading);
    expect(headings).toEqual(
      expect.arrayContaining([
        'Demo script (15 minutes)',
        'Discovery questions & objection handling',
        'FAQ & offer map',
        'Email templates',
        'Closing checklist & KPIs',
      ]),
    );

    const quality = assessDocumentQuality(doc, { clientName, industryCategory: industry });
    expect(
      documentSubstancePasses(quality, substanceThresholdFor('sales-enablement')!, {
        requireIndustryPresent: true,
      }),
    ).toBe(true);
  });
});
