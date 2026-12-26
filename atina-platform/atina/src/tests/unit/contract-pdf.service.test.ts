import {
  CONTRACT_DRAFT_NOTE,
  ENTERPRISE_AGREEMENT_THRESHOLD_EUR,
  contractKindForOrder,
  prevailingLanguageFor,
} from '../../modules/payments/lib/contract-templates';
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
  template: { ...template, billing: 'monthly', proformaNumber: 'PRO-202702-87400000' },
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
    expect(doc.meta.map((m) => m.value)).toEqual(['2027-02-05', 'OMNI-1A2B3C4D-1770287400000', '2027-02-05', 'engleski / English']);
    expect(doc.total).toBe(1389);
    expect(doc.footerLines[0]).toContain('PIB 112233445');
    expect(doc.status).toEqual({ sr: 'Prihvaćeno', en: 'Accepted' });
    expect(doc.signatures?.buyer.rows.map((r) => r.value)).toContain('2027-02-05 10:29 UTC');
  });

  it('appends the DPA annex to every contract and keeps the SLA out of the order form', () => {
    for (const kind of ['order_form', 'enterprise_agreement', 'partner_agreement'] as const) {
      const doc = buildContractDocument({ ...orderForm, kind });
      expect(doc.annexes?.map((a) => a.title.en)).toEqual(['Data processing agreement (DPA)']);
      expect(doc.annexes?.[0].sections.map((s) => s.heading.en)).toContain('International transfers');
    }
    const orderHeadings = (buildContractDocument(orderForm).sections ?? []).map((s) => s.heading.en);
    expect(orderHeadings).not.toContain('Service levels (SLA)');
    const enterpriseHeadings = (buildContractDocument({ ...orderForm, kind: 'enterprise_agreement' }).sections ?? []).map((s) => s.heading.en);
    expect(enterpriseHeadings).toContain('Service levels (SLA)');
  });

  it('states the prevailing language from the buyer country', () => {
    const law = (input: ContractPdfInput) => (buildContractDocument(input).sections ?? []).find((s) => s.heading.en === 'Governing law and language');
    expect(law(orderForm)?.en[1]).toContain('For this agreement (registered in DE) the English text prevails.');
    const rs = law({ ...orderForm, buyer: { company: 'Čačak Digital DOO', country: 'RS' } });
    expect(rs?.sr[1]).toContain('Za ovaj ugovor (sedište: RS) merodavan je tekst na srpskom jeziku.');
    expect(prevailingLanguageFor('rs')).toBe('sr');
    expect(prevailingLanguageFor(undefined)).toBe('en');
  });

  it('switches to the enterprise agreement above the threshold', () => {
    expect(contractKindForOrder(ENTERPRISE_AGREEMENT_THRESHOLD_EUR)).toBe('order_form');
    expect(contractKindForOrder(ENTERPRISE_AGREEMENT_THRESHOLD_EUR + 0.01)).toBe('enterprise_agreement');
  });

  it('prints acceptance evidence with the accepted document hash', () => {
    const doc = buildContractDocument({
      ...orderForm,
      acceptance: { ...orderForm.acceptance!, ip: '203.0.113.24', userAgent: 'UA/1.0', documentSha256: 'ab'.repeat(32) },
    });
    const values = doc.signatures?.buyer.rows.map((r) => r.value);
    expect(values).toEqual(expect.arrayContaining(['203.0.113.24', 'UA/1.0', Array(4).fill('ab'.repeat(8)).join(' ')]));
  });

  it('leaves an invisible e-signature anchor in the signature card while unsigned', () => {
    const doc = buildContractDocument({ ...orderForm, kind: 'enterprise_agreement', acceptance: undefined, signatureAnchors: { buyer: '{{s1|signature|180|40}}' } });
    expect(doc.status).toEqual({ sr: 'Za potpis', en: 'For signature' });
    expect(doc.signatures?.buyer.signatureAnchor).toBe('{{s1|signature|180|40}}');
  });

  it('marks unreviewed templates as drafts', () => {
    const doc = buildContractDocument(orderForm);
    expect(doc.legalNotes).toContain(CONTRACT_DRAFT_NOTE);
    expect(doc.draftStamp).toBe('NACRT · DRAFT');
  });

  it('draws a partner agreement without items or totals', async () => {
    const partner: ContractPdfInput = {
      ...orderForm,
      kind: 'partner_agreement',
      number: 'PRT-2027-0007',
      items: [],
      acceptance: undefined,
      partner: { code: 'partner:agencija-xyz' },
      template: { ...template, billing: 'one_time' },
    };
    const doc = buildContractDocument(partner);
    expect(doc.hideTotals).toBe(true);
    expect(doc.taxNote).toBeUndefined();
    expect(doc.signatures?.buyer.heading).toEqual({ sr: 'Za Partnera', en: 'For the Partner' });
    const pdf = await generateContractPdfBuffer(partner);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
