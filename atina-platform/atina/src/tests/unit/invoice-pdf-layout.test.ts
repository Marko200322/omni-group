import PDFDocument from 'pdfkit';
import { DEFAULT_REVERSE_CHARGE_NOTE } from '../../modules/payments/lib/invoice-tax-notes';
import {
  INVOICE_NO_STAMP_NOTE,
  PROFORMA_NOT_TAX_INVOICE_NOTE,
  RECEIPT_NOT_TAX_INVOICE_NOTE,
  SELLER_VAT_STATUS_PRESETS,
} from '../../modules/payments/lib/invoice-legal-notes';
import { inlineLabel } from '../../modules/payments/lib/invoice-pdf-layout';
import {
  buildInvoiceDocument,
  buildProformaDocument,
  generateInvoicePdfBuffer,
  generateProformaPdfBuffer,
  type InvoicePdfInput,
  type ProformaPdfInput,
} from '../../modules/payments/service/invoice-pdf.service';

const company = {
  companyLegalName: 'Omni Group Tech DOO Beograd',
  companyTaxId: '112233445',
  companyRegistrationNumber: '21765432',
  companyAddress: 'Knez Mihailova 1, 11000 Beograd',
};
const bank = { accountName: 'Omni Group Tech DOO Beograd', iban: 'RS35000000000000000000', swift: 'SMPLRSBG' };

const invoiceInput: InvoicePdfInput = {
  invoiceNumber: 'INV-202702-0001',
  brandName: 'Omni Group Tech',
  website: 'https://omnigrouptech.com',
  supportEmail: 'hello@omnigrouptech.com',
  toName: 'Jürgen Müller',
  toEmail: 'juergen@mueller.de',
  planName: 'Pro',
  billingCycle: 'monthly',
  amount: 99,
  total: 99,
  currency: 'eur',
  lineItems: [{ description: 'Pro plan (monthly)', amount: 49.5, quantity: 2 }],
  periodStart: '2027-02-07T00:00:00.000Z',
  periodEnd: '2027-04-07T00:00:00.000Z',
  purchasedAt: '2027-02-07T09:00:00.000Z',
  issuer: company,
  bank,
  buyer: { company: 'Müller & Söhne GmbH', vatId: 'DE123456789', billingAddress: 'Große Straße 5, München' },
  taxNote: DEFAULT_REVERSE_CHARGE_NOTE,
  vatStatusNote: SELLER_VAT_STATUS_PRESETS.not_in_vat_system,
};

const proformaInput: ProformaPdfInput = {
  proformaNumber: 'PRO-202702-ABC',
  brandName: 'Omni Group Tech',
  toName: 'Đorđe Ćirić',
  toEmail: 'djordje@firma.rs',
  planName: 'Website Pro',
  billingCycle: 'one_time',
  amount: 549,
  currency: 'EUR',
  reference: 'ATINA-1A2B3C4D-1770287400000',
  instructions: { ...company, ...bank, note: 'Include the payment reference.' },
  issueDate: '2027-02-05T10:00:00.000Z',
  buyer: { company: 'Čačak Digital DOO', vatId: '109876543', billingAddress: 'Bulevar oslobođenja 12, 21000 Novi Sad' },
};

const valueOf = (rows: Array<{ label: { sr: string }; value: string }>, sr: string) =>
  rows.find((r) => r.label.sr === sr)?.value;

