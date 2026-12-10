import PDFDocument from 'pdfkit';
import type { InvoiceLineItem } from '../templates/invoice-email.template';
import { buyerDetailLines, type InvoiceBuyer } from '../lib/invoice-tax-notes';

const PDF_TRANSLITERATION: Record<string, string> = {
  č: 'c', ć: 'c', Č: 'C', Ć: 'C', đ: 'dj', Đ: 'Dj',
};

/**
 * pdfkit's built-in Helvetica only covers WinAnsi, so č/ć/đ (Serbian addresses, the SR tax note) would print
 * as wrong glyphs. Transliterate them; š/ž are in WinAnsi and stay.
 */
export function pdfSafeText(value: string): string {
  return value.replace(/[čćČĆđĐ]/g, (ch) => PDF_TRANSLITERATION[ch] ?? ch);
}

export function issuerLines(instructions: Record<string, string>): string[] {
  const lines: string[] = [];
  const legal = instructions.companyLegalName?.trim();
  const tax = instructions.companyTaxId?.trim();
  const regNo = instructions.companyRegistrationNumber?.trim();
  const address = instructions.companyAddress?.trim();
  const accountName = instructions.accountName?.trim();
  if (legal) {
    lines.push(`Legal name: ${legal}`);
  } else if (accountName) {
    lines.push(`Beneficiary: ${accountName}`);
  }
  if (tax) lines.push(`Tax ID / PIB: ${tax}`);
  if (regNo) lines.push(`Reg. no. / MB: ${regNo}`);
  if (address) lines.push(`Address: ${address}`);
  return lines;
}

export function paymentInstructionLines(instructions: Record<string, string>): string[] {
  const lines: string[] = [];
  const labels: Record<string, string> = {
    accountName: 'Beneficiary',
    iban: 'IBAN',
    bankName: 'Bank',
    swift: 'SWIFT/BIC',
  };
  for (const [key, label] of Object.entries(labels)) {
    const value = instructions[key]?.trim();
    if (value) lines.push(`${label}: ${value}`);
  }
  return lines;
}

export type InvoicePdfInput = {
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
  issuer?: {
    companyLegalName?: string;
    companyTaxId?: string;
    companyRegistrationNumber?: string;
    companyAddress?: string;
    accountName?: string;
  };
  /** Supplier bank details (IBAN/SWIFT) so foreign clients can pay or reconcile from the invoice. */
  bank?: {
    accountName?: string;
    iban?: string;
    bankName?: string;
    swift?: string;
  };
  buyer?: InvoiceBuyer;
  /** Reverse-charge / export-of-services note for foreign business buyers. */
  taxNote?: string;
};

function writeTaxNote(doc: PDFKit.PDFDocument, note: string | undefined): void {
  if (!note?.trim()) return;
  doc.moveDown();
  doc.fontSize(10).fillColor('#000').text('VAT note:', { underline: true });
  doc.fontSize(9).fillColor('#222').text(pdfSafeText(note.trim()));
  doc.fillColor('#000');
}

function writeBillTo(doc: PDFKit.PDFDocument, toName: string, toEmail: string, buyer?: InvoiceBuyer): void {
  doc.text(pdfSafeText(`Bill to: ${toName}`));
  doc.text(`Email: ${toEmail}`);
  buyerDetailLines(buyer).forEach((line) => doc.text(pdfSafeText(line)));
}

const dateFmt = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** True when configured company legal name + tax id are both present (no invented VAT identity). */
export function invoiceHasVatIdentity(issuer?: InvoicePdfInput['issuer']): boolean {
  return Boolean(issuer?.companyLegalName?.trim() && issuer?.companyTaxId?.trim());
}

/** Document label for paid confirmation PDFs — receipt when VAT identity is not configured. */
export function paidDocumentLabel(issuer?: InvoicePdfInput['issuer']): 'Invoice' | 'Payment receipt' {
  return invoiceHasVatIdentity(issuer) ? 'Invoice' : 'Payment receipt';
}

