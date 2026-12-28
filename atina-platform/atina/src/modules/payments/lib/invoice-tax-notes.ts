import { config } from '../../../config';
import { vatIdError } from './b2b-buyer';
import { resolveSellerVatStatus, type InvoiceDocumentKind, type SellerVatStatus } from './invoice-legal-notes';

/** Buyer billing details captured at checkout (`BuyerBillingInput`, stored in payment metadata). */
export type InvoiceBuyer = {
  company?: string;
  vatId?: string;
  billingAddress?: string;
  /** ISO 3166-1 alpha-2 chosen at B2B checkout (`buyerCountry`); absent on pre-B2B orders. */
  country?: string;
};

/**
 * - `eu_reverse_charge`: EU business with a valid EU VAT id.
 * - `uk_reverse_charge`: UK (GB) business.
 * - `foreign_b2b`: any other foreign business (export of services), incl. an EU buyer without a valid VAT id.
 * - `domestic`: Serbian (RS) buyer; VAT depends on the seller's VAT status.
 */
export type InvoiceTaxNoteKind = 'eu_reverse_charge' | 'uk_reverse_charge' | 'foreign_b2b' | 'domestic';

export type InvoiceTaxNote = {
  kind: InvoiceTaxNoteKind;
  /** Text of the PDV / VAT box. Empty for a Serbian buyer while the seller VAT status is unknown. */
  note: string;
  /** ISO country the treatment was chosen for. */
  buyerCountry: string;
  /** Normalised buyer VAT id quoted in the note (EU and UK buyers). */
  buyerVatId?: string;
  /** VAT rate in percent included in the amount paid; > 0 only for Serbian buyers while in the VAT system. */
  vatRate: number;
  /** Serbian buyers only. */
  sellerVatStatus?: SellerVatStatus;
  /** SEF (e-faktura) line for final invoices to Serbian buyers. */
  sefNote?: string;
};

const SUPPLIER_COUNTRY = 'RS';

/** EU member states (ISO 3166-1). */
const EU_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT',
  'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
]);

/** VAT-number prefixes of EU member states (Greece uses EL). */
const EU_VAT_PREFIXES = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'ES', 'FI', 'FR', 'HR', 'HU', 'IE', 'IT', 'LT',
  'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
]);

/**
 * Non-EU countries whose business tax ids are commonly written with a 2-letter prefix.
 * XI (Northern Ireland) follows EU rules only for goods, so services to it are UK supplies.
 */
const OTHER_VAT_PREFIXES = new Set([
  'XI', 'GB', 'CH', 'NO', 'LI', 'IS', 'ME', 'BA', 'MK', 'AL', 'TR', 'UA', 'MD', 'AE', 'AU', 'NZ', 'CA', 'US', 'IL',
]);

/** VAT-id prefix → ISO country, for orders placed before checkout stored `buyerCountry`. */
const PREFIX_COUNTRY: Record<string, string> = { EL: 'GR', XI: 'GB' };

/**
 * Accountant must confirm every default text before the first invoice of that kind (docs/LAUNCH-ENV-CHECKLIST.md).
 * Basis: Serbian VAT Law Art. 12(4) (B2B services: place of supply is where the recipient is established,
 * so the supply is outside the scope of Serbian VAT, not an exemption) and Council Directive 2006/112/EC
 * Art. 196 (EU recipient self-accounts VAT).
 */
export const DEFAULT_REVERSE_CHARGE_NOTE =
  'Promet nije predmet oporezivanja PDV-om u Republici Srbiji – mesto prometa usluge je u inostranstvu ' +
  '(član 12. stav 4. ZPDV). PDV obračunava primalac usluge. / ' +
  'Not subject to Serbian VAT – place of supply is abroad (Art. 12(4) Serbian VAT Law). ' +
  'Reverse charge: VAT to be accounted for by the recipient (Art. 196 Council Directive 2006/112/EC).';

