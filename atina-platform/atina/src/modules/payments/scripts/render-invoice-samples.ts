/**
 * Render sample proforma + invoice PDFs, one pair per buyer-country tax case (DE, UK, US, RS), with
 * placeholder company data, for design and accountant review: `npm run invoice:samples -- <outDir>`
 * (default ./invoice-samples).
 */
import fs from 'fs';
import path from 'path';
import { DEFAULT_BRAND_NAME } from '../../../config/launch-env';
import {
  resolveInvoiceTaxNote,
  type InvoiceBuyer,
  type InvoiceTaxNoteConfig,
  type RsdExchangeRate,
} from '../lib/invoice-tax-notes';
import { resolveSellerVatStatusNote } from '../lib/invoice-legal-notes';
import { buildProformaNumber } from '../service/payment-notifications.service';
import { generateInvoicePdfBuffer, generateProformaPdfBuffer } from '../service/invoice-pdf.service';

const baseTaxConfig: InvoiceTaxNoteConfig = {
  reverseChargeEnabled: true,
  reverseChargeNote: '',
  foreignB2bNote: '',
  vatStatus: 'not_in_vat_system',
};

const company = {
  companyLegalName: 'Omni Group Tech DOO Beograd',
  companyTaxId: '112233445',
  companyRegistrationNumber: '21765432',
  companyAddress: 'Knez Mihailova 1, 11000 Beograd, Srbija',
};
const bank = {
  accountName: 'Omni Group Tech DOO Beograd',
  iban: 'RS35 0000 0000 0000 0000 00',
  bankName: 'Sample Bank a.d. Beograd',
  swift: 'SMPLRSBG',
};
const shared = {
  brandName: DEFAULT_BRAND_NAME,
  website: 'https://omnigrouptech.com',
  supportEmail: 'hello@omnigrouptech.com',
};

type Sample = {
  key: string;
  toName: string;
  toEmail: string;
  buyer: InvoiceBuyer;
  taxConfig?: Partial<InvoiceTaxNoteConfig>;
  /** Placeholder NBS rate: production has no rate source yet and prints the RSD clause instead. */
  rsdExchangeRate?: RsdExchangeRate;
};

const samples: Sample[] = [
  {
    key: 'de-buyer',
    toName: 'Jürgen Müller',
    toEmail: 'juergen@mueller-soehne.de',
    buyer: { company: 'Müller & Söhne GmbH', vatId: 'DE123456789', billingAddress: 'Große Straße 5, 80331 München', country: 'DE' },
  },
  {
    key: 'uk-buyer',
    toName: 'Olivia Bennett',
    toEmail: 'olivia@northbridge-digital.co.uk',
    buyer: { company: 'Northbridge Digital Ltd', vatId: 'GB123456789', billingAddress: '10 King Street, Manchester M2 6AG', country: 'GB' },
  },
  {
    key: 'us-buyer',
    toName: 'Michael Carter',
    toEmail: 'michael@lakeshore-labs.com',
    buyer: { company: 'Lakeshore Labs Inc.', vatId: '12-3456789', billingAddress: '200 N Michigan Ave, Chicago, IL 60601', country: 'US' },
  },
  {
    key: 'rs-buyer',
    toName: 'Đorđe Ćirić',
    toEmail: 'djordje@cacak-digital.rs',
    buyer: { company: 'Čačak Digital DOO', vatId: '109876543', billingAddress: 'Bulevar oslobođenja 12, 21000 Novi Sad', country: 'RS' },
  },
  {
    key: 'rs-buyer-in-vat-system',
    toName: 'Đorđe Ćirić',
    toEmail: 'djordje@cacak-digital.rs',
    buyer: { company: 'Čačak Digital DOO', vatId: '109876543', billingAddress: 'Bulevar oslobođenja 12, 21000 Novi Sad', country: 'RS' },
    taxConfig: { vatStatus: 'in_vat_system' },
    rsdExchangeRate: { rate: 117.15, date: '2027-02-07' },
  },
];

async function main(): Promise<void> {
  const outDir = path.resolve(process.argv[2] ?? 'invoice-samples');
  fs.mkdirSync(outDir, { recursive: true });
  const issued = new Date('2027-02-05T10:30:00.000Z');

  for (const s of samples) {
    const taxConfig = { ...baseTaxConfig, ...s.taxConfig };
    const taxTreatment = resolveInvoiceTaxNote(s.buyer, taxConfig);
    const vatStatusNote = resolveSellerVatStatusNote('', taxConfig.vatStatus ?? '');
    const reference = 'OMNI-1A2B3C4D-1770287400000';
    const proforma = await generateProformaPdfBuffer({
      ...shared,
      vatStatusNote,
      proformaNumber: buildProformaNumber(reference, issued),
      toName: s.toName,
      toEmail: s.toEmail,
      planName: 'Website Pro — business website',
      billingCycle: 'one_time',
      amount: 549,
      currency: 'EUR',
      reference,
      instructions: {
        ...company,
        ...bank,
        note: 'Include the payment reference in the transfer description. Your order is activated after we confirm the payment (usually within 24h).',
      },
      issueDate: issued.toISOString(),
      buyer: s.buyer,
      taxTreatment,
      rsdExchangeRate: s.rsdExchangeRate,
    });
    fs.writeFileSync(path.join(outDir, `proforma-${s.key}.pdf`), proforma);

    const invoice = await generateInvoicePdfBuffer({
      ...shared,
      vatStatusNote,
      invoiceNumber: 'INV-202702-0001',
      toName: s.toName,
      toEmail: s.toEmail,
      planName: 'Pro',
      billingCycle: 'monthly',
      amount: 549,
      total: 549,
      currency: 'EUR',
      lineItems: [
        { description: 'Pro plan — hosting & support (monthly)', amount: 49.5, quantity: 2 },
        { description: 'Website Pro — business website (one-time)', amount: 450, quantity: 1 },
      ],
      periodStart: '2027-02-07T00:00:00.000Z',
      periodEnd: '2027-04-07T00:00:00.000Z',
      purchasedAt: '2027-02-07T09:15:00.000Z',
      paymentReference: reference,
      issuer: { ...company, accountName: bank.accountName },
      bank,
      buyer: s.buyer,
      taxTreatment,
      rsdExchangeRate: s.rsdExchangeRate,
    });
    fs.writeFileSync(path.join(outDir, `invoice-${s.key}.pdf`), invoice);
  }
  process.stdout.write(`Wrote samples to ${outDir}\n`);
}

void main();
