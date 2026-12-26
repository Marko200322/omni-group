import { config } from '../../../config';
import { formatBillingCycleSr, formatDateSr, isBankTransferMethod, type InvoiceLineItem } from '../templates/invoice-email.template';
import {
  countryNameSrEn,
  invoiceTaxSummary,
  type InvoiceBuyer,
  type InvoiceTaxNote,
  type RsdExchangeRate,
} from '../lib/invoice-tax-notes';
import {
  documentLegalNotes,
  resolvePlaceOfIssue,
  resolveSellerVatStatusNote,
  type InvoiceDocumentKind,
} from '../lib/invoice-legal-notes';
import {
  formatInvoiceAmount,
  renderInvoiceDocumentPdf,
  type BiLabel,
  type InvoiceDocumentModel,
  type InvoiceDocumentParty,
  type InvoiceDocumentTaxLine,
  type LabeledValue,
} from '../lib/invoice-pdf-layout';

export { pdfSafeText } from '../lib/invoice-pdf-fonts';

export type IssuerFields = {
  companyLegalName?: string;
  companyTaxId?: string;
  companyRegistrationNumber?: string;
  companyAddress?: string;
  accountName?: string;
};

export type BankFields = {
  accountName?: string;
  iban?: string;
  bankName?: string;
  swift?: string;
};

/** Shared by proforma and invoice: place of issue, seller VAT status line and contact shown in the header. */
export type DocumentContext = {
  /** Mesto izdavanja. Default: `INVOICE_PLACE_OF_ISSUE`, else the city in the issuer address. */
  placeOfIssue?: string;
  /** Seller VAT status line. Default: `INVOICE_VAT_STATUS_NOTE`. */
  vatStatusNote?: string;
  website?: string;
  supportEmail?: string;
  /** Explicit rows between subtotal and total; overrides the VAT row derived from `taxTreatment`. */
  taxLines?: InvoiceDocumentTaxLine[];
  /** Buyer-country tax treatment from `resolveInvoiceTaxNote`: VAT box text, domestic VAT, SEF/RSD lines. */
  taxTreatment?: InvoiceTaxNote | null;
  /** NBS middle rate for the RSD equivalent on documents to Serbian buyers; without it an RSD clause is printed. */
  rsdExchangeRate?: RsdExchangeRate | null;
};

export type InvoicePdfInput = DocumentContext & {
  invoiceNumber: string;
  brandName: string;
  toName: string;
  toEmail: string;
  planName: string;
  billingCycle: string;
  amount: number;
  total: number;
  currency: string;
  lineItems: InvoiceLineItem[];
  periodStart?: string;
  periodEnd?: string;
  purchasedAt: string;
  /** Datum prometa. Default: service period start, else the purchase date. */
  supplyDate?: string;
  /** Bank-transfer reference the buyer paid with. Default: the invoice number. */
  paymentReference?: string;
  /** How the buyer paid (`Bank transfer`, `PayPal`, …). Bank rows are printed only for bank payments. */
  paymentMethod?: string;
  /** Provider transaction id, e.g. the PayPal capture id. */
  paymentTransactionId?: string;
  /** ISO time the payment completed. */
  paidAt?: string;
  issuer?: IssuerFields;
  /** Supplier bank details (IBAN/SWIFT) so foreign clients can pay or reconcile from the invoice. */
  bank?: BankFields;
  buyer?: InvoiceBuyer;
  /** VAT box text; default: `taxTreatment.note`. */
  taxNote?: string;
};

export type ProformaPdfInput = DocumentContext & {
  proformaNumber: string;
  brandName: string;
  toName: string;
  toEmail: string;
  planName: string;
  billingCycle: string;
  amount: number;
  currency: string;
  reference: string;
  instructions: Record<string, string>;
  issueDate: string;
  buyer?: InvoiceBuyer;
  taxNote?: string;
};

export const L = (sr: string, en: string): BiLabel => ({ sr, en });

