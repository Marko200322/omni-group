import { formatBillingCycleSr, formatDateSr } from '../templates/invoice-email.template';
import type { InvoiceBuyer } from '../lib/invoice-tax-notes';
import {
  CONTRACT_DRAFT_NOTE,
  CONTRACT_TEMPLATES,
  type ContractTemplateContext,
} from '../lib/contract-templates';
import {
  renderInvoiceDocumentPdf,
  type BiLabel,
  type ContractDocumentKind,
  type InvoiceDocumentModel,
  type InvoiceDocumentParty,
  type LabeledValue,
} from '../lib/invoice-pdf-layout';
import {
  L,
  LABELS,
  baseModel,
  buyerParty,
  clean,
  footerLines,
  rows,
  sellerParty,
  type BankFields,
  type DocumentContext,
  type IssuerFields,
} from './invoice-pdf.service';

export type ContractItem = { description: string; billingCycle?: string; quantity: number; unitPrice: number };

/** Evidence of the buyer's click acceptance at checkout (order form) — absent until accepted. */
export type ContractAcceptance = {
  acceptedAt: string;
  acceptedBy: string;
  email: string;
  ip?: string;
  method: BiLabel;
};

export type ContractPdfInput = DocumentContext & {
  kind: ContractDocumentKind;
  number: string;
  brandName: string;
  issueDate: string;
  issuer: IssuerFields;
  bank: BankFields;
  toName: string;
  toEmail: string;
  buyer?: InvoiceBuyer;
  currency: string;
  items: ContractItem[];
  orderReference?: string;
  taxNote?: string;
  template: ContractTemplateContext;
  acceptance?: ContractAcceptance;
  /** Partner agreement: partner code and payout account shown in the payout box. */
  partner?: { code: string; iban?: string };
};

const TITLES: Record<ContractDocumentKind, BiLabel> = {
  order_form: L('Narudžbenica', 'Order form'),
  enterprise_agreement: L('Ugovor o uslugama', 'Services agreement'),
  partner_agreement: L('Partnerski ugovor', 'Partner agreement'),
};

const PARTY_HEADINGS: Record<ContractDocumentKind, [BiLabel, BiLabel]> = {
  order_form: [L('Prodavac', 'Seller'), L('Kupac', 'Buyer')],
  enterprise_agreement: [L('Pružalac usluga', 'Provider'), L('Naručilac', 'Customer')],
  partner_agreement: [L('Pružalac usluga', 'Provider'), L('Partner', 'Partner')],
};

const CONTRACT_LABELS = {
  orderRef: L('Porudžbina', 'Order'),
  termsVersion: L('Verzija uslova', 'Terms version'),
  contractVersion: L('Verzija ugovora', 'Contract version'),
  partnerCode: L('Partner kod', 'Partner code'),
  proforma: L('Predračun', 'Proforma'),
  start: L('Početak', 'Start'),
  issued: L('Izdato', 'Issued'),
  document: L('Dokument', 'Document'),
  acceptedBy: L('Prihvatio', 'Accepted by'),
  acceptedAt: L('Vreme', 'Time'),
  method: L('Način', 'Method'),
  ip: L('IP adresa', 'IP address'),
  name: L('Ime i prezime', 'Name'),
  title: L('Funkcija', 'Title'),
  date: L('Datum', 'Date'),
  signature: L('Potpis', 'Signature'),
  rate: L('Stopa', 'Rate'),
  basis: L('Osnovica', 'Basis'),
  payout: L('Rok isplate', 'Payout'),
  partnerIban: L('Račun partnera', 'Partner account'),
};

const BLANK = '______________________________';

function withHeading(party: InvoiceDocumentParty, heading: BiLabel): InvoiceDocumentParty {
  return { ...party, heading };
}

