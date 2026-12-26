import {
  documentLegalNotes,
  INVOICE_NO_STAMP_NOTE,
  placeOfIssueFromAddress,
  PROFORMA_NOT_TAX_INVOICE_NOTE,
  RECEIPT_NOT_TAX_INVOICE_NOTE,
  resolvePlaceOfIssue,
  resolveSellerVatStatusNote,
  SELLER_VAT_STATUS_PRESETS,
} from '../../modules/payments/lib/invoice-legal-notes';
import {
  renderManualCheckoutInvoiceEmail,
  renderPaidInvoiceEmail,
} from '../../modules/payments/templates/invoice-email.template';

describe('invoice legal notes', () => {
  it('seller VAT status: presets, custom text, or nothing', () => {
    expect(resolveSellerVatStatusNote('not_in_vat_system')).toBe(SELLER_VAT_STATUS_PRESETS.not_in_vat_system);
    expect(resolveSellerVatStatusNote(' IN_VAT_SYSTEM ')).toBe(SELLER_VAT_STATUS_PRESETS.in_vat_system);
    expect(resolveSellerVatStatusNote('Obveznik PDV-a od 01.03.2027.')).toBe('Obveznik PDV-a od 01.03.2027.');
    expect(resolveSellerVatStatusNote('  ')).toBeUndefined();
    expect(SELLER_VAT_STATUS_PRESETS.not_in_vat_system).toMatch(/^Obveznik nije u sistemu PDV-a\. \/ .*not registered for VAT/);
  });

  it('place of issue is the city of the company address unless configured', () => {
    expect(placeOfIssueFromAddress('Knez Mihailova 1, 11000 Beograd')).toBe('Beograd');
    expect(placeOfIssueFromAddress('Bulevar oslobođenja 12, 21000 Novi Sad, Srbija')).toBe('Novi Sad');
    expect(placeOfIssueFromAddress('Trg 3, Niš, Republic of Serbia')).toBe('Niš');
    expect(placeOfIssueFromAddress('Beograd')).toBeUndefined();
    expect(placeOfIssueFromAddress('')).toBeUndefined();
    expect(resolvePlaceOfIssue('Zemun', 'Knez Mihailova 1, 11000 Beograd')).toBe('Zemun');
    expect(resolvePlaceOfIssue('', 'Knez Mihailova 1, 11000 Beograd')).toBe('Beograd');
  });

  it('each document kind carries its notice after the seller VAT status', () => {
    const vat = SELLER_VAT_STATUS_PRESETS.not_in_vat_system;
    expect(documentLegalNotes('proforma', vat)).toEqual([vat, PROFORMA_NOT_TAX_INVOICE_NOTE]);
    expect(documentLegalNotes('invoice')).toEqual([INVOICE_NO_STAMP_NOTE]);
    expect(documentLegalNotes('receipt', ' ')).toEqual([RECEIPT_NOT_TAX_INVOICE_NOTE]);
    expect(PROFORMA_NOT_TAX_INVOICE_NOTE).toMatch(/nije poreska faktura.*not a tax invoice/);
  });

  it('proforma and paid emails print the same legal lines as the PDF', () => {
    const vat = SELLER_VAT_STATUS_PRESETS.not_in_vat_system;
    const proforma = renderManualCheckoutInvoiceEmail({
      brand: { name: 'Omni Group Tech', url: 'https://omnigrouptech.com' },
      toName: 'Ana',
      toEmail: 'ana@test.rs',
      planName: 'Pro',
      planSlug: 'pro',
      billingCycle: 'monthly',
      amount: 49,
      currency: 'EUR',
      reference: 'ATINA-1',
      proformaNumber: 'PRO-1',
      instructions: { iban: 'RS35', accountName: 'Omni' },
      issueDate: '2027-02-05T00:00:00.000Z',
      vatStatusNote: vat,
    });
    expect(proforma.html).toContain('Obveznik nije u sistemu PDV-a.');
    expect(proforma.html).toContain('Predračun nije poreska faktura');
    expect(proforma.text).toContain(PROFORMA_NOT_TAX_INVOICE_NOTE);

    const paid = renderPaidInvoiceEmail({
      brand: { name: 'Omni Group Tech', url: 'https://omnigrouptech.com' },
      toName: 'Ana',
      toEmail: 'ana@test.rs',
      invoiceNumber: 'INV-1',
      planName: 'Pro',
      planSlug: 'pro',
      billingCycle: 'monthly',
      amount: 49,
      total: 49,
      currency: 'EUR',
      lineItems: [],
      periodStart: '2027-02-05T00:00:00.000Z',
      periodEnd: '2027-03-05T00:00:00.000Z',
      purchasedAt: '2027-02-05T00:00:00.000Z',
      billingUrl: 'https://omnigrouptech.com/dashboard/billing',
      issuer: { companyLegalName: 'Omni DOO', companyTaxId: '112233445' },
      paymentReference: 'ATINA-1',
      vatStatusNote: vat,
    });
    expect(paid.html).toContain('Payment reference');
    expect(paid.html).toContain('Faktura je punovažna bez pečata i potpisa.');
    expect(paid.text).toContain('Payment reference: ATINA-1');
  });
});
