import { config } from '../../../config';

/** `receipt` = paid document issued while COMPANY_LEGAL_NAME / COMPANY_TAX_ID are not configured. */
export type InvoiceDocumentKind = 'proforma' | 'invoice' | 'receipt';

/** Seller VAT status in Serbia; `unknown` until the accountant sets `INVOICE_VAT_STATUS`. */
export type SellerVatStatus = 'in_vat_system' | 'not_in_vat_system' | 'unknown';

/** `INVOICE_VAT_STATUS_NOTE` presets; the accountant picks one (or writes custom text) before launch. */
export const SELLER_VAT_STATUS_PRESETS: Record<Exclude<SellerVatStatus, 'unknown'>, string> = {
  not_in_vat_system: 'Obveznik nije u sistemu PDV-a. / The supplier is not registered for VAT in Serbia.',
  in_vat_system: 'Obveznik je u sistemu PDV-a. / The supplier is registered for VAT in Serbia.',
};

function presetKey(value: string | undefined | null): Exclude<SellerVatStatus, 'unknown'> | undefined {
  const key = (value ?? '').trim().toLowerCase();
  return key === 'in_vat_system' || key === 'not_in_vat_system' ? key : undefined;
}

/**
 * `INVOICE_VAT_STATUS`, else `INVOICE_VAT_STATUS_NOTE` when it is a preset key. Custom note text alone
 * says nothing machine-readable, so the status stays `unknown` (no VAT charged to Serbian buyers).
 */
export function resolveSellerVatStatus(
  status: string = config.invoice.vatStatus,
  note: string = config.invoice.vatStatusNote,
): SellerVatStatus {
  return presetKey(status) ?? presetKey(note) ?? 'unknown';
}

export const PROFORMA_NOT_TAX_INVOICE_NOTE =
  'Predračun nije poreska faktura; faktura se izdaje po prijemu uplate. / ' +
  'This proforma invoice is not a tax invoice; the invoice is issued once payment is received.';

export const INVOICE_NO_STAMP_NOTE =
  'Faktura je punovažna bez pečata i potpisa. / This invoice is valid without stamp and signature.';

export const RECEIPT_NOT_TAX_INVOICE_NOTE =
  'Potvrda o uplati – nije poreska faktura (podaci o izdavaocu nisu podešeni). / ' +
  'Payment receipt – not a tax invoice (company tax identity is not configured).';

/** `INVOICE_VAT_STATUS_NOTE` (preset key or custom text), else the preset text for `INVOICE_VAT_STATUS`. */
export function resolveSellerVatStatusNote(
  raw: string = config.invoice.vatStatusNote,
  status: string = config.invoice.vatStatus,
): string | undefined {
  const value = raw.trim();
  if (value) {
    const key = presetKey(value);
    return key ? SELLER_VAT_STATUS_PRESETS[key] : value;
  }
  const key = presetKey(status);
  return key ? SELLER_VAT_STATUS_PRESETS[key] : undefined;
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

/**
 * Legal lines printed under the tax note, in order: seller VAT status, buyer-dependent lines
 * (SEF, RSD conversion — `invoiceTaxSummary`), then the document notice.
 */
export function documentLegalNotes(kind: InvoiceDocumentKind, vatStatusNote?: string, extraNotes: string[] = []): string[] {
  const notes: string[] = [];
  if (vatStatusNote?.trim()) notes.push(vatStatusNote.trim());
  for (const note of extraNotes) if (note.trim()) notes.push(note.trim());
  if (kind === 'proforma') notes.push(PROFORMA_NOT_TAX_INVOICE_NOTE);
  else if (kind === 'invoice') notes.push(INVOICE_NO_STAMP_NOTE);
  else notes.push(RECEIPT_NOT_TAX_INVOICE_NOTE);
  return notes;
}
