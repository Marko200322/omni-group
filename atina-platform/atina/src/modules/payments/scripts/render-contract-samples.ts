/**
 * Render sample contract PDFs in the invoice layout, with placeholder company data, for owner and
 * lawyer review: `npm run contract:samples -- <outDir>` (default ./contract-samples).
 */
import fs from 'fs';
import path from 'path';
import { DEFAULT_BRAND_NAME } from '../../../config/launch-env';
import { B2B_TERMS_VERSION } from '../lib/b2b-buyer';
import { resolveInvoiceTaxNote, type InvoiceBuyer, type InvoiceTaxNoteConfig } from '../lib/invoice-tax-notes';
import { resolveSellerVatStatusNote } from '../lib/invoice-legal-notes';
import type { ContractTemplateContext } from '../lib/contract-templates';
import { buildProformaNumber } from '../service/payment-notifications.service';
import { generateContractPdfBuffer, type ContractPdfInput } from '../service/contract-pdf.service';

const taxConfig: InvoiceTaxNoteConfig = {
  reverseChargeEnabled: true,
  reverseChargeNote: '',
  foreignB2bNote: '',
  vatStatus: 'not_in_vat_system',
};

const issuer = {
  companyLegalName: 'Omni Group Tech DOO Beograd',
  companyTaxId: '112233445',
  companyRegistrationNumber: '21765432',
  companyAddress: 'Knez Mihailova 1, 11000 Beograd, Srbija',
  accountName: 'Omni Group Tech DOO Beograd',
};
const bank = {
  accountName: 'Omni Group Tech DOO Beograd',
  iban: 'RS35 0000 0000 0000 0000 00',
  bankName: 'Sample Bank a.d. Beograd',
  swift: 'SMPLRSBG',
};
const site = 'https://omnigrouptech.com';
const templateBase: Omit<ContractTemplateContext, 'billing'> = {
  termsVersion: B2B_TERMS_VERSION,
  termsUrl: `${site}/legal/terms`,
  refundUrl: `${site}/legal/refund`,
  privacyUrl: `${site}/legal/privacy`,
};

const de: InvoiceBuyer = { company: 'Müller & Söhne GmbH', vatId: 'DE123456789', billingAddress: 'Große Straße 5, 80331 München', country: 'DE' };
const rs: InvoiceBuyer = { company: 'Čačak Digital DOO', vatId: '109876543', billingAddress: 'Bulevar oslobođenja 12, 21000 Novi Sad', country: 'RS' };
const uk: InvoiceBuyer = { company: 'Northbridge Digital Ltd', vatId: 'GB123456789', billingAddress: '10 King Street, Manchester M2 6AG', country: 'GB' };

const issued = new Date('2027-02-05T10:30:00.000Z');
const reference = 'OMNI-1A2B3C4D-1770287400000';
const shared = { brandName: DEFAULT_BRAND_NAME, website: site, supportEmail: 'hello@omnigrouptech.com', issuer, bank, vatStatusNote: resolveSellerVatStatusNote('', 'not_in_vat_system') };

