import { config } from '../../../config';

/** Buyer billing details captured at checkout (`BuyerBillingInput`, stored in payment metadata). */
export type InvoiceBuyer = {
  company?: string;
  vatId?: string;
  billingAddress?: string;
  /** ISO 3166-1 alpha-2 chosen at B2B checkout (`buyerCountry`); absent on pre-B2B orders. */
  country?: string;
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
 * Basis: Serbian VAT Law Art. 12(4) (B2B services: place of supply is where the recipient is established,
 * so the supply is outside the scope of Serbian VAT, not an exemption) and Council Directive 2006/112/EC
 * Art. 196 (EU recipient self-accounts VAT).
 */
export const DEFAULT_REVERSE_CHARGE_NOTE =
  'Promet nije predmet oporezivanja PDV-om u Republici Srbiji – mesto prometa usluge je u inostranstvu ' +
  '(član 12. stav 4. ZPDV). PDV obračunava primalac usluge. / ' +
  'Not subject to Serbian VAT – place of supply is abroad (Art. 12(4) Serbian VAT Law). ' +
  'Reverse charge: VAT to be accounted for by the recipient (Art. 196 Council Directive 2006/112/EC).';

export const DEFAULT_FOREIGN_B2B_NOTE =
  'Promet nije predmet oporezivanja PDV-om u Republici Srbiji – mesto prometa usluge je u inostranstvu ' +
  '(član 12. stav 4. ZPDV). / ' +
  'Not subject to Serbian VAT – place of supply is abroad (Art. 12(4) Serbian VAT Law). ' +
  'Any VAT/GST due in the recipient\'s country is accounted for by the recipient.';

export type InvoiceTaxNoteConfig = Pick<
  typeof config.invoice,
  'reverseChargeEnabled' | 'reverseChargeNote' | 'foreignB2bNote'
>;

function clean(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  return v || undefined;
}

function cleanCountryCode(value: unknown): string | undefined {
  const code = clean(value)?.toUpperCase();
  return code && /^[A-Z]{2}$/.test(code) ? code : undefined;
}

/** Buyer fields from payment metadata (`buyerCompany`, `buyerVatId`, `buyerBillingAddress`, `buyerCountry`). */
export function buyerFromPaymentMetadata(metadata: Record<string, unknown> | null | undefined): InvoiceBuyer | undefined {
  if (!metadata) return undefined;
  const buyer: InvoiceBuyer = {
    company: clean(metadata.buyerCompany),
    vatId: clean(metadata.buyerVatId),
    billingAddress: clean(metadata.buyerBillingAddress),
  };
  const country = cleanCountryCode(metadata.buyerCountry);
  if (country) buyer.country = country;
  return buyer.company || buyer.vatId || buyer.billingAddress || buyer.country ? buyer : undefined;
}

function regionName(code: string, locale: string): string | undefined {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'region' }).of(code);
    return name && name !== code ? name : undefined;
  } catch {
    return undefined;
  }
}

/** English country name with its code (`Germany (DE)`), or the bare code when the runtime has no name for it. */
export function countryNameEn(code: string | undefined | null): string | undefined {
  const c = cleanCountryCode(code);
  if (!c) return undefined;
  const en = regionName(c, 'en');
  return en ? `${en} (${c})` : c;
}

/** Serbian / English country name for the invoice buyer card (`Nemačka / Germany (DE)`). */
export function countryNameSrEn(code: string | undefined | null): string | undefined {
  const c = cleanCountryCode(code);
  if (!c) return undefined;
  const en = regionName(c, 'en');
  const sr = regionName(c, 'sr-Latn');
  if (!en) return c;
  return sr && sr !== en ? `${sr} / ${en} (${c})` : `${en} (${c})`;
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

/**
 * The one place the buyer-dependent tax note is chosen. Proforma + invoice PDFs, both emails and the
 * stored invoice snapshot (portal printable invoice) all print whatever this returns, so buyer-country
 * rules only need to change here. The seller's own VAT status line is separate
 * (`resolveSellerVatStatusNote` in invoice-legal-notes.ts).
 */
export function resolveInvoiceTaxNote(
  buyer: InvoiceBuyer | undefined | null,
  invoiceConfig: InvoiceTaxNoteConfig = config.invoice,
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
  const country = countryNameEn(buyer.country);
  if (country) lines.push(`Country: ${country}`);
  return lines;
}
