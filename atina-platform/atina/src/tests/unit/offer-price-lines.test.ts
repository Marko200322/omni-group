/** Sales / vertical packs quote the checkout list price in English, not the internal market quote. */
jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';
import { docBodyBlob } from '../../modules/billing/lib/order-identity';
import { DeliverableDocumentGeneratorService } from '../../modules/billing/service/deliverable-document-generator.service';

describe('sales enablement + vertical pack offer lines', () => {
  const docs = new DeliverableDocumentGeneratorService();

  it.each([
    ['sales-enablement', () => docs.generateSalesEnablement({ clientName: 'Client GmbH', industryCategory: 'healthcare' })],
    ['vertical-package', () => docs.generateVerticalPackBrief({ clientName: 'Client GmbH', industryCategory: 'healthcare' })],
  ])('%s quotes checkout list prices with English labels', async (_id, generate) => {
    const blob = docBodyBlob(await generate());

    expect(blob).not.toMatch(/Brzo podešavanje|Tehnički audit|Prioritetna podrška|Dizajn workflow-a/);
    expect(blob).not.toMatch(/\((one_time|monthly)\)|, (one_time|monthly)\)/);
    const quoted = [...blob.matchAll(/(Quick setup|Technical audit)\D{0,30}€(\d+)/g)];
    expect(quoted.length).toBeGreaterThan(0);
    for (const [, name, price] of quoted) {
      const id = name === 'Quick setup' ? 'setup-quick' : 'audit';
      expect(Number(price)).toBe(getPackageAnchorEur(id));
    }
  });
});