describe('invoice document model', () => {
  it('final invoice carries the Serbian invoice fields', () => {
    const m = buildInvoiceDocument(invoiceInput);
    expect(m.kind).toBe('invoice');
    expect(m.title).toEqual({ sr: 'Faktura', en: 'Invoice' });
    expect(m.number).toBe('INV-202702-0001');
    expect(valueOf(m.meta, 'Datum izdavanja')).toBe('2027-02-07');
    expect(valueOf(m.meta, 'Mesto izdavanja')).toBe('Beograd');
    expect(valueOf(m.meta, 'Datum prometa')).toBe('2027-02-07');
    expect(valueOf(m.meta, 'Valuta')).toBe('EUR');

    expect(m.seller.name).toBe('Omni Group Tech DOO Beograd');
    expect(valueOf(m.seller.rows, 'Adresa')).toBe('Knez Mihailova 1, 11000 Beograd');
    expect(valueOf(m.seller.rows, 'PIB')).toBe('112233445');
    expect(valueOf(m.seller.rows, 'Matični broj')).toBe('21765432');

    expect(m.buyer.name).toBe('Müller & Söhne GmbH');
    expect(valueOf(m.buyer.rows, 'Kontakt')).toBe('Jürgen Müller');
    expect(valueOf(m.buyer.rows, 'Adresa')).toBe('Große Straße 5, München');
    expect(valueOf(m.buyer.rows, 'PIB / PDV broj')).toBe('DE123456789');

    expect(m.items).toEqual([
      expect.objectContaining({ description: 'Pro plan (monthly)', quantity: 2, unitPrice: 49.5, detail: expect.stringContaining('2027-02-07 – 2027-04-07') }),
    ]);
    expect(m.subtotal).toBe(99);
    expect(m.total).toBe(99);
    expect(valueOf(m.payment.rows, 'Poziv na broj')).toBe('INV-202702-0001');
    expect(valueOf(m.payment.rows, 'IBAN')).toBe('RS35000000000000000000');
    expect(m.taxNote).toBe(DEFAULT_REVERSE_CHARGE_NOTE);
    expect(m.legalNotes).toEqual([SELLER_VAT_STATUS_PRESETS.not_in_vat_system, INVOICE_NO_STAMP_NOTE]);
    expect(m.footerLines[0]).toContain('PIB 112233445');
    expect(m.footerLines[0]).toContain('MB 21765432');
    expect(m.footerLines[1]).toContain('omnigrouptech.com');
  });

  it('uses the explicit supply date and payment reference when given', () => {
    const m = buildInvoiceDocument({ ...invoiceInput, supplyDate: '2027-02-01T00:00:00.000Z', paymentReference: 'ATINA-REF-7' });
    expect(valueOf(m.meta, 'Datum prometa')).toBe('2027-02-01');
    expect(valueOf(m.payment.rows, 'Poziv na broj')).toBe('ATINA-REF-7');
  });

  it('becomes a payment receipt without company VAT identity', () => {
    const m = buildInvoiceDocument({ ...invoiceInput, issuer: { accountName: 'Omni Ops' }, vatStatusNote: '' });
    expect(m.kind).toBe('receipt');
    expect(m.title.en).toBe('Payment receipt');
    expect(m.seller.name).toBe('Omni Ops');
    expect(m.legalNotes).toEqual([RECEIPT_NOT_TAX_INVOICE_NOTE]);
    expect(m.meta.map((c) => c.label.sr)).not.toContain('Mesto izdavanja');
  });

  it('proforma says it is not a tax invoice and shows the payment reference', () => {
    const m = buildProformaDocument({ ...proformaInput, placeOfIssue: 'Novi Beograd' });
    expect(m.kind).toBe('proforma');
    expect(m.title).toEqual({ sr: 'Predračun', en: 'Proforma invoice' });
    expect(valueOf(m.meta, 'Mesto izdavanja')).toBe('Novi Beograd');
    expect(valueOf(m.payment.rows, 'Poziv na broj')).toBe('ATINA-1A2B3C4D-1770287400000');
    expect(valueOf(m.payment.rows, 'Iznos')).toBe('549.00 EUR');
    expect(m.payment.note).toBe('Include the payment reference.');
    expect(m.legalNotes).toContain(PROFORMA_NOT_TAX_INVOICE_NOTE);
    expect(m.buyer.name).toBe('Čačak Digital DOO');
    expect(m.taxNote).toBeUndefined();
  });

  it('prints identical Serbian/English labels once', () => {
    expect(inlineLabel({ sr: 'IBAN', en: 'IBAN' })).toBe('IBAN');
    expect(inlineLabel({ sr: 'Banka', en: 'Bank' })).toBe('Banka / Bank');
  });
});

describe('invoice PDF rendering', () => {
  const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

  it('renders the branded header, parties, totals and notes', async () => {
    const text = jest.spyOn(PDFDocument.prototype, 'text');
    const pdf = await generateInvoicePdfBuffer(invoiceInput);
    const proforma = await generateProformaPdfBuffer(proformaInput);
    const lines = text.mock.calls.map((call) => String(call[0]));
    text.mockRestore();

    expect(pdf.subarray(0, 4).toString('ascii')).toBe('%PDF');
    expect(proforma.subarray(0, 4).toString('ascii')).toBe('%PDF');
    expect(pageCount(pdf)).toBe(1);
    for (const expected of [
      'Omni Group Tech',
      'FAKTURA',
      'PREDRAČUN',
      'Br. / No.  INV-202702-0001',
      'PRODAVAC',
      'KUPAC',
      'Omni Group Tech DOO Beograd',
      'Müller & Söhne GmbH',
      '99.00 EUR',
      '549.00 EUR',
      DEFAULT_REVERSE_CHARGE_NOTE,
      INVOICE_NO_STAMP_NOTE,
      PROFORMA_NOT_TAX_INVOICE_NOTE,
    ]) {
      expect(lines).toContain(expected);
    }
  });

  it('breaks long item lists across pages with a footer on each page', async () => {
    const text = jest.spyOn(PDFDocument.prototype, 'text');
    const lineItems = Array.from({ length: 40 }, (_, i) => ({ description: `Item ${i + 1}`, amount: 10, quantity: 1 }));
    const pdf = await generateInvoicePdfBuffer({ ...invoiceInput, lineItems, amount: 400, total: 400 });
    const lines = text.mock.calls.map((call) => String(call[0]));
    text.mockRestore();

    const pages = pageCount(pdf);
    expect(pages).toBeGreaterThan(1);
    expect(lines).toContain(`${pages} / ${pages}`);
    expect(lines.filter((l) => l === 'OPIS').length).toBeGreaterThan(1);
    expect(lines).toContain('Item 40');
  });
});
