const getUserInvoices = jest.fn();
const manual = { companyLegalName: '', companyTaxId: '' };

jest.mock('../../config', () => ({ config: { payments: { manual } } }));
jest.mock('../../modules/billing/service/billing.service', () => ({
  BillingService: jest.fn().mockImplementation(() => ({ getUserInvoices })),
}));

import { DocumentsService } from '../../modules/documents/service/documents.service';

describe('DocumentsService.listForUser', () => {
  beforeEach(() => {
    getUserInvoices.mockResolvedValue({
      invoices: [{ id: 'inv-1', invoice_number: 'INV-1', total_amount: '730.00', currency: 'EUR', status: 'paid' }],
      total: 1,
    });
  });

  it('returns client-facing copy without internal notes when seller VAT is not set', async () => {
    manual.companyLegalName = '';
    manual.companyTaxId = '';
    const { documents } = await new DocumentsService().listForUser('u1');
    expect(documents[0]).toMatchObject({ kind: 'payment_receipt', amount: 730, href: '/api/atina/billing/invoices/inv-1' });
    expect(documents[0].vatNote).not.toMatch(/Marko|P2|soft start/i);
  });

  it('marks documents as tax invoices once seller legal name and tax ID are set', async () => {
    manual.companyLegalName = 'Omni Group d.o.o.';
    manual.companyTaxId = '100000001';
    const { documents } = await new DocumentsService().listForUser('u1');
    expect(documents[0].kind).toBe('tax_invoice');
    expect(documents[0].title).toBe('Tax invoice INV-1');
    expect(documents[0].vatNote).not.toMatch(/Marko|P2/);
  });
});
