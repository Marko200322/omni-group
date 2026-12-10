import { config } from '../../../config';

/** Buyer billing details captured at checkout (`BuyerBillingInput`, stored in payment metadata). */
export type InvoiceBuyer = {
  company?: string;
  vatId?: string;
  billingAddress?: string;
};

export type InvoiceTaxNoteKind = 'eu_reverse_charge' | 'foreign_b2b';

export type InvoiceTaxNote = {
  kind: InvoiceTaxNoteKind;
  note: string;
  buyerCountry: string;
};

const SUPPLIER_COUNTRY = 'RS';

/** VAT-number prefixes of EU member states (Greece uses EL). */
const EU_VAT_PREFIXES = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'ES', 'FI', 'FR', 'HR', 'HU', 'IE', 'IT', 'LT',
  'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
]);

/**
 * Non-EU countries whose business tax ids are commonly written with a 2-letter prefix.
 * XI (Northern Ireland) follows EU rules only for goods, so services to it get the non-EU note.
 */
const OTHER_VAT_PREFIXES = new Set([
  'XI', 'GB', 'CH', 'NO', 'LI', 'IS', 'ME', 'BA', 'MK', 'AL', 'TR', 'UA', 'MD', 'AE', 'AU', 'NZ', 'CA', 'US', 'IL',
]);

/**
 * Accountant must confirm both texts before the first foreign invoice (docs/LAUNCH-ENV-CHECKLIST.md).
 * Basis: Serbian VAT Law Art. 12(4) (B2B services taxed where the recipient is established) and
 * Council Directive 2006/112/EC Art. 196 (EU recipient self-accounts VAT).
 */
export const DEFAULT_REVERSE_CHARGE_NOTE =
  'Reverse charge – VAT to be accounted for by the recipient per Art. 196 Council Directive 2006/112/EC. ' +
  'Service not subject to Serbian VAT: place of supply is the recipient\'s place of establishment ' +
  '(Art. 12(4) Law on VAT of the Republic of Serbia). / ' +
  'Promet usluga nije oporeziv PDV-om u Republici Srbiji u skladu sa članom 12. stav 4. Zakona o porezu ' +
  'na dodatu vrednost (mesto prometa je mesto sedišta primaoca); PDV obračunava primalac usluge.';

export const DEFAULT_FOREIGN_B2B_NOTE =
  'Service not subject to Serbian VAT: place of supply is the recipient\'s place of establishment ' +
  '(Art. 12(4) Law on VAT of the Republic of Serbia). Any local VAT/GST is to be accounted for by the recipient. / ' +
  'Promet usluga nije oporeziv PDV-om u Republici Srbiji u skladu sa članom 12. stav 4. Zakona o porezu ' +
  'na dodatu vrednost (mesto prometa je mesto sedišta primaoca).';

function clean(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  return v || undefined;
}

/** Buyer fields from payment metadata (`buyerCompany`, `buyerVatId`, `buyerBillingAddress`). */
export function buyerFromPaymentMetadata(metadata: Record<string, unknown> | null | undefined): InvoiceBuyer | undefined {
  if (!metadata) return undefined;
  const buyer: InvoiceBuyer = {
    company: clean(metadata.buyerCompany),
    vatId: clean(metadata.buyerVatId),
    billingAddress: clean(metadata.buyerBillingAddress),
  };
  return buyer.company || buyer.vatId || buyer.billingAddress ? buyer : undefined;
}

/** Two-letter country prefix of a VAT id (`DE 123 456 789` → `DE`), or null for prefix-less ids such as a Serbian PIB. */
export function vatIdCountryPrefix(vatId: string | undefined | null): string | null {
  const normalized = (vatId ?? '').replace(/[\s.-]/g, '').toUpperCase();
  const match = /^([A-Z]{2})[0-9A-Z]{2,}$/.exec(normalized);
  if (!match) return null;
  const prefix = match[1];
  if (prefix === SUPPLIER_COUNTRY || EU_VAT_PREFIXES.has(prefix) || OTHER_VAT_PREFIXES.has(prefix)) return prefix;
  return null;
}

/**
 * A buyer counts as a foreign business only with a VAT id carrying a recognised non-RS country prefix.
 * No VAT id (consumer or unknown status) or a Serbian PIB → domestic treatment, no note.
 */
export function isForeignBusinessBuyer(buyer: InvoiceBuyer | undefined | null): boolean {
  const prefix = vatIdCountryPrefix(buyer?.vatId);
  return prefix !== null && prefix !== SUPPLIER_COUNTRY;
}

export function resolveInvoiceTaxNote(
  buyer: InvoiceBuyer | undefined | null,
  invoiceConfig: typeof config.invoice = config.invoice,
): InvoiceTaxNote | null {
  if (!invoiceConfig.reverseChargeEnabled || !isForeignBusinessBuyer(buyer)) return null;
  const buyerCountry = vatIdCountryPrefix(buyer?.vatId) as string;
  if (EU_VAT_PREFIXES.has(buyerCountry)) {
    return {
      kind: 'eu_reverse_charge',
      note: invoiceConfig.reverseChargeNote.trim() || DEFAULT_REVERSE_CHARGE_NOTE,
      buyerCountry,
    };
  }
  return {
    kind: 'foreign_b2b',
    note: invoiceConfig.foreignB2bNote.trim() || DEFAULT_FOREIGN_B2B_NOTE,
    buyerCountry,
  };
}

/** Bill-to lines shown under the buyer name/email. */
export function buyerDetailLines(buyer: InvoiceBuyer | undefined | null): string[] {
  if (!buyer) return [];
  const lines: string[] = [];
  if (buyer.company) lines.push(`Company: ${buyer.company}`);
  if (buyer.vatId) lines.push(`VAT ID: ${buyer.vatId}`);
  if (buyer.billingAddress) lines.push(`Address: ${buyer.billingAddress}`);
  return lines;
}