const samples: Array<{ file: string; input: ContractPdfInput }> = [
  {
    file: 'order-form-package-de-buyer.pdf',
    input: {
      ...shared,
      kind: 'order_form',
      number: 'ORD-202702-1A2B3C4D',
      issueDate: issued.toISOString(),
      toName: 'Jürgen Müller',
      toEmail: 'juergen@mueller-soehne.de',
      buyer: de,
      currency: 'EUR',
      items: [{ description: 'Business website (manufacturing)', billingCycle: 'one_time', quantity: 1, unitPrice: 1488 }],
      orderReference: reference,
      taxTreatment: resolveInvoiceTaxNote(de, taxConfig),
      template: { ...templateBase, billing: 'one_time', proformaNumber: buildProformaNumber(reference, issued) },
      acceptance: {
        acceptedAt: '2027-02-05T10:29:41.000Z',
        acceptedBy: 'Jürgen Müller',
        email: 'juergen@mueller-soehne.de',
        ip: '203.0.113.24',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 Safari/605.1.15',
        method: { sr: 'Elektronsko prihvatanje (klik) u portalu', en: 'Click acceptance in the portal' },
        documentSha256: '3f1c9a7e5b2d48c0a6e1f9b3d7c5a2e8f0b4d6c8a1e3f5b7d9c2a4e6f8b0d1c3',
      },
    },
  },
  {
    file: 'order-form-saas-retainer-rs-buyer.pdf',
    input: {
      ...shared,
      kind: 'order_form',
      number: 'ORD-202702-5E6F7A8B',
      issueDate: issued.toISOString(),
      toName: 'Đorđe Ćirić',
      toEmail: 'djordje@cacak-digital.rs',
      buyer: rs,
      currency: 'EUR',
      items: [
        { description: 'Growth plan — platform (Pro)', billingCycle: 'monthly', quantity: 1, unitPrice: 149 },
        // Expert packages for an RS company use the 0.45 country index (country-pricing.ts); SaaS and the Care plan do not.
        { description: 'Care plan (Care Plus)', billingCycle: 'monthly', quantity: 1, unitPrice: 450 },
        { description: 'Full onboarding — CRM migration, automations, training', billingCycle: 'one_time', quantity: 1, unitPrice: 716 },
      ],
      orderReference: 'OMNI-5E6F7A8B-1770287400000',
      taxTreatment: resolveInvoiceTaxNote(rs, taxConfig),
      template: { ...templateBase, billing: 'monthly', proformaNumber: buildProformaNumber('OMNI-5E6F7A8B-1770287400000', issued) },
      acceptance: {
        acceptedAt: '2027-02-05T10:27:03.000Z',
        acceptedBy: 'Đorđe Ćirić',
        email: 'djordje@cacak-digital.rs',
        ip: '198.51.100.7',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/132.0 Safari/537.36',
        method: { sr: 'Napredni elektronski potpis (Yousign)', en: 'Advanced electronic signature (Yousign)' },
        documentSha256: '9a4e2c7b1d5f8e3a6c0b9d2e4f7a1c5b8d3e6f9a2c4b7d0e1f3a5c8b6d9e2f4a',
      },
    },
  },
  {
    file: 'enterprise-services-agreement-uk-buyer.pdf',
    input: {
      ...shared,
      kind: 'enterprise_agreement',
      number: 'MSA-2027-0001',
      issueDate: issued.toISOString(),
      toName: 'Olivia Bennett',
      toEmail: 'olivia@northbridge-digital.co.uk',
      buyer: uk,
      currency: 'EUR',
      items: [
        { description: 'Partner plan — platform, white-label, 25 users', billingCycle: 'yearly', quantity: 1, unitPrice: 4790 },
        { description: 'Custom integration — ERP + CRM connector (SOW milestone 1)', billingCycle: 'one_time', quantity: 1, unitPrice: 3480 },
        { description: 'Dedicated support retainer', billingCycle: 'monthly', quantity: 12, unitPrice: 590 },
      ],
      orderReference: 'OMNI-9C0D1E2F-1770287400000',
      taxTreatment: resolveInvoiceTaxNote(uk, taxConfig),
      template: {
        ...templateBase,
        billing: 'yearly',
        enterprise: {
          termMonths: 12,
          noticeDays: 60,
          responseHoursCritical: 4,
          availabilityPercent: '99,5',
          creditCapPercent: 25,
          liabilityCapMonths: 12,
          acceptanceDays: 10,
          paymentDays: 15,
        },
      },
    },
  },
  {
    file: 'partner-agreement-white-label-rs-agency.pdf',
    input: {
      ...shared,
      kind: 'partner_agreement',
      number: 'PRT-2027-0007',
      issueDate: issued.toISOString(),
      toName: 'Milica Jovanović',
      toEmail: 'milica@agencija-xyz.rs',
      buyer: { company: 'Agencija XYZ DOO', vatId: '108765432', billingAddress: 'Nemanjina 4, 11000 Beograd', country: 'RS' },
      currency: 'EUR',
      items: [],
      partner: { code: 'partner:agencija-xyz', iban: 'RS35 1600 0000 0000 0000 00' },
      template: {
        ...templateBase,
        billing: 'one_time',
        partner: { commissionPercent: 25, laterRetainerPercent: 0, payoutDays: 14, noticeDays: 14, liabilityCapMonths: 3, whiteLabel: true },
      },
    },
  },
];

async function main(): Promise<void> {
  const outDir = path.resolve(process.argv[2] ?? 'contract-samples');
  fs.mkdirSync(outDir, { recursive: true });
  for (const s of samples) {
    fs.writeFileSync(path.join(outDir, s.file), await generateContractPdfBuffer(s.input));
  }
  process.stdout.write(`Wrote ${samples.length} contract samples to ${outDir}\n`);
}

void main();
