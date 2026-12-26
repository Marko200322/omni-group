import { formatBillingCycleSr, formatDateSr } from '../templates/invoice-email.template';
import type { InvoiceBuyer } from '../lib/invoice-tax-notes';
import {
  CONTRACT_DRAFT_NOTE,
  CONTRACT_TEMPLATES,
  DPA_TEMPLATE,
  prevailingLanguageFor,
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

/**
 * Evidence of the counterparty's acceptance (click acceptance or a completed e-signature), printed on the
 * accepted copy. `documentSha256` is the hash of the issued PDF the counterparty accepted.
 */
export type ContractAcceptance = {
  acceptedAt: string;
  acceptedBy: string;
  email: string;
  ip?: string;
  userAgent?: string;
  method: BiLabel;
  documentSha256?: string;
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
  /** E-signature placement tags for the provider (see {@link InvoiceDocumentParty.signatureAnchor}). */
  signatureAnchors?: { seller?: string; buyer?: string };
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
  language: L('Merodavni jezik', 'Prevailing language'),
  userAgent: L('Pregledač', 'User agent'),
  sha256: L('SHA-256 dokumenta', 'Document SHA-256'),
};

const LANGUAGE_NAMES = { sr: 'srpski / Serbian', en: 'engleski / English' } as const;

const BLANK = '______________________________';

function withHeading(party: InvoiceDocumentParty, heading: BiLabel): InvoiceDocumentParty {
  return { ...party, heading };
}

function isoMinute(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function signatureCard(heading: BiLabel, name: string, anchor?: string): InvoiceDocumentParty {
  const blank = (label: BiLabel): LabeledValue => ({ label, value: BLANK });
  return {
    heading,
    name,
    rows: [blank(CONTRACT_LABELS.name), blank(CONTRACT_LABELS.title), blank(CONTRACT_LABELS.date), blank(CONTRACT_LABELS.signature)],
    ...(anchor ? { signatureAnchor: anchor } : {}),
  };
}

function acceptanceCard(input: ContractPdfInput, heading: BiLabel, name: string): InvoiceDocumentParty {
  const a = input.acceptance;
  if (!a) {
    if (input.kind !== 'order_form') return signatureCard(heading, name, input.signatureAnchors?.buyer);
    return {
      heading,
      name,
      rows: rows([[LABELS.status, 'Čeka prihvatanje / Awaiting acceptance']]),
      ...(input.signatureAnchors?.buyer ? { signatureAnchor: input.signatureAnchors.buyer } : {}),
    };
  }
  return {
    heading,
    name,
    rows: rows([
      [CONTRACT_LABELS.acceptedBy, `${a.acceptedBy} · ${a.email}`],
      [CONTRACT_LABELS.acceptedAt, isoMinute(a.acceptedAt), true],
      [CONTRACT_LABELS.method, `${a.method.sr} / ${a.method.en}`],
      [CONTRACT_LABELS.ip, a.ip],
      [CONTRACT_LABELS.userAgent, a.userAgent],
      [CONTRACT_LABELS.sha256, a.documentSha256?.match(/.{1,16}/g)?.join(' ')],
      [CONTRACT_LABELS.termsVersion, input.kind === 'partner_agreement' ? undefined : input.template.termsVersion],
    ]),
  };
}

function signatures(input: ContractPdfInput, seller: InvoiceDocumentParty, buyer: InvoiceDocumentParty) {
  if (input.kind !== 'order_form') {
    const buyerHeading =
      input.kind === 'partner_agreement' ? L('Za Partnera', 'For the Partner') : L('Za Naručioca', 'For the Customer');
    return {
      seller: signatureCard(L('Za Pružaoca usluga', 'For the Provider'), seller.name, input.signatureAnchors?.seller),
      buyer: acceptanceCard(input, buyerHeading, buyer.name),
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
  return { seller: issued, buyer: acceptanceCard(input, L('Prihvatanje', 'Acceptance'), buyer.name) };
}

function meta(input: ContractPdfInput, placeOfIssue: string | undefined, version: string): LabeledValue[] {
  if (input.kind === 'partner_agreement') {
    return rows([
      [LABELS.issueDate, formatDateSr(input.issueDate)],
      [LABELS.placeOfIssue, placeOfIssue],
      [CONTRACT_LABELS.partnerCode, input.partner?.code],
      [CONTRACT_LABELS.contractVersion, version],
      [CONTRACT_LABELS.language, LANGUAGE_NAMES[prevailingLanguageFor(input.template.buyerCountry)]],
    ]);
  }
  return rows([
    [LABELS.issueDate, formatDateSr(input.issueDate)],
    [CONTRACT_LABELS.orderRef, input.orderReference],
    [CONTRACT_LABELS.termsVersion, input.template.termsVersion],
    [CONTRACT_LABELS.language, LANGUAGE_NAMES[prevailingLanguageFor(input.template.buyerCountry)]],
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
export function buildContractDocument(rawInput: ContractPdfInput): InvoiceDocumentModel {
  const input: ContractPdfInput = {
    ...rawInput,
    template: { ...rawInput.template, buyerCountry: rawInput.template.buyerCountry ?? rawInput.buyer?.country },
  };
  const template = CONTRACT_TEMPLATES[input.kind];
  const currency = input.currency.toUpperCase();
  const total = input.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const { placeOfIssue, ...base } = baseModel('proforma', input, input.issuer, input.brandName, { subtotal: total, total, currency });
  const [sellerHeading, buyerHeading] = PARTY_HEADINGS[input.kind];
  const seller = withHeading(sellerParty(input.issuer, input.brandName), sellerHeading);
  const buyer = withHeading(buyerParty(input.toName, input.toEmail, input.buyer), buyerHeading);
  const accepted = Boolean(input.acceptance);
  const approved = template.lawyerApproved && DPA_TEMPLATE.lawyerApproved;
  const legalNotes = [
    ...(approved ? [] : [CONTRACT_DRAFT_NOTE]),
    `Šablon ${template.kind} v${template.version}, prilog dpa v${DPA_TEMPLATE.version}. / Template ${template.kind} v${template.version}, annex dpa v${DPA_TEMPLATE.version}.`,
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
    ...(approved ? {} : { draftStamp: 'NACRT · DRAFT' }),
    signatures: signatures(input, seller, buyer),
    annexes: [
      {
        title: L('Ugovor o obradi podataka o ličnosti (DPA)', 'Data processing agreement (DPA)'),
        reference: `Uz / To: ${TITLES[input.kind].sr} / ${TITLES[input.kind].en} ${input.number}`,
        sections: DPA_TEMPLATE.sections(input.template),
      },
    ],
    footerLines: footerLines(input.issuer, input.bank, input.brandName, input),
  };
}

export function generateContractPdfBuffer(input: ContractPdfInput): Promise<Buffer> {
  return renderInvoiceDocumentPdf(buildContractDocument(input));
}
