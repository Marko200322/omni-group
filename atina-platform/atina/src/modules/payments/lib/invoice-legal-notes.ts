import { config } from '../../../config';

/** `receipt` = paid document issued while COMPANY_LEGAL_NAME / COMPANY_TAX_ID are not configured. */
export type InvoiceDocumentKind = 'proforma' | 'invoice' | 'receipt';

/** `INVOICE_VAT_STATUS_NOTE` presets; the accountant picks one (or writes custom text) before launch. */
export const SELLER_VAT_STATUS_PRESETS: Record<string, string> = {
  not_in_vat_system: 'Obveznik nije u sistemu PDV-a. / The supplier is not registered for VAT in Serbia.',
  in_vat_system: 'Obveznik je u sistemu PDV-a. / The supplier is registered for VAT in Serbia.',
};

export const PROFORMA_NOT_TAX_INVOICE_NOTE =
  'Predračun nije poreska faktura; faktura se izdaje po prijemu uplate. / ' +
  'This proforma invoice is not a tax invoice; the invoice is issued once payment is received.';

export const INVOICE_NO_STAMP_NOTE =
  'Faktura je punovažna bez pečata i potpisa. / This invoice is valid without stamp and signature.';

export const RECEIPT_NOT_TAX_INVOICE_NOTE =
  'Potvrda o uplati – nije poreska faktura (podaci o izdavaocu nisu podešeni). / ' +
  'Payment receipt – not a tax invoice (company tax identity is not configured).';

export function resolveSellerVatStatusNote(raw: string = config.invoice.vatStatusNote): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  return SELLER_VAT_STATUS_PRESETS[value.toLowerCase()] ?? value;
}

const COUNTRY_SUFFIXES = new Set(['srbija', 'serbia', 'republika srbija', 'republic of serbia', 'rs']);

/** City from a postal address: `Knez Mihailova 1, 11000 Beograd, Srbija` → `Beograd`. */
export function placeOfIssueFromAddress(address: string | undefined | null): string | undefined {
  const parts = (address ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  while (parts.length > 1 && COUNTRY_SUFFIXES.has(parts[parts.length - 1].toLowerCase())) parts.pop();
  if (parts.length < 2) return undefined;
  const city = parts[parts.length - 1].replace(/^\d{4,6}\s+/, '').trim();
  return city || undefined;
}

export function resolvePlaceOfIssue(
  configured: string = config.invoice.placeOfIssue,
  companyAddress: string = config.payments.manual.companyAddress,
): string | undefined {
  return configured.trim() || placeOfIssueFromAddress(companyAddress);
}

/** Fixed legal lines printed under the tax note, in order: seller VAT status, then the document notice. */
export function documentLegalNotes(kind: InvoiceDocumentKind, vatStatusNote?: string): string[] {
  const notes: string[] = [];
  if (vatStatusNote?.trim()) notes.push(vatStatusNote.trim());
  if (kind === 'proforma') notes.push(PROFORMA_NOT_TAX_INVOICE_NOTE);
  else if (kind === 'invoice') notes.push(INVOICE_NO_STAMP_NOTE);
  else notes.push(RECEIPT_NOT_TAX_INVOICE_NOTE);
  return notes;
}
