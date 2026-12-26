import { CONTRACT_DRAFT_NOTE } from '../../modules/payments/lib/contract-templates';
import { buildContractDocument, generateContractPdfBuffer, type ContractPdfInput } from '../../modules/payments/service/contract-pdf.service';

const issuer = {
  companyLegalName: 'Omni Group Tech DOO Beograd',
  companyTaxId: '112233445',
  companyRegistrationNumber: '21765432',
  companyAddress: 'Knez Mihailova 1, 11000 Beograd',
  accountName: 'Omni Group Tech DOO Beograd',
};
const bank = { accountName: 'Omni Group Tech DOO Beograd', iban: 'RS35000000000000000000', swift: 'SMPLRSBG' };
const template = {
  termsVersion: '2027-02-05',
  termsUrl: 'https://omnigrouptech.com/legal/terms',
  refundUrl: 'https://omnigrouptech.com/legal/refund',
  privacyUrl: 'https://omnigrouptech.com/legal/privacy',
  prevailingLanguage: 'en' as const,
};

const orderForm: ContractPdfInput = {
  kind: 'order_form',
  number: 'ORD-202702-1A2B3C4D',
  brandName: 'Omni Group Tech',
  website: 'https://omnigrouptech.com',
  supportEmail: 'hello@omnigrouptech.com',
  issueDate: '2027-02-05T10:30:00.000Z',
  issuer,
  bank,
  toName: 'Jürgen Müller',
  toEmail: 'juergen@mueller.de',
  buyer: { company: 'Müller & Söhne GmbH', vatId: 'DE123456789', country: 'DE' },
  currency: 'eur',
  items: [
    { description: 'Growth plan', billingCycle: 'monthly', quantity: 1, unitPrice: 99 },
    { description: 'Full onboarding', billingCycle: 'one_time', quantity: 1, unitPrice: 1290 },
  ],
  orderReference: 'OMNI-1A2B3C4D-1770287400000',
  template: { ...template, billing: 'monthly', dpaRequired: true, slaIncluded: true, proformaNumber: 'PRO-202702-87400000' },
  acceptance: {
    acceptedAt: '2027-02-05T10:29:41.000Z',
    acceptedBy: 'Jürgen Müller',
    email: 'juergen@mueller.de',
    method: { sr: 'Potvrda pri porudžbini', en: 'Checkbox at checkout' },
  },
};

describe('buildContractDocument', () => {
  it('reuses the invoice parties, footer and ISO dates for an order form', () => {
    const doc = buildContractDocument(orderForm);
    expect(doc.title).toEqual({ sr: 'Narudžbenica', en: 'Order form' });
    expect(doc.seller.name).toBe('Omni Group Tech DOO Beograd');
    expect(doc.buyer.name).toBe('Müller & Söhne GmbH');
    expect(doc.meta.map((m) => m.value)).toEqual(['2027-02-05', 'OMNI-1A2B3C4D-1770287400000', '2027-02-05', 'EUR']);
    expect(doc.total).toBe(1389);
    expect(doc.footerLines[0]).toContain('PIB 112233445');
    expect(doc.status).toEqual({ sr: 'Prihvaćeno', en: 'Accepted' });
    expect(doc.signatures?.buyer.rows.map((r) => r.value)).toContain('2027-02-05 10:29 UTC');
  });

  it('lists the SLA and DPA annexes when the order needs them', () => {
    const [documents] = buildContractDocument(orderForm).sections ?? [];
    expect(documents.sr[0]).toContain('Prilog 2: Ugovor o obradi podataka o ličnosti (DPA, čl. 28 GDPR)');
    expect(documents.en[0]).toContain('Annex 1: Service level agreement (SLA)');
  });

  it('marks unreviewed templates as drafts', () => {
    expect(buildContractDocument(orderForm).legalNotes).toContain(CONTRACT_DRAFT_NOTE);
  });

  it('draws a partner agreement without items or totals', async () => {
    const partner: ContractPdfInput = {
      ...orderForm,
      kind: 'partner_agreement',
      number: 'PRT-2027-0007',
      items: [],
      acceptance: undefined,
      partner: { code: 'partner:agencija-xyz' },
      template: { ...template, billing: 'one_time', dpaRequired: false, slaIncluded: false },
    };
    const doc = buildContractDocument(partner);
    expect(doc.hideTotals).toBe(true);
    expect(doc.taxNote).toBeUndefined();
    expect(doc.signatures?.buyer.heading).toEqual({ sr: 'Za Partnera', en: 'For the Partner' });
    const pdf = await generateContractPdfBuffer(partner);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
