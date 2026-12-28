/**
 * Delivered packs name follow-on packages in English without quoting catalog prices: the buyer's
 * price depends on industry, country and promo, so a base price printed here would be wrong.
 */
jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

import { docBodyBlob } from '../../modules/billing/lib/order-identity';
import { DeliverableDocumentGeneratorService } from '../../modules/billing/service/deliverable-document-generator.service';

describe('vertical pack offer lines', () => {
  const docs = new DeliverableDocumentGeneratorService();

  it.each([
    ['vertical-package', () => docs.generateVerticalPackBrief({ clientName: 'Client GmbH', industryCategory: 'healthcare' })],
  ])('%s names follow-on packages in English without catalog prices', async (_id, generate) => {
    const blob = docBodyBlob(await generate());

    expect(blob).not.toMatch(/Brzo podešavanje|Tehnički audit|Prioritetna podrška|Dizajn workflow-a/);
    expect(blob).not.toMatch(/\((one_time|monthly)\)|, (one_time|monthly)\)/);
    expect(blob).toMatch(/Quick setup|Technical audit|Full onboarding/);
    expect(blob).not.toMatch(/€\s?\d/);
  });
});
