import {
  buyerDetailLines,
  buyerFromPaymentMetadata,
  countryNameEn,
  countryNameSrEn,
  DEFAULT_FOREIGN_B2B_NOTE,
  DEFAULT_REVERSE_CHARGE_NOTE,
  isForeignBusinessBuyer,
  resolveInvoiceTaxNote,
  vatIdCountryPrefix,
} from '../../modules/payments/lib/invoice-tax-notes';
import {
  buyerParty,
  generateInvoicePdfBuffer,
  generateProformaPdfBuffer,
  pdfSafeText,
  sellerParty,
} from '../../modules/payments/service/invoice-pdf.service';
import {
  renderManualCheckoutInvoiceEmail,
  renderPaidInvoiceEmail,
  taxNoteBox,
} from '../../modules/payments/templates/invoice-email.template';

const enabled = { reverseChargeEnabled: true, reverseChargeNote: '', foreignB2bNote: '' };

describe('invoice-tax-notes', () => {
  it('vatIdCountryPrefix reads the country prefix and ignores separators', () => {
    expect(vatIdCountryPrefix('DE123456789')).toBe('DE');
    expect(vatIdCountryPrefix(' de 123.456-789 ')).toBe('DE');
    expect(vatIdCountryPrefix('EL094259216')).toBe('EL');
    expect(vatIdCountryPrefix('CHE-123.456.789')).toBe('CH');
    expect(vatIdCountryPrefix('RS101234567')).toBe('RS');
  });

  it('vatIdCountryPrefix returns null for prefix-less or unknown ids', () => {
    expect(vatIdCountryPrefix('101234567')).toBeNull();
    expect(vatIdCountryPrefix('ZZ123456')).toBeNull();
    expect(vatIdCountryPrefix('')).toBeNull();
    expect(vatIdCountryPrefix(undefined)).toBeNull();
    expect(vatIdCountryPrefix('DE')).toBeNull();
  });

  it('isForeignBusinessBuyer needs a non-RS VAT id', () => {
    expect(isForeignBusinessBuyer({ vatId: 'ATU12345678' })).toBe(true);
    expect(isForeignBusinessBuyer({ vatId: 'GB123456789' })).toBe(true);
    expect(isForeignBusinessBuyer({ vatId: 'RS101234567' })).toBe(false);
    expect(isForeignBusinessBuyer({ vatId: '101234567' })).toBe(false);
    expect(isForeignBusinessBuyer({ company: 'Acme GmbH', billingAddress: 'Berlin, Germany' })).toBe(false);
    expect(isForeignBusinessBuyer(undefined)).toBe(false);
  });

  it('resolveInvoiceTaxNote returns the EU reverse-charge default for EU buyers', () => {
    const note = resolveInvoiceTaxNote({ vatId: 'DE123456789' }, enabled);
    expect(note).toEqual({ kind: 'eu_reverse_charge', note: DEFAULT_REVERSE_CHARGE_NOTE, buyerCountry: 'DE' });
    expect(note?.note).toMatch(/Reverse charge/);
    expect(note?.note).toMatch(/2006\/112\/EC/);
    expect(note?.note).toMatch(/12\. stav 4/);
  });

  it('foreign notes say "outside the scope / place of supply abroad" in Serbian and English, never "exempt"', () => {
    for (const note of [DEFAULT_REVERSE_CHARGE_NOTE, DEFAULT_FOREIGN_B2B_NOTE]) {
      expect(note).toContain('nije predmet oporezivanja PDV-om u Republici Srbiji');
      expect(note).toContain('mesto prometa usluge je u inostranstvu (član 12. stav 4. ZPDV)');
      expect(note).toContain('Not subject to Serbian VAT – place of supply is abroad (Art. 12(4) Serbian VAT Law)');
      expect(note).not.toMatch(/oslobođen|exempt/i);
    }
  });

  it('resolveInvoiceTaxNote returns the non-EU default for CH/GB/XI buyers', () => {
    expect(resolveInvoiceTaxNote({ vatId: 'CHE123456789' }, enabled)?.kind).toBe('foreign_b2b');
    expect(resolveInvoiceTaxNote({ vatId: 'XI123456789' }, enabled)?.kind).toBe('foreign_b2b');
    const gb = resolveInvoiceTaxNote({ vatId: 'GB123456789' }, enabled);
    expect(gb?.note).toBe(DEFAULT_FOREIGN_B2B_NOTE);
    expect(gb?.note).not.toMatch(/2006\/112/);
  });

  it('resolveInvoiceTaxNote uses env overrides and can be disabled', () => {
    const custom = { reverseChargeEnabled: true, reverseChargeNote: 'Custom EU text', foreignB2bNote: 'Custom export text' };
    expect(resolveInvoiceTaxNote({ vatId: 'FR12345678901' }, custom)?.note).toBe('Custom EU text');
    expect(resolveInvoiceTaxNote({ vatId: 'NO123456789MVA' }, custom)?.note).toBe('Custom export text');
    expect(resolveInvoiceTaxNote({ vatId: 'DE123456789' }, { ...enabled, reverseChargeEnabled: false })).toBeNull();
    expect(resolveInvoiceTaxNote({ vatId: 'RS101234567' }, enabled)).toBeNull();
  });

  it('buyerFromPaymentMetadata maps checkout metadata and ignores empty values', () => {
    expect(
      buyerFromPaymentMetadata({ buyerCompany: ' Acme GmbH ', buyerVatId: 'DE123456789', buyerBillingAddress: '' }),
    ).toEqual({ company: 'Acme GmbH', vatId: 'DE123456789', billingAddress: undefined });
    expect(buyerFromPaymentMetadata({ planSlug: 'pro' })).toBeUndefined();
    expect(buyerFromPaymentMetadata({ buyerVatId: 42 })).toBeUndefined();
    expect(buyerFromPaymentMetadata(null)).toBeUndefined();
  });

  it('buyerDetailLines lists company, VAT id and address', () => {
    expect(buyerDetailLines({ company: 'Acme GmbH', vatId: 'DE123456789', billingAddress: 'Berlin' })).toEqual([
      'Company: Acme GmbH',
      'VAT ID: DE123456789',
      'Address: Berlin',
    ]);
    expect(buyerDetailLines(undefined)).toEqual([]);
  });

  it('buyerFromPaymentMetadata reads the ISO buyerCountry from B2B checkout', () => {
    expect(buyerFromPaymentMetadata({ buyerCompany: 'Acme Inc', buyerCountry: 'us' })).toEqual({
      company: 'Acme Inc',
      vatId: undefined,
      billingAddress: undefined,
      country: 'US',
    });
    expect(buyerFromPaymentMetadata({ buyerCountry: 'GR' })).toEqual(expect.objectContaining({ country: 'GR' }));
    expect(buyerFromPaymentMetadata({ buyerCompany: 'Acme', buyerCountry: 'Germany' })).not.toHaveProperty('country');
  });

  it('country names: Serbian / English with the code, bare code when unknown', () => {
    expect(countryNameSrEn('DE')).toBe('Nemačka / Germany (DE)');
    expect(countryNameSrEn('rs')).toBe('Srbija / Serbia (RS)');
    expect(countryNameEn('DE')).toBe('Germany (DE)');
    expect(countryNameEn('EL')).toBe('EL');
    expect(countryNameSrEn(undefined)).toBeUndefined();
    expect(countryNameSrEn('DEU')).toBeUndefined();
  });

  it('buyerDetailLines and the PDF buyer card show the buyer country', () => {
    const buyer = { company: 'Acme GmbH', vatId: 'DE123456789', billingAddress: 'Berlin', country: 'DE' };
    expect(buyerDetailLines(buyer)).toContain('Country: Germany (DE)');
    const party = buyerParty('Anna', 'anna@acme.de', buyer);
    const labels = party.rows.map((r) => r.label.sr);
    expect(labels).toEqual(['Kontakt', 'Adresa', 'Država', 'PIB / PDV broj', 'E-pošta']);
    expect(party.rows[2].value).toBe('Nemačka / Germany (DE)');
    expect(buyerParty('Anna', 'anna@acme.de', { company: 'Old GmbH' }).rows.map((r) => r.label.sr)).not.toContain('Država');
  });
});