/** UK: the business customer accounts for UK VAT on services bought from abroad (VAT Act 1994 s. 8). */
export const DEFAULT_UK_REVERSE_CHARGE_NOTE =
  'Promet nije predmet oporezivanja PDV-om u Republici Srbiji – mesto prometa usluge je u inostranstvu ' +
  '(član 12. stav 4. ZPDV). PDV u Ujedinjenom Kraljevstvu obračunava primalac usluge. / ' +
  'Outside the scope of Serbian VAT – place of supply is abroad (Art. 12(4) Serbian VAT Law). ' +
  'UK reverse charge: the customer accounts for any UK VAT due (section 8 VAT Act 1994).';

export const DEFAULT_FOREIGN_B2B_NOTE =
  'Promet nije predmet oporezivanja PDV-om u Republici Srbiji – mesto prometa usluge je u inostranstvu ' +
  '(član 12. stav 4. ZPDV). / ' +
  'Not subject to Serbian VAT – place of supply is abroad (Art. 12(4) Serbian VAT Law). ' +
  'Any VAT/GST due in the recipient\'s country is accounted for by the recipient.';

/** Serbian buyer, seller outside the VAT system (mali obveznik, čl. 33 ZPDV): no VAT may be charged. */
export const DEFAULT_DOMESTIC_NOT_IN_VAT_NOTE =
  'PDV nije obračunat – izdavalac računa nije obveznik PDV-a (član 33. ZPDV). / ' +
  'No VAT charged – the supplier is not registered for VAT in Serbia (Art. 33 Serbian VAT Law).';

/** Serbian buyer, seller in the VAT system: the amount paid includes VAT at the general rate. */
export function defaultDomesticInVatNote(ratePct: number): string {
  const rate = formatRate(ratePct);
  return (
    `PDV obračunat po stopi od ${rate}% (član 23. ZPDV); iznos za uplatu sadrži PDV. / ` +
    `VAT charged at ${rate}% (Art. 23 Serbian VAT Law); the amount payable includes VAT.`
  );
}

/** SEF line for final invoices to Serbian buyers while in the VAT system. The PDF is not sent to SEF. */
export const DEFAULT_SEF_NOTE =
  'Faktura se izdaje i u Sistemu elektronskih faktura (SEF); ovaj PDF je informativna kopija. / ' +
  'The invoice is also issued in the Serbian e-invoicing system (SEF); this PDF is an informational copy.';

/** RSD clause for Serbian buyers when the document is not in dinars and no exchange rate was supplied. */
export const RSD_CONVERSION_NOTE =
  'Iznos u dinarima obračunava se po srednjem kursu NBS na dan prometa. / ' +
  'The RSD amount is calculated at the National Bank of Serbia middle exchange rate on the date of supply.';

type TaxNoteFields = 'reverseChargeEnabled' | 'reverseChargeNote' | 'foreignB2bNote';
type OptionalTaxFields = 'ukReverseChargeNote' | 'vatStatus' | 'vatStatusNote' | 'domesticVatRate' | 'domesticNote' | 'sefNote';

/** Missing optional fields mean "not configured" (not the live config), so tests stay deterministic. */
export type InvoiceTaxNoteConfig = Pick<typeof config.invoice, TaxNoteFields> &
  Partial<Pick<typeof config.invoice, OptionalTaxFields>>;

function clean(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  return v || undefined;
}

function cleanCountryCode(value: unknown): string | undefined {
  const code = clean(value)?.toUpperCase();
  return code && /^[A-Z]{2}$/.test(code) ? code : undefined;
}