export const LABELS = {
  address: L('Adresa', 'Address'),
  country: L('Država', 'Country'),
  pib: L('PIB', 'Tax ID'),
  mb: L('Matični broj', 'Reg. no.'),
  buyerTaxId: L('PIB / PDV broj', 'VAT ID'),
  contact: L('Kontakt', 'Contact'),
  email: L('E-pošta', 'Email'),
  issueDate: L('Datum izdavanja', 'Date of issue'),
  placeOfIssue: L('Mesto izdavanja', 'Place of issue'),
  supplyDate: L('Datum prometa', 'Date of supply'),
  currency: L('Valuta', 'Currency'),
  reference: L('Poziv na broj', 'Payment reference'),
  beneficiary: L('Primalac', 'Beneficiary'),
  bank: L('Banka', 'Bank'),
  amount: L('Iznos', 'Amount'),
  status: L('Status', 'Status'),
  iban: L('IBAN', 'IBAN'),
  swift: L('SWIFT/BIC', 'SWIFT/BIC'),
  period: L('Period usluge', 'Service period'),
  paymentMethod: L('Način plaćanja', 'Payment method'),
  paidAt: L('Datum plaćanja', 'Date of payment'),
  transactionId: L('ID transakcije', 'Transaction ID'),
};

export function clean(value: string | undefined | null): string {
  return (value ?? '').trim();
}

export function rows(pairs: Array<[BiLabel, string | undefined, boolean?]>): LabeledValue[] {
  return pairs
    .filter(([, value]) => clean(value))
    .map(([label, value, strong]) => ({ label, value: clean(value), ...(strong ? { strong } : {}) }));
}

/** True when configured company legal name + tax id are both present (no invented VAT identity). */
export function invoiceHasVatIdentity(issuer?: InvoicePdfInput['issuer']): boolean {
  return Boolean(issuer?.companyLegalName?.trim() && issuer?.companyTaxId?.trim());
}

/** Document label for paid confirmation PDFs — receipt when VAT identity is not configured. */
export function paidDocumentLabel(issuer?: InvoicePdfInput['issuer']): 'Invoice' | 'Payment receipt' {
  return invoiceHasVatIdentity(issuer) ? 'Invoice' : 'Payment receipt';
}

export function sellerParty(issuer: IssuerFields, brandName: string): InvoiceDocumentParty {
  return {
    heading: L('Prodavac', 'Seller'),
    name: clean(issuer.companyLegalName) || clean(issuer.accountName) || brandName,
    rows: rows([
      [LABELS.address, issuer.companyAddress],
      [LABELS.pib, issuer.companyTaxId],
      [LABELS.mb, issuer.companyRegistrationNumber],
    ]),
  };
}

export function buyerParty(toName: string, toEmail: string, buyer?: InvoiceBuyer): InvoiceDocumentParty {
  const company = clean(buyer?.company);
  const person = clean(toName);
  return {
    heading: L('Kupac', 'Buyer'),
    name: company || person || clean(toEmail),
    rows: rows([
      [LABELS.contact, company && person && person !== company ? person : undefined],
      [LABELS.address, buyer?.billingAddress],
      [LABELS.country, countryNameSrEn(buyer?.country)],
      [LABELS.buyerTaxId, buyer?.vatId],
      [LABELS.email, toEmail],
    ]),
  };
}