describe('invoice documents with buyer + tax note', () => {
  it('pdfSafeText transliterates glyphs missing from the PDF standard font', () => {
    expect(pdfSafeText('članom Đorđe Ćuprija čačak')).toBe('clanom Djordje Cuprija cacak');
    expect(pdfSafeText('Šabac Žabalj')).toBe('Šabac Žabalj');
  });

  it('seller block includes PIB and the registration number (MB)', () => {
    const seller = sellerParty(
      { companyLegalName: 'Omni Group DOO', companyTaxId: '112233445', companyRegistrationNumber: '21765432' },
      'Omni Group Tech',
    );
    expect(seller.name).toBe('Omni Group DOO');
    expect(seller.rows.map((r) => `${r.label.sr}: ${r.value}`)).toEqual(['PIB: 112233445', 'Matični broj: 21765432']);
  });

  it('PDF generators accept buyer, bank and tax note', async () => {
    const buyer = { company: 'Acme GmbH', vatId: 'DE123456789', billingAddress: 'Hauptstr. 1, Berlin' };
    const paid = await generateInvoicePdfBuffer({
      invoiceNumber: 'INV-202612-0001',
      brandName: 'Omni Group',
      toName: 'Anna',
      toEmail: 'anna@acme.de',
      planName: 'Setup Quick',
      billingCycle: 'one_time',
      amount: 299,
      total: 299,
      currency: 'EUR',
      lineItems: [{ description: 'Setup Quick', amount: 299, quantity: 1 }],
      purchasedAt: '2026-12-10T12:00:00.000Z',
      issuer: { companyLegalName: 'Omni Group DOO', companyTaxId: '112233445', companyRegistrationNumber: '21765432' },
      bank: { accountName: 'Omni Group DOO', iban: 'RS35000000000000000000', swift: 'TESTRSBG' },
      buyer,
      taxNote: DEFAULT_REVERSE_CHARGE_NOTE,
    });
    const proforma = await generateProformaPdfBuffer({
      proformaNumber: 'PRO-REF-202612',
      brandName: 'Omni Group',
      toName: 'Anna',
      toEmail: 'anna@acme.de',
      planName: 'Setup Quick',
      billingCycle: 'one_time',
      amount: 299,
      currency: 'EUR',
      reference: 'ATINA-REF',
      instructions: { iban: 'RS35000000000000000000', accountName: 'Omni Group DOO' },
      issueDate: '2026-12-10T12:00:00.000Z',
      buyer,
      taxNote: DEFAULT_REVERSE_CHARGE_NOTE,
    });
    expect(paid.subarray(0, 4).toString('ascii')).toBe('%PDF');
    expect(proforma.subarray(0, 4).toString('ascii')).toBe('%PDF');
  });

  it('taxNoteBox renders escaped text and nothing for empty notes', () => {
    expect(taxNoteBox('A <b> note')).toContain('A &lt;b&gt; note');
    expect(taxNoteBox('')).toBe('');
    expect(taxNoteBox(undefined)).toBe('');
  });

  it('proforma email shows buyer VAT ID, MB and the note', () => {
    const { html, text } = renderManualCheckoutInvoiceEmail({
      brand: { name: 'Omni Group', url: 'https://omnigroup.io' },
      toName: 'Anna',
      toEmail: 'anna@acme.de',
      planName: 'Setup Quick',
      planSlug: 'setup-quick',
      billingCycle: 'one_time',
      amount: 299,
      currency: 'EUR',
      reference: 'ATINA-REF',
      proformaNumber: 'PRO-REF-202612',
      instructions: { iban: 'RS35', accountName: 'Omni', swift: 'TESTRSBG', companyRegistrationNumber: '21765432' },
      issueDate: '2026-12-10T12:00:00.000Z',
      buyer: { company: 'Acme GmbH', vatId: 'DE123456789' },
      taxNote: 'Reverse charge test',
    });
    expect(html).toContain('VAT ID: DE123456789');
    expect(html).toContain('Company: Acme GmbH');
    expect(html).toContain('Reg. no. / MB');
    expect(html).toContain('Reverse charge test');
    expect(text).toContain('SWIFT/BIC: TESTRSBG');
    expect(text).toContain('VAT note: Reverse charge test');
  });

  it('paid invoice email without a buyer has no tax note or buyer lines', () => {
    const { html } = renderPaidInvoiceEmail({
      brand: { name: 'Omni Group', url: 'https://omnigroup.io' },
      toName: 'Petar',
      toEmail: 'petar@test.rs',
      invoiceNumber: 'INV-1',
      planName: 'Pro',
      planSlug: 'pro',
      billingCycle: 'monthly',
      amount: 49,
      total: 49,
      currency: 'EUR',
      lineItems: [{ description: 'Pro', amount: 49, quantity: 1 }],
      periodStart: '2026-12-01T00:00:00.000Z',
      periodEnd: '2027-01-01T00:00:00.000Z',
      purchasedAt: '2026-12-01T00:00:00.000Z',
      billingUrl: 'https://omnigroup.io/dashboard/billing',
    });
    expect(html).not.toContain('VAT note');
    expect(html).not.toContain('VAT ID:');
  });
});
