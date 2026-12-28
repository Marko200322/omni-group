import {
  buyerDetailLines,
  buyerFromPaymentMetadata,
  countryNameEn,
  countryNameSrEn,
  DEFAULT_DOMESTIC_NOT_IN_VAT_NOTE,
  DEFAULT_FOREIGN_B2B_NOTE,
  DEFAULT_REVERSE_CHARGE_NOTE,
  DEFAULT_SEF_NOTE,
  DEFAULT_UK_REVERSE_CHARGE_NOTE,
  defaultDomesticInVatNote,
  invoiceBuyerCountry,
  invoiceTaxSummary,
  isForeignBusinessBuyer,
  normalizedEuVatId,
  resolveInvoiceTaxNote,
  RSD_CONVERSION_NOTE,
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

  it('isForeignBusinessBuyer: buyer country other than RS (VAT prefix only for pre-checkout orders)', () => {
    expect(isForeignBusinessBuyer({ vatId: 'ATU12345678' })).toBe(true);
    expect(isForeignBusinessBuyer({ vatId: 'GB123456789' })).toBe(true);
    expect(isForeignBusinessBuyer({ company: 'Acme Inc', country: 'US' })).toBe(true);
    expect(isForeignBusinessBuyer({ vatId: 'RS101234567' })).toBe(false);
    expect(isForeignBusinessBuyer({ vatId: '101234567', country: 'RS' })).toBe(false);
    expect(isForeignBusinessBuyer({ vatId: '101234567' })).toBe(false);
    expect(isForeignBusinessBuyer({ company: 'Acme GmbH', billingAddress: 'Berlin, Germany' })).toBe(false);
    expect(isForeignBusinessBuyer(undefined)).toBe(false);
  });

  it('invoiceBuyerCountry prefers the checkout country over the VAT prefix', () => {
    expect(invoiceBuyerCountry({ country: 'AT', vatId: 'DE123456789' })).toBe('AT');
    expect(invoiceBuyerCountry({ vatId: 'EL094259216' })).toBe('GR');
    expect(invoiceBuyerCountry({ vatId: 'XI123456789' })).toBe('GB');
    expect(invoiceBuyerCountry({ vatId: 'CHE-123.456.789' })).toBe('CH');
    expect(invoiceBuyerCountry({ vatId: '101234567' })).toBeNull();
    expect(invoiceBuyerCountry(null)).toBeNull();
  });

  it('normalizedEuVatId accepts the country format with or without prefix and rejects mismatches', () => {
    expect(normalizedEuVatId('DE', 'de 123.456.789')).toBe('DE123456789');
    expect(normalizedEuVatId('DE', '123456789')).toBe('DE123456789');
    expect(normalizedEuVatId('GR', '094259216')).toBe('EL094259216');
    expect(normalizedEuVatId('DE', 'ATU12345678')).toBeNull();
    expect(normalizedEuVatId('DE', '12345')).toBeNull();
    expect(normalizedEuVatId('DE', '')).toBeNull();
    expect(normalizedEuVatId('US', '123456789')).toBeNull();
  });

  it('foreign notes say "outside the scope / place of supply abroad" in Serbian and English, never "exempt"', () => {
    for (const note of [DEFAULT_REVERSE_CHARGE_NOTE, DEFAULT_FOREIGN_B2B_NOTE, DEFAULT_UK_REVERSE_CHARGE_NOTE]) {
      expect(note).toContain('nije predmet oporezivanja PDV-om u Republici Srbiji');
      expect(note).toContain('mesto prometa usluge je u inostranstvu (član 12. stav 4. ZPDV)');
      expect(note).toMatch(/(Not subject to|Outside the scope of) Serbian VAT – place of supply is abroad \(Art\. 12\(4\) Serbian VAT Law\)/);
      expect(note).not.toMatch(/oslobođen|exempt/i);
    }
  });

  it('resolveInvoiceTaxNote uses env overrides; the kill switch turns off foreign notes only', () => {
    const custom = {
      ...enabled,
      reverseChargeNote: 'Custom EU text',
      foreignB2bNote: 'Custom export text',
      ukReverseChargeNote: 'Custom UK text',
    };
    expect(resolveInvoiceTaxNote({ vatId: 'FR12345678901', country: 'FR' }, custom)?.note).toBe('Custom EU text');
    expect(resolveInvoiceTaxNote({ vatId: 'NO123456789MVA', country: 'NO' }, custom)?.note).toBe('Custom export text');
    expect(resolveInvoiceTaxNote({ vatId: 'GB123456789', country: 'GB' }, custom)?.note).toBe('Custom UK text');
    const off = { ...enabled, reverseChargeEnabled: false, vatStatus: 'not_in_vat_system' };
    expect(resolveInvoiceTaxNote({ vatId: 'DE123456789', country: 'DE' }, off)).toBeNull();
    expect(resolveInvoiceTaxNote({ country: 'US' }, off)).toBeNull();
    expect(resolveInvoiceTaxNote({ vatId: '101234567', country: 'RS' }, off)?.kind).toBe('domestic');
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

describe('tax treatment per buyer country', () => {
  const notInVat = { ...enabled, vatStatus: 'not_in_vat_system' };
  const inVat = { ...enabled, vatStatus: 'in_vat_system' };
  const rs = { company: 'Čačak Digital DOO', vatId: '109876543', country: 'RS' };

  it('DE (EU) business with a valid VAT id: reverse charge in SR + EN, quoting the buyer VAT id', () => {
    const t = resolveInvoiceTaxNote({ company: 'Acme GmbH', vatId: 'de 123 456 789', country: 'DE' }, enabled);
    expect(t).toEqual(
      expect.objectContaining({ kind: 'eu_reverse_charge', buyerCountry: 'DE', buyerVatId: 'DE123456789', vatRate: 0 }),
    );
    expect(t?.note.startsWith(DEFAULT_REVERSE_CHARGE_NOTE)).toBe(true);
    expect(t?.note).toContain('PDV obračunava primalac usluge');
    expect(t?.note).toContain('Reverse charge: VAT to be accounted for by the recipient (Art. 196 Council Directive 2006/112/EC)');
    expect(t?.note).toContain('PDV broj primaoca / Customer VAT ID: DE123456789.');
  });

  it('GR buyer: Greek VAT ids use the EL prefix', () => {
    const t = resolveInvoiceTaxNote({ vatId: '094259216', country: 'GR' }, enabled);
    expect(t?.kind).toBe('eu_reverse_charge');
    expect(t?.buyerVatId).toBe('EL094259216');
  });

  it('EU buyer without a valid VAT id gets the export wording, never reverse charge', () => {
    expect(resolveInvoiceTaxNote({ country: 'FR' }, enabled)).toEqual(
      expect.objectContaining({ kind: 'foreign_b2b', note: DEFAULT_FOREIGN_B2B_NOTE, buyerCountry: 'FR' }),
    );
    expect(resolveInvoiceTaxNote({ country: 'DE', vatId: 'ATU12345678' }, enabled)?.kind).toBe('foreign_b2b');
  });

  it('UK (GB) business: outside the scope of Serbian VAT + UK reverse charge (VAT Act 1994 s. 8)', () => {
    const t = resolveInvoiceTaxNote({ company: 'Northbridge Ltd', vatId: 'GB 123 456 789', country: 'GB' }, enabled);
    expect(t).toEqual(expect.objectContaining({ kind: 'uk_reverse_charge', buyerCountry: 'GB', buyerVatId: 'GB123456789', vatRate: 0 }));
    expect(t?.note).toContain('Outside the scope of Serbian VAT');
    expect(t?.note).toContain('UK reverse charge: the customer accounts for any UK VAT due (section 8 VAT Act 1994)');
    expect(t?.note).toContain('PDV u Ujedinjenom Kraljevstvu obračunava primalac usluge');
    expect(t?.note).not.toMatch(/2006\/112/);
    const noVat = resolveInvoiceTaxNote({ company: 'Small Ltd', country: 'GB' }, enabled);
    expect(noVat?.note).toBe(DEFAULT_UK_REVERSE_CHARGE_NOTE);
    expect(resolveInvoiceTaxNote({ vatId: 'XI123456789' }, enabled)?.kind).toBe('uk_reverse_charge');
  });

  it('US and other non-EU buyers: export of services, place of supply abroad (čl. 12 st. 4 ZPDV)', () => {
    for (const buyer of [
      { company: 'Lakeshore Labs Inc.', vatId: '12-3456789', country: 'US' },
      { company: 'Acme Inc.', country: 'US' },
      { vatId: 'CHE123456789MWST', country: 'CH' },
      { company: 'Tokyo KK', country: 'JP' },
      { vatId: 'NO123456789MVA' },
    ]) {
      const t = resolveInvoiceTaxNote(buyer, enabled);
      expect(t).toEqual(expect.objectContaining({ kind: 'foreign_b2b', note: DEFAULT_FOREIGN_B2B_NOTE, vatRate: 0 }));
      expect(t?.buyerVatId).toBeUndefined();
    }
  });

  it('RS buyer, seller outside the VAT system: no VAT charged (čl. 33 ZPDV), no SEF line', () => {
    const t = resolveInvoiceTaxNote(rs, notInVat);
    expect(t).toEqual({
      kind: 'domestic',
      note: DEFAULT_DOMESTIC_NOT_IN_VAT_NOTE,
      buyerCountry: 'RS',
      vatRate: 0,
      sellerVatStatus: 'not_in_vat_system',
    });
    expect(resolveInvoiceTaxNote(rs, { ...enabled, vatStatusNote: 'NOT_IN_VAT_SYSTEM' })?.sellerVatStatus).toBe('not_in_vat_system');
  });

  it('RS buyer, seller in the VAT system: 20% VAT included and the SEF line', () => {
    const t = resolveInvoiceTaxNote(rs, inVat);
    expect(t).toEqual({
      kind: 'domestic',
      note: defaultDomesticInVatNote(20),
      buyerCountry: 'RS',
      vatRate: 20,
      sellerVatStatus: 'in_vat_system',
      sefNote: DEFAULT_SEF_NOTE,
    });
    expect(t?.note).toContain('PDV obračunat po stopi od 20% (član 23. ZPDV)');
    expect(resolveInvoiceTaxNote(rs, { ...inVat, domesticVatRate: 10 })?.vatRate).toBe(10);
    expect(resolveInvoiceTaxNote(rs, { ...inVat, domesticVatRate: 0 })?.vatRate).toBe(20);
    expect(resolveInvoiceTaxNote(rs, { ...inVat, sefNote: 'off' })?.sefNote).toBeUndefined();
    expect(resolveInvoiceTaxNote(rs, { ...inVat, domesticNote: 'Custom RS text' })?.note).toBe('Custom RS text');
  });

  it('RS buyer while the seller VAT status is unknown: no VAT, no VAT claim, unless SEF text is configured', () => {
    expect(resolveInvoiceTaxNote(rs, enabled)).toEqual({
      kind: 'domestic',
      note: '',
      buyerCountry: 'RS',
      vatRate: 0,
      sellerVatStatus: 'unknown',
    });
    expect(resolveInvoiceTaxNote(rs, { ...enabled, vatStatusNote: 'Obveznik PDV-a od 01.03.2027.' })?.sellerVatStatus).toBe('unknown');
    expect(resolveInvoiceTaxNote(rs, { ...enabled, sefNote: 'E-faktura u SEF-u.' })?.sefNote).toBe('E-faktura u SEF-u.');
  });

  it('pre-checkout orders: RS-prefixed PIB is domestic, a bare PIB without country stays untreated', () => {
    expect(resolveInvoiceTaxNote({ vatId: 'RS101234567' }, notInVat)?.kind).toBe('domestic');
    expect(resolveInvoiceTaxNote({ vatId: '101234567' }, notInVat)).toBeNull();
    expect(resolveInvoiceTaxNote({ company: 'Acme' }, notInVat)).toBeNull();
  });

  it('invoiceTaxSummary splits VAT out of the amount paid (preračunata stopa) only for RS in the VAT system', () => {
    const domestic = resolveInvoiceTaxNote(rs, inVat);
    const s = invoiceTaxSummary(domestic, { total: 549, currency: 'EUR', kind: 'invoice' });
    expect(s).toEqual(expect.objectContaining({ total: 549, vatRate: 20, vatAmount: 91.5, subtotal: 457.5 }));
    expect(s.subtotal + s.vatAmount).toBe(549);
    const odd = invoiceTaxSummary(domestic, { total: 99.99, currency: 'EUR', kind: 'invoice' });
    expect(odd.vatAmount).toBe(16.67);
    expect(odd.subtotal).toBe(83.32);

    const foreign = invoiceTaxSummary(resolveInvoiceTaxNote({ country: 'US' }, enabled), { total: 549, currency: 'EUR', kind: 'invoice' });
    expect(foreign).toEqual({ subtotal: 549, vatRate: 0, vatAmount: 0, total: 549, extraNotes: [] });
    expect(invoiceTaxSummary(null, { total: 10, currency: 'EUR', kind: 'proforma' }).extraNotes).toEqual([]);
  });

  it('invoiceTaxSummary: SEF line on final invoices only, RSD clause or RSD equivalent for non-RSD documents', () => {
    const domestic = resolveInvoiceTaxNote(rs, inVat);
    expect(invoiceTaxSummary(domestic, { total: 549, currency: 'EUR', kind: 'invoice' }).extraNotes).toEqual([
      DEFAULT_SEF_NOTE,
      RSD_CONVERSION_NOTE,
    ]);
    expect(invoiceTaxSummary(domestic, { total: 549, currency: 'EUR', kind: 'proforma' }).extraNotes).toEqual([RSD_CONVERSION_NOTE]);
    expect(invoiceTaxSummary(domestic, { total: 64000, currency: 'rsd', kind: 'invoice' }).extraNotes).toEqual([DEFAULT_SEF_NOTE]);

    const withRate = invoiceTaxSummary(domestic, {
      total: 549,
      currency: 'EUR',
      kind: 'invoice',
      rsdRate: { rate: 117.15, date: '2027-02-07' },
    });
    expect(withRate.rsd).toEqual({ rate: 117.15, date: '2027-02-07', subtotal: 53596.13, vatAmount: 10719.23, total: 64315.35 });
    expect(withRate.extraNotes[1]).toBe(
      'Srednji kurs NBS na dan 2027-02-07: 1 EUR = 117.1500 RSD. / NBS middle rate on 2027-02-07: 1 EUR = 117.1500 RSD.',
    );
    expect(invoiceTaxSummary(domestic, { total: 1, currency: 'EUR', kind: 'proforma', rsdRate: { rate: 0 } }).rsd).toBeUndefined();
    expect(
      invoiceTaxSummary(resolveInvoiceTaxNote({ country: 'DE', vatId: 'DE123456789' }, enabled), {
        total: 549,
        currency: 'EUR',
        kind: 'invoice',
        rsdRate: { rate: 117.15 },
      }).rsd,
    ).toBeUndefined();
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