export function generateInvoicePdfBuffer(input: InvoicePdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const vatReady = invoiceHasVatIdentity(input.issuer);
    const documentLabel = paidDocumentLabel(input.issuer);

    doc.fontSize(20).text(input.brandName, { align: 'left' });
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor('#555').text(documentLabel);
    doc.fillColor('#000');
    doc.moveDown();

    doc.fontSize(12).text(`Number: ${input.invoiceNumber}`);
    doc.text(`Date: ${dateFmt(input.purchasedAt)}`);
    doc.moveDown();

    const issuer = issuerLines({
      companyLegalName: input.issuer?.companyLegalName ?? '',
      companyTaxId: input.issuer?.companyTaxId ?? '',
      companyRegistrationNumber: input.issuer?.companyRegistrationNumber ?? '',
      companyAddress: input.issuer?.companyAddress ?? '',
      accountName: input.issuer?.accountName ?? '',
    });
    if (issuer.length) {
      doc.fontSize(11).text('Issuer:', { underline: true });
      issuer.forEach((line) => doc.text(pdfSafeText(line)));
      doc.moveDown();
    }

    writeBillTo(doc, input.toName, input.toEmail, input.buyer);
    doc.moveDown();

    doc.fontSize(14).text(input.planName, { underline: true });
    doc.fontSize(11).text(`Billing cycle: ${input.billingCycle}`);
    if (input.periodStart && input.periodEnd) {
      doc.text(`Period: ${dateFmt(input.periodStart)} – ${dateFmt(input.periodEnd)}`);
    }
    doc.moveDown();

    doc.fontSize(11).text('Line items:', { underline: true });
    input.lineItems.forEach((item) => {
      const qty = item.quantity ?? 1;
      doc.text(`• ${item.description} — ${item.amount.toFixed(2)} ${input.currency} × ${qty}`);
    });
    doc.moveDown();

    doc.fontSize(13).text(`Total: ${input.total.toFixed(2)} ${input.currency}`, { align: 'right' });

    const bank = paymentInstructionLines({
      accountName: input.bank?.accountName ?? '',
      iban: input.bank?.iban ?? '',
      bankName: input.bank?.bankName ?? '',
      swift: input.bank?.swift ?? '',
    });
    if (bank.length) {
      doc.moveDown();
      doc.fontSize(11).text('Bank details:', { underline: true });
      bank.forEach((line) => doc.text(pdfSafeText(line)));
    }
    writeTaxNote(doc, input.taxNote);
    doc.moveDown(2);
    const footer = vatReady
      ? 'Thank you for your business. This invoice was generated automatically.'
      : 'Payment confirmation receipt. Not a VAT tax invoice — company tax identity is not configured on this environment.';
    doc.fontSize(9).fillColor('#666').text(footer, {
      align: 'center',
    });

    doc.end();
  });
}

export type ProformaPdfInput = {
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

/** Proforma invoice PDF for manual bank-transfer checkout (attached to proforma email). */
export function generateProformaPdfBuffer(input: ProformaPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).text(input.brandName, { align: 'left' });
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor('#555').text('Proforma invoice');
    doc.fillColor('#000');
    doc.moveDown();

    doc.fontSize(12).text(`Number: ${input.proformaNumber}`);
    doc.text(`Date: ${dateFmt(input.issueDate)}`);
    doc.text(`Payment reference: ${input.reference}`);
    doc.moveDown();

    writeBillTo(doc, input.toName, input.toEmail, input.buyer);
    doc.moveDown();

    const proformaIssuer = issuerLines(input.instructions);
    if (proformaIssuer.length) {
      doc.fontSize(11).text('Issuer:', { underline: true });
      proformaIssuer.forEach((line) => doc.text(pdfSafeText(line)));
      doc.moveDown();
    }

    doc.fontSize(14).text(input.planName, { underline: true });
    doc.fontSize(11).text(`Billing cycle: ${input.billingCycle}`);
    doc.text(`Amount due: ${input.amount.toFixed(2)} ${input.currency}`);
    doc.moveDown();

    doc.fontSize(11).text('Payment instructions:', { underline: true });
    paymentInstructionLines(input.instructions).forEach((line) => doc.text(pdfSafeText(line)));
    const note = input.instructions.note?.trim();
    if (note) {
      doc.moveDown(0.5);
      doc.fontSize(10).fillColor('#444').text(pdfSafeText(note));
      doc.fillColor('#000');
    }
    writeTaxNote(doc, input.taxNote);
    doc.moveDown(2);
    doc.fontSize(9).fillColor('#666').text('This proforma is not a tax invoice until payment is confirmed.', {
      align: 'center',
    });

    doc.end();
  });
}