function formatRate(ratePct: number): string {
  return Number.isInteger(ratePct) ? String(ratePct) : ratePct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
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
 * Country that decides the tax treatment: the ISO country chosen at B2B checkout, else (orders placed
 * before checkout asked for it) the VAT-id prefix. Null when neither is known — no tax note.
 */
export function invoiceBuyerCountry(buyer: InvoiceBuyer | undefined | null): string | null {
  const country = cleanCountryCode(buyer?.country);
  if (country) return country;
  const prefix = vatIdCountryPrefix(buyer?.vatId);
  return prefix ? PREFIX_COUNTRY[prefix] ?? prefix : null;
}

/** Foreign business buyer: a known buyer country other than Serbia. */
export function isForeignBusinessBuyer(buyer: InvoiceBuyer | undefined | null): boolean {
  const country = invoiceBuyerCountry(buyer);
  return country !== null && country !== SUPPLIER_COUNTRY;
}

/** EU VAT id in canonical form (`de 123.456.789` → `DE123456789`, Greece `EL…`) when its format is valid for the country. */
export function normalizedEuVatId(country: string, vatId: string | undefined | null): string | null {
  const c = country.toUpperCase();
  if (!EU_COUNTRIES.has(c) || !clean(vatId) || vatIdError(c, vatId) !== null) return null;
  const prefix = c === 'GR' ? 'EL' : c;
  const compact = (vatId as string).replace(/[\s.\-/]/g, '').toUpperCase();
  return compact.startsWith(prefix) ? compact : `${prefix}${compact}`;
}

function normalizedUkVatId(vatId: string | undefined | null): string | undefined {
  const raw = clean(vatId);
  if (!raw || vatIdError('GB', raw) !== null) return undefined;
  const compact = raw.replace(/[\s.\-/]/g, '').toUpperCase();
  return compact.startsWith('GB') ? compact : `GB${compact}`;
}

function withBuyerVatId(note: string, vatId: string | undefined): string {
  return vatId ? `${note} PDV broj primaoca / Customer VAT ID: ${vatId}.` : note;
}

function domesticVatRate(cfg: InvoiceTaxNoteConfig): number {
  const rate = cfg.domesticVatRate ?? 20;
  return Number.isFinite(rate) && rate > 0 && rate < 100 ? rate : 20;
}

function resolveSefNote(cfg: InvoiceTaxNoteConfig, status: SellerVatStatus): string | undefined {
  const raw = (cfg.sefNote ?? '').trim();
  if (raw.toLowerCase() === 'off') return undefined;
  if (raw) return raw;
  return status === 'in_vat_system' ? DEFAULT_SEF_NOTE : undefined;
}

function resolveDomesticTreatment(cfg: InvoiceTaxNoteConfig): InvoiceTaxNote {
  const status = resolveSellerVatStatus(cfg.vatStatus ?? '', cfg.vatStatusNote ?? '');
  const vatRate = status === 'in_vat_system' ? domesticVatRate(cfg) : 0;
  const defaultNote =
    status === 'in_vat_system'
      ? defaultDomesticInVatNote(vatRate)
      : status === 'not_in_vat_system'
        ? DEFAULT_DOMESTIC_NOT_IN_VAT_NOTE
        : '';
  const sefNote = resolveSefNote(cfg, status);
  return {
    kind: 'domestic',
    note: (cfg.domesticNote ?? '').trim() || defaultNote,
    buyerCountry: SUPPLIER_COUNTRY,
    vatRate,
    sellerVatStatus: status,
    ...(sefNote ? { sefNote } : {}),
  };
}

/**
 * The one place the buyer-dependent tax treatment is chosen. Proforma + invoice PDFs, both emails and the
 * stored invoice snapshot (portal printable invoice) all print whatever this returns, so buyer-country
 * rules only need to change here. The seller's own VAT status line is separate
 * (`resolveSellerVatStatusNote` in invoice-legal-notes.ts).
 *
 * `INVOICE_REVERSE_CHARGE_ENABLED=false` switches off the foreign notes only; Serbian buyers keep theirs.
 */
export function resolveInvoiceTaxNote(
  buyer: InvoiceBuyer | undefined | null,
  invoiceConfig: InvoiceTaxNoteConfig = config.invoice,
): InvoiceTaxNote | null {
  const buyerCountry = invoiceBuyerCountry(buyer);
  if (!buyerCountry) return null;
  if (buyerCountry === SUPPLIER_COUNTRY) return resolveDomesticTreatment(invoiceConfig);
  if (!invoiceConfig.reverseChargeEnabled) return null;

  if (EU_COUNTRIES.has(buyerCountry)) {
    const buyerVatId = normalizedEuVatId(buyerCountry, buyer?.vatId);
    if (buyerVatId) {
      const custom = invoiceConfig.reverseChargeNote.trim();
      return {
        kind: 'eu_reverse_charge',
        note: custom || withBuyerVatId(DEFAULT_REVERSE_CHARGE_NOTE, buyerVatId),
        buyerCountry,
        buyerVatId,
        vatRate: 0,
      };
    }
  }
  if (buyerCountry === 'GB') {
    const buyerVatId = normalizedUkVatId(buyer?.vatId);
    const custom = (invoiceConfig.ukReverseChargeNote ?? '').trim();
    return {
      kind: 'uk_reverse_charge',
      note: custom || withBuyerVatId(DEFAULT_UK_REVERSE_CHARGE_NOTE, buyerVatId),
      buyerCountry,
      ...(buyerVatId ? { buyerVatId } : {}),
      vatRate: 0,
    };
  }
  return {
    kind: 'foreign_b2b',
    note: invoiceConfig.foreignB2bNote.trim() || DEFAULT_FOREIGN_B2B_NOTE,
    buyerCountry,
    vatRate: 0,
  };
}

/** NBS middle rate used to show RSD amounts on a document in another currency. */
export type RsdExchangeRate = { rate: number; date?: string };

export type InvoiceTaxSummary = {
  /** Osnovica: the total without VAT. */
  subtotal: number;
  vatRate: number;
  vatAmount: number;
  total: number;
  /** Lines for `documentLegalNotes` (SEF, RSD conversion). */
  extraNotes: string[];
  /** RSD equivalent, only for a Serbian buyer on a non-RSD document with a valid rate. */
  rsd?: { rate: number; date?: string; subtotal: number; vatAmount: number; total: number };
};

function validRate(rate: RsdExchangeRate | undefined | null): rate is RsdExchangeRate {
  return Boolean(rate && Number.isFinite(rate.rate) && rate.rate > 0);
}

/**
 * Amounts and extra notes for one document. The amount paid is VAT-inclusive: VAT is split out with the
 * calculated rate r/(100+r) (16.6667% for 20%), so subtotal + VAT always equals what the buyer paid.
 */
export function invoiceTaxSummary(
  treatment: InvoiceTaxNote | null | undefined,
  opts: { total: number; currency: string; kind: InvoiceDocumentKind; rsdRate?: RsdExchangeRate | null },
): InvoiceTaxSummary {
  const total = Number.isFinite(opts.total) ? opts.total : 0;
  const vatRate = treatment?.vatRate && treatment.vatRate > 0 ? treatment.vatRate : 0;
  const vatAmount = vatRate ? round2((total * vatRate) / (100 + vatRate)) : 0;
  const subtotal = round2(total - vatAmount);
  const summary: InvoiceTaxSummary = { subtotal, vatRate, vatAmount, total, extraNotes: [] };
  if (treatment?.kind !== 'domestic') return summary;

  if (opts.kind === 'invoice' && treatment.sefNote) summary.extraNotes.push(treatment.sefNote);
  const currency = opts.currency.trim().toUpperCase();
  if (currency !== 'RSD') {
    if (validRate(opts.rsdRate)) {
      const { rate, date } = opts.rsdRate;
      const rateText = rate.toFixed(4);
      const on = date ? ` na dan ${date}` : '';
      const onEn = date ? ` on ${date}` : '';
      summary.extraNotes.push(
        `Srednji kurs NBS${on}: 1 ${currency} = ${rateText} RSD. / ` +
          `NBS middle rate${onEn}: 1 ${currency} = ${rateText} RSD.`,
      );
      summary.rsd = {
        rate,
        ...(date ? { date } : {}),
        subtotal: round2(subtotal * rate),
        vatAmount: round2(vatAmount * rate),
        total: round2(total * rate),
      };
    } else {
      summary.extraNotes.push(RSD_CONVERSION_NOTE);
    }
  }
  return summary;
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