function isoMinute(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function signatureCard(heading: BiLabel, name: string): InvoiceDocumentParty {
  const blank = (label: BiLabel): LabeledValue => ({ label, value: BLANK });
  return {
    heading,
    name,
    rows: [blank(CONTRACT_LABELS.name), blank(CONTRACT_LABELS.title), blank(CONTRACT_LABELS.date), blank(CONTRACT_LABELS.signature)],
  };
}

function signatures(input: ContractPdfInput, seller: InvoiceDocumentParty, buyer: InvoiceDocumentParty) {
  if (input.kind !== 'order_form') {
    const buyerHeading =
      input.kind === 'partner_agreement' ? L('Za Partnera', 'For the Partner') : L('Za Naručioca', 'For the Customer');
    return {
      seller: signatureCard(L('Za Pružaoca usluga', 'For the Provider'), seller.name),
      buyer: signatureCard(buyerHeading, buyer.name),
    };
  }
  const issued: InvoiceDocumentParty = {
    heading: L('Izdavalac', 'Issued by'),
    name: seller.name,
    rows: rows([
      [CONTRACT_LABELS.issued, `${formatDateSr(input.issueDate)} · elektronski / electronically`],
      [CONTRACT_LABELS.document, input.number],
    ]),
  };
  const a = input.acceptance;
  const accepted: InvoiceDocumentParty = a
    ? {
        heading: L('Prihvatanje', 'Acceptance'),
        name: buyer.name,
        rows: rows([
          [CONTRACT_LABELS.acceptedBy, `${a.acceptedBy} · ${a.email}`],
          [CONTRACT_LABELS.acceptedAt, isoMinute(a.acceptedAt), true],
          [CONTRACT_LABELS.method, `${a.method.sr} / ${a.method.en}`],
          [CONTRACT_LABELS.ip, a.ip],
          [CONTRACT_LABELS.termsVersion, input.template.termsVersion],
        ]),
      }
    : { heading: L('Prihvatanje', 'Acceptance'), name: buyer.name, rows: rows([[LABELS.status, 'Čeka prihvatanje / Awaiting acceptance']]) };
  return { seller: issued, buyer: accepted };
}

function meta(input: ContractPdfInput, placeOfIssue: string | undefined, version: string): LabeledValue[] {
  if (input.kind === 'partner_agreement') {
    return rows([
      [LABELS.issueDate, formatDateSr(input.issueDate)],
      [LABELS.placeOfIssue, placeOfIssue],
      [CONTRACT_LABELS.partnerCode, input.partner?.code],
      [CONTRACT_LABELS.contractVersion, version],
    ]);
  }
  return rows([
    [LABELS.issueDate, formatDateSr(input.issueDate)],
    [CONTRACT_LABELS.orderRef, input.orderReference],
    [CONTRACT_LABELS.termsVersion, input.template.termsVersion],
    [LABELS.currency, input.currency.toUpperCase()],
  ]);
}

function payment(input: ContractPdfInput): InvoiceDocumentModel['payment'] {
  if (input.kind === 'partner_agreement') {
    const p = input.template.partner;
    return {
      heading: L('Isplata provizije', 'Commission payout'),
      rows: rows([
        [CONTRACT_LABELS.rate, p ? `${p.commissionPercent}% · kasniji retaineri / later retainers ${p.laterRetainerPercent}%` : undefined, true],
        [CONTRACT_LABELS.basis, 'Naplaćen i potvrđen iznos bez PDV-a / Collected, confirmed amount net of VAT'],
        [CONTRACT_LABELS.payout, p ? `${p.payoutDays} dana od potvrde uplate / ${p.payoutDays} days after payment confirmation` : undefined],
        [CONTRACT_LABELS.partnerIban, input.partner?.iban],
      ]),
    };
  }
  const days = input.template.enterprise?.paymentDays;
  return {
    heading: L('Uslovi plaćanja', 'Payment terms'),
    rows: rows([
      [CONTRACT_LABELS.proforma, input.template.proformaNumber, true],
      [LABELS.reference, input.orderReference, true],
      [LABELS.beneficiary, input.bank.accountName],
      [LABELS.iban, input.bank.iban],
      [LABELS.swift, input.bank.swift],
      [
        CONTRACT_LABELS.start,
        days
          ? `Predračun po fazi, rok ${days} dana / Proforma per milestone, due in ${days} days`
          : 'Po prijemu uplate / Once payment is credited',
      ],
    ]),
  };
}

/** Order form, enterprise agreement or partner agreement in the invoice layout (same header, cards, footer). */
export function buildContractDocument(input: ContractPdfInput): InvoiceDocumentModel {
  const template = CONTRACT_TEMPLATES[input.kind];
  const currency = input.currency.toUpperCase();
  const total = input.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const { placeOfIssue, ...base } = baseModel('proforma', input, input.issuer, input.brandName, { subtotal: total, total, currency });
  const [sellerHeading, buyerHeading] = PARTY_HEADINGS[input.kind];
  const seller = withHeading(sellerParty(input.issuer, input.brandName), sellerHeading);
  const buyer = withHeading(buyerParty(input.toName, input.toEmail, input.buyer), buyerHeading);
  const accepted = input.kind === 'order_form' && input.acceptance;
  const legalNotes = [
    ...(template.lawyerApproved ? [] : [CONTRACT_DRAFT_NOTE]),
    `Šablon ${template.kind} v${template.version}. / Template ${template.kind} v${template.version}.`,
  ];

  return {
    ...base,
    kind: input.kind,
    title: TITLES[input.kind],
    number: input.number,
    status: accepted ? L('Prihvaćeno', 'Accepted') : L('Za potpis', 'For signature'),
    meta: meta(input, placeOfIssue, template.version),
    seller,
    buyer,
    currency,
    items: input.items.map((item) => ({
      description: item.description,
      ...(item.billingCycle ? { detail: formatBillingCycleSr(item.billingCycle) } : {}),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    })),
    totalLabel: L('Vrednost ugovora', 'Contract value'),
    payment: payment(input),
    hideTotals: input.kind === 'partner_agreement',
    sections: template.sections(input.template),
    taxNote: input.kind === 'partner_agreement' ? undefined : clean(input.taxNote) || base.taxNote,
    legalNotes,
    signatures: signatures(input, seller, buyer),
    footerLines: footerLines(input.issuer, input.bank, input.brandName, input),
  };
}

export function generateContractPdfBuffer(input: ContractPdfInput): Promise<Buffer> {
  return renderInvoiceDocumentPdf(buildContractDocument(input));
}