export function footerLines(
  issuer: IssuerFields,
  bank: BankFields,
  brandName: string,
  ctx: Pick<DocumentContext, 'website' | 'supportEmail'>,
): string[] {
  const company = [
    clean(issuer.companyLegalName) || brandName,
    clean(issuer.companyAddress),
    clean(issuer.companyTaxId) && `PIB ${clean(issuer.companyTaxId)}`,
    clean(issuer.companyRegistrationNumber) && `MB ${clean(issuer.companyRegistrationNumber)}`,
  ].filter(Boolean);
  const contact = [
    clean(bank.iban) && `IBAN ${clean(bank.iban)}`,
    clean(bank.swift) && `SWIFT ${clean(bank.swift)}`,
    clean(ctx.website).replace(/^https?:\/\//, ''),
    clean(ctx.supportEmail),
  ].filter(Boolean);
  return [company.join('  ·  '), contact.join('  ·  ')].filter(Boolean);
}

type BaseModel = Pick<
  InvoiceDocumentModel,
  'kind' | 'brandName' | 'website' | 'email' | 'legalNotes' | 'taxLines' | 'subtotal' | 'total' | 'itemsIncludeVat' | 'equivalent' | 'taxNote'
> & { placeOfIssue?: string };

function vatLabel(rate: number): BiLabel {
  const r = Number.isInteger(rate) ? String(rate) : rate.toFixed(2);
  return L(`PDV ${r}%`, `VAT ${r}%`);
}

export function baseModel(
  kind: InvoiceDocumentKind,
  ctx: DocumentContext & { taxNote?: string },
  issuer: IssuerFields,
  brandName: string,
  amounts: { subtotal: number; total: number; currency: string },
): BaseModel {
  const vatStatusNote = ctx.vatStatusNote ?? resolveSellerVatStatusNote();
  const treatment = ctx.taxTreatment ?? null;
  const tax = invoiceTaxSummary(treatment, { total: amounts.total, currency: amounts.currency, kind, rsdRate: ctx.rsdExchangeRate });
  const vatLines = tax.vatAmount > 0 ? [{ label: vatLabel(tax.vatRate), amount: tax.vatAmount }] : undefined;
  const equivalent = tax.rsd
    ? {
        currency: 'RSD',
        rows: [
          ...(tax.vatAmount > 0 ? [{ label: vatLabel(tax.vatRate), amount: tax.rsd.vatAmount }] : []),
          { label: L('Ukupno', 'Total'), amount: tax.rsd.total },
        ],
      }
    : undefined;
  const splitVat = Boolean(vatLines && !ctx.taxLines);
  return {
    kind,
    brandName,
    website: clean(ctx.website) || undefined,
    email: clean(ctx.supportEmail) || undefined,
    legalNotes: documentLegalNotes(kind, vatStatusNote, tax.extraNotes),
    taxLines: ctx.taxLines ?? vatLines,
    subtotal: splitVat ? tax.subtotal : amounts.subtotal,
    total: amounts.total,
    ...(splitVat ? { itemsIncludeVat: true } : {}),
    ...(equivalent ? { equivalent } : {}),
    taxNote: clean(ctx.taxNote) || clean(treatment?.note) || undefined,
    placeOfIssue: clean(ctx.placeOfIssue) || resolvePlaceOfIssue(config.invoice.placeOfIssue, clean(issuer.companyAddress)),
  };
}

export function buildInvoiceDocument(input: InvoicePdfInput): InvoiceDocumentModel {
  const issuer = input.issuer ?? {};
  const bank = input.bank ?? {};
  const kind: InvoiceDocumentKind = invoiceHasVatIdentity(issuer) ? 'invoice' : 'receipt';
  const currency = input.currency.toUpperCase();
  const { placeOfIssue, ...base } = baseModel(kind, input, issuer, input.brandName, {
    subtotal: input.amount,
    total: input.total,
    currency,
  });
  const period =
    input.periodStart && input.periodEnd && formatDateSr(input.periodStart) !== formatDateSr(input.periodEnd)
      ? `${LABELS.period.sr} / ${LABELS.period.en}: ${formatDateSr(input.periodStart)} – ${formatDateSr(input.periodEnd)}`
      : undefined;
  const source = input.lineItems.length
    ? input.lineItems
    : [{ description: input.planName, amount: base.itemsIncludeVat ? input.total : input.amount, quantity: 1 }];
  const items = source.map((item, i) => ({
    description: item.description,
    quantity: item.quantity ?? 1,
    unitPrice: item.amount,
    ...(i === 0 && period ? { detail: period } : {}),
  }));

  return {
    ...base,
    title: kind === 'invoice' ? L('Faktura', 'Invoice') : L('Potvrda o uplati', 'Payment receipt'),
    number: input.invoiceNumber,
    status: L('Plaćeno', 'Paid'),
    meta: rows([
      [LABELS.issueDate, formatDateSr(input.purchasedAt)],
      [LABELS.placeOfIssue, placeOfIssue],
      [LABELS.supplyDate, formatDateSr(input.supplyDate ?? input.periodStart ?? input.purchasedAt)],
      [LABELS.currency, currency],
    ]),
    seller: sellerParty(issuer, input.brandName),
    buyer: buyerParty(input.toName, input.toEmail, input.buyer),
    currency,
    items,
    totalLabel: L('Ukupno', 'Total'),
    payment: {
      heading: L('Plaćanje', 'Payment'),
      rows: rows([
        [LABELS.status, `Plaćeno / Paid · ${formatInvoiceAmount(input.total)} ${currency}`, true],
        [LABELS.paymentMethod, clean(input.paymentMethod) || undefined],
        [LABELS.paidAt, input.paidAt ? formatDateSr(input.paidAt) : undefined],
        [LABELS.transactionId, clean(input.paymentTransactionId) || undefined],
        [LABELS.reference, clean(input.paymentReference) || input.invoiceNumber, true],
        ...(isBankTransferMethod(input.paymentMethod)
          ? ([
              [LABELS.beneficiary, bank.accountName || issuer.accountName],
              [LABELS.iban, bank.iban],
              [LABELS.bank, bank.bankName],
              [LABELS.swift, bank.swift],
            ] as Array<[BiLabel, string | undefined, boolean?]>)
          : []),
      ]),
    },
    footerLines: footerLines(issuer, bank, input.brandName, input),
  };
}

export function buildProformaDocument(input: ProformaPdfInput): InvoiceDocumentModel {
  const ins = input.instructions;
  const issuer: IssuerFields = {
    companyLegalName: ins.companyLegalName,
    companyTaxId: ins.companyTaxId,
    companyRegistrationNumber: ins.companyRegistrationNumber,
    companyAddress: ins.companyAddress,
    accountName: ins.accountName,
  };
  const bank: BankFields = { accountName: ins.accountName, iban: ins.iban, bankName: ins.bankName, swift: ins.swift };
  const currency = input.currency.toUpperCase();
  const { placeOfIssue, ...base } = baseModel('proforma', input, issuer, input.brandName, {
    subtotal: input.amount,
    total: input.amount,
    currency,
  });

  return {
    ...base,
    title: L('Predračun', 'Proforma invoice'),
    number: input.proformaNumber,
    status: L('Čeka uplatu', 'Awaiting payment'),
    meta: rows([
      [LABELS.issueDate, formatDateSr(input.issueDate)],
      [LABELS.placeOfIssue, placeOfIssue],
      [LABELS.currency, currency],
    ]),
    seller: sellerParty(issuer, input.brandName),
    buyer: buyerParty(input.toName, input.toEmail, input.buyer),
    currency,
    items: [
      { description: input.planName, detail: formatBillingCycleSr(input.billingCycle), quantity: 1, unitPrice: input.amount },
    ],
    totalLabel: L('Za uplatu', 'Amount due'),
    payment: {
      heading: L('Podaci za uplatu', 'Payment details'),
      rows: rows([
        [LABELS.beneficiary, bank.accountName],
        [LABELS.iban, bank.iban, true],
        [LABELS.bank, bank.bankName],
        [LABELS.swift, bank.swift],
        [LABELS.reference, input.reference, true],
        [LABELS.amount, `${formatInvoiceAmount(input.amount)} ${currency}`, true],
      ]),
      note: clean(ins.note) || undefined,
    },
    footerLines: footerLines(issuer, bank, input.brandName, input),
  };
}

export function generateInvoicePdfBuffer(input: InvoicePdfInput): Promise<Buffer> {
  return renderInvoiceDocumentPdf(buildInvoiceDocument(input));
}

/** Proforma invoice PDF for manual bank-transfer checkout (attached to proforma email). */
export function generateProformaPdfBuffer(input: ProformaPdfInput): Promise<Buffer> {
  return renderInvoiceDocumentPdf(buildProformaDocument(input));
}
