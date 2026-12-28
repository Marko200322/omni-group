import { escapeHtml, formatDateSr, formatMoney } from './invoice-email-template';

export type InvoiceDetail = {
  id?: string;
  invoice_number?: string;
  total_amount?: number | string;
  amount?: number | string;
  currency?: string;
  status?: string;
  line_items?: Array<{ description?: string; amount?: number; quantity?: number }>;
  created_at?: string;
  paid_at?: string | null;
  billing_details?: {
    clientName?: string;
    clientEmail?: string;
    planName?: string;
    planSlug?: string;
    billingCycle?: string;
    documentKind?: string;
    receiptType?: string;
    periodStart?: string | null;
    periodEnd?: string | null;
    supplyDate?: string | null;
    paymentReference?: string | null;
    /** e.g. `Bank transfer`, `PayPal`, `Card (Stripe)`. */
    paymentMethod?: string | null;
    /** Provider transaction id (PayPal capture id). */
    paymentTransactionId?: string | null;
    placeOfIssue?: string | null;
    legalNotes?: string[] | null;
    buyerCompany?: string | null;
    buyerVatId?: string | null;
    buyerBillingAddress?: string | null;
    buyerCountry?: string | null;
    taxNote?: string | null;
    /** Serbian buyer while the seller is in the VAT system: VAT included in the total. */
    vatRate?: number | null;
    vatAmount?: number | null;
    subtotal?: number | null;
    issuer?: {
      companyLegalName?: string | null;
      companyTaxId?: string | null;
      companyRegistrationNumber?: string | null;
      companyAddress?: string | null;
    } | null;
  } | null;
};

const BRAND = 'Omni Group Tech';
const SITE = 'omnigrouptech.com';
const SUPPORT_EMAIL = 'hello@omnigrouptech.com';

/** Static copy of the navbar mark (components/brand/OmniGroupLogoMark.tsx); keep the geometry in sync. */
const LOGO_MARK_SVG = `<svg viewBox="0 0 48 48" width="52" height="52" role="img" aria-label="${BRAND}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="og-ring" x1="8%" y1="0%" x2="92%" y2="100%">
      <stop offset="0%" stop-color="#a78bfa"/><stop offset="45%" stop-color="#8b5cf6"/><stop offset="100%" stop-color="#22d3ee"/>
    </linearGradient>
    <radialGradient id="og-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.18"/><stop offset="70%" stop-color="#22d3ee" stop-opacity="0.05"/><stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <circle cx="24" cy="24" r="23" fill="url(#og-glow)"/>
  <circle cx="24" cy="24" r="17" fill="none" stroke="url(#og-ring)" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="72 28"/>
  <circle cx="24" cy="24" r="11" fill="none" stroke="#22d3ee" stroke-width="1.25" stroke-opacity="0.45"/>
  <line x1="24" y1="24" x2="24" y2="7" stroke="#8b5cf6" stroke-width="0.75" stroke-opacity="0.35"/>
  <line x1="24" y1="24" x2="38.72" y2="32.5" stroke="#22d3ee" stroke-width="0.75" stroke-opacity="0.35"/>
  <line x1="24" y1="24" x2="9.28" y2="32.5" stroke="#34d399" stroke-width="0.75" stroke-opacity="0.35"/>
  <circle cx="24" cy="7" r="2.8" fill="#8b5cf6"/>
  <circle cx="38.72" cy="32.5" r="2.8" fill="#22d3ee"/>
  <circle cx="9.28" cy="32.5" r="2.8" fill="#34d399"/>
  <circle cx="24" cy="24" r="5.5" fill="#0a0e18" stroke="url(#og-ring)" stroke-width="1.5"/>
</svg>`;

const RECEIPT_NOTE =
  'Potvrda o uplati – nije poreska faktura (podaci o izdavaocu nisu podešeni). / ' +
  'Payment receipt – not a tax invoice (company tax identity was not configured when this was issued).';

type Row = [label: string, value: string | null | undefined];

function present(rows: Row[]): Array<[string, string]> {
  return rows
    .filter(([, value]) => typeof value === 'string' && value.trim())
    .map(([label, value]) => [label, String(value).trim()]);
}

function rowsHtml(rows: Array<[string, string]>): string {
  return rows
    .map(([label, value]) => `<p class="row"><span class="lbl">${escapeHtml(label)}:</span> ${escapeHtml(value)}</p>`)
    .join('');
}

function regionName(code: string, locale: string): string | undefined {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'region' }).of(code);
    return name && name !== code ? name : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `Nemačka / Germany (DE)`. Older snapshots stored the buyer's VAT-number prefix here (e.g. `EL`),
 * which is not a region code and is skipped.
 */
export function buyerCountryLabel(code: string | null | undefined): string | undefined {
  const c = code?.trim().toUpperCase();
  if (!c || !/^[A-Z]{2}$/.test(c)) return undefined;
  const en = regionName(c, 'en');
  if (!en) return undefined;
  const sr = regionName(c, 'sr-Latn');
  return sr && sr !== en ? `${sr} / ${en} (${c})` : `${en} (${c})`;
}

function amountText(amount: number, currency: string): string {
  return formatMoney(Number.isFinite(amount) ? amount : 0, currency);
}

function finiteNumber(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

function rateText(rate: number): string {
  return Number.isInteger(rate) ? String(rate) : rate.toFixed(2);
}

/** Printable HTML invoice/receipt for the client dashboard (billing_details snapshot from Atina). */
export function renderPrintableInvoice(inv: InvoiceDetail, viewerEmail: string): string {
  const currency = (inv.currency ?? 'EUR').toUpperCase();
  const total = Number(inv.total_amount ?? inv.amount ?? 0);
  const details = inv.billing_details ?? {};
  const vatAmount = finiteNumber(details.vatAmount) ?? 0;
  const vatRate = finiteNumber(details.vatRate) ?? 0;
  const hasVat = vatAmount > 0 && vatRate > 0;
  const subtotal = hasVat ? finiteNumber(details.subtotal) ?? total - vatAmount : total;
  const lines =
    Array.isArray(inv.line_items) && inv.line_items.length > 0
      ? inv.line_items
      : [{ description: 'Subscription / service', amount: total, quantity: 1 }];
  const period =
    details.periodStart && details.periodEnd && formatDateSr(details.periodStart) !== formatDateSr(details.periodEnd)
      ? `Period usluge / Service period: ${formatDateSr(details.periodStart)} – ${formatDateSr(details.periodEnd)}`
      : '';
  const rows = lines
    .map((li, i) => {
      const amt = Number(li.amount ?? 0);
      const qty = Number(li.quantity ?? 1) || 1;
      const detail = i === 0 && period ? `<div class="detail">${escapeHtml(period)}</div>` : '';
      return `<tr>
        <td class="num muted">${i + 1}</td>
        <td><strong>${escapeHtml(li.description ?? 'Item')}</strong>${detail}</td>
        <td class="r">${qty}</td>
        <td class="r">${escapeHtml(amountText(amt, currency))}</td>
        <td class="r"><strong>${escapeHtml(amountText(amt * qty, currency))}</strong></td>
      </tr>`;
    })
    .join('');

  const clientName = details.clientName ?? 'Client';
  const clientEmail = details.clientEmail ?? viewerEmail;
  const number = inv.invoice_number ?? inv.id?.slice(0, 8) ?? 'invoice';
  const issued = inv.created_at ? formatDateSr(inv.created_at) : '—';
  const supplySource = details.supplyDate ?? details.periodStart ?? inv.created_at;
  const supplied = supplySource ? formatDateSr(supplySource) : '';
  const isReceipt = details.documentKind === 'payment_receipt';
  const docLabel = isReceipt ? 'Payment receipt' : 'Invoice';
  const docLabelSr = isReceipt ? 'Potvrda o uplati' : 'Faktura';
  const status = String(inv.status ?? 'issued').toLowerCase();
  const statusLabel = status === 'paid' ? 'Plaćeno · Paid' : status.toUpperCase();

  const issuer = details.issuer ?? {};
  const sellerName = issuer.companyLegalName?.trim() || BRAND;
  const sellerRows = present([
    ['Adresa / Address', issuer.companyAddress],
    ['PIB / Tax ID', issuer.companyTaxId],
    ['Matični broj / Reg. no.', issuer.companyRegistrationNumber],
  ]);
  const buyerCompany = details.buyerCompany?.trim();
  const buyerName = buyerCompany || clientName;
  const buyerRows = present([
    ['Kontakt / Contact', buyerCompany && clientName !== buyerCompany ? clientName : null],
    ['Adresa / Address', details.buyerBillingAddress],
    ['Država / Country', buyerCountryLabel(details.buyerCountry)],
    ['PIB / PDV broj / VAT ID', details.buyerVatId],
    ['E-pošta / Email', clientEmail],
  ]);
  const meta = (
    [
      ['Datum izdavanja', 'Date of issue', issued],
      ['Mesto izdavanja', 'Place of issue', details.placeOfIssue],
      ['Datum prometa', 'Date of supply', supplied],
      ['Valuta', 'Currency', currency],
    ] as Array<[string, string, string | null | undefined]>
  ).filter(([, , value]) => typeof value === 'string' && value.trim());
  const paymentRows = present([
    ['Status', statusLabel],
    ['Način plaćanja / Payment method', details.paymentMethod],
    ['Datum plaćanja / Date of payment', inv.paid_at ? formatDateSr(inv.paid_at) : null],
    ['ID transakcije / Transaction ID', details.paymentTransactionId],
    ['Poziv na broj / Payment reference', details.paymentReference ?? number],
  ]);
  const taxNote = typeof details.taxNote === 'string' ? details.taxNote.trim() : '';
  const legalNotes = Array.isArray(details.legalNotes)
    ? details.legalNotes.filter((n) => typeof n === 'string' && n.trim())
    : isReceipt
      ? [RECEIPT_NOTE]
      : [];
  const footerCompany = [
    sellerName,
    issuer.companyAddress?.trim(),
    issuer.companyTaxId?.trim() && `PIB ${issuer.companyTaxId.trim()}`,
    issuer.companyRegistrationNumber?.trim() && `MB ${issuer.companyRegistrationNumber.trim()}`,
  ].filter(Boolean) as string[];

  return `<!DOCTYPE html>
<html lang="sr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docLabel)} ${escapeHtml(number)} · ${BRAND}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; margin: 0; background: #f1f5f9; color: #1e293b; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .page { max-width: 800px; margin: 32px auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; }
    .band { height: 7px; background: linear-gradient(90deg, #8b5cf6, #22d3ee); }
    .inner { padding: 28px 36px 24px; }
    header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding-bottom: 16px; border-bottom: 2px solid; border-image: linear-gradient(90deg, #8b5cf6, #22d3ee) 1; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .wordmark { font-size: 24px; font-weight: 800; letter-spacing: -0.01em; color: #6d28d9; background: linear-gradient(90deg, #6d28d9, #8b5cf6 55%, #0891b2); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
    .contact { font-size: 12px; color: #64748b; margin-top: 2px; }
    .title { text-align: right; }
    .title h1 { margin: 0; font-size: 26px; font-weight: 800; color: #6d28d9; letter-spacing: 0.02em; text-transform: uppercase; }
    .title .en { font-size: 12px; color: #64748b; }
    .title .no { font-size: 14px; font-weight: 700; color: #0f172a; margin-top: 4px; }
    .pill { display: inline-block; margin-top: 6px; padding: 3px 10px; border-radius: 999px; border: 1px solid #8b5cf6; background: #f5f3ff; color: #6d28d9; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
    .meta { display: grid; grid-template-columns: repeat(${meta.length || 1}, 1fr); margin-top: 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; }
    .meta div { padding: 10px 12px; }
    .meta div + div { border-left: 1px solid #e2e8f0; }
    .cap { font-size: 9px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #6d28d9; }
    .cap small { display: block; font-size: 9px; font-weight: 400; letter-spacing: 0; text-transform: none; color: #64748b; }
    .meta strong { display: block; margin-top: 3px; font-size: 14px; color: #0f172a; }
    .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 14px; }
    .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; }
    .card .cap { border-left: 3px solid #8b5cf6; padding-left: 8px; }
    .card.buyer .cap { border-left-color: #22d3ee; }
    .card h2 { margin: 10px 0 4px; font-size: 15px; color: #0f172a; }
    .row { margin: 2px 0; font-size: 12.5px; color: #0f172a; }
    .lbl { color: #64748b; }
    table { width: 100%; border-collapse: collapse; margin-top: 18px; font-size: 13px; }
    thead th { background: #8b5cf6; color: #fff; padding: 7px 10px; text-align: left; font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase; }
    thead th small { display: block; font-size: 9.5px; font-weight: 400; letter-spacing: 0; text-transform: none; }
    tbody td { padding: 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; color: #0f172a; }
    tbody tr:nth-child(even) td { background: #faf8ff; }
    .r { text-align: right; }
    .num { width: 32px; text-align: center; }
    .muted { color: #64748b; }
    .detail { font-size: 11.5px; color: #64748b; margin-top: 2px; }
    .boxes { display: grid; grid-template-columns: 1fr 260px; gap: 14px; margin-top: 16px; align-items: start; }
    .pay { background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 8px; padding: 12px 14px; }
    .pay .cap { color: #0891b2; border-left: 3px solid #0891b2; padding-left: 8px; margin-bottom: 8px; }
    .totals { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; }
    .totals .line { display: flex; justify-content: space-between; font-size: 12.5px; color: #64748b; }
    .totals .grand { margin-top: 10px; background: #f5f3ff; border-left: 3px solid #8b5cf6; border-radius: 6px; padding: 8px 10px; }
    .totals .grand strong { display: block; text-align: right; font-size: 20px; color: #6d28d9; }
    .notes { margin-top: 18px; }
    .notes > .cap { border-left: 3px solid #8b5cf6; padding-left: 8px; }
    .tax { margin-top: 8px; background: #f5f3ff; border-left: 3px solid #8b5cf6; border-radius: 6px; padding: 8px 12px; font-size: 12.5px; color: #0f172a; }
    .tax .cap { margin-bottom: 3px; }
    .notes ul { margin: 8px 0 0; padding-left: 18px; font-size: 12px; color: #1e293b; }
    .notes li::marker { color: #8b5cf6; }
    footer { margin-top: 22px; padding-top: 8px; border-top: 1px solid; border-image: linear-gradient(90deg, #8b5cf6, #22d3ee) 1; font-size: 11px; color: #64748b; }
    .actions { margin: 0 auto 32px; max-width: 800px; display: flex; gap: 12px; }
    .actions button, .actions a { font-size: 13px; padding: 8px 14px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; text-decoration: none; color: #0f172a; cursor: pointer; }
    .actions button { background: #8b5cf6; border-color: #8b5cf6; color: #fff; }
    @media print { @page { size: A4; margin: 10mm; } .actions { display: none; } body { background: #fff; } .page { border: none; margin: 0; border-radius: 0; } .wordmark { background: none; -webkit-text-fill-color: #6d28d9; } }
  </style>
</head>
<body>
  <div class="page">
    <div class="band"></div>
    <div class="inner">
      <header>
        <div class="brand">
          ${LOGO_MARK_SVG}
          <div>
            <div class="wordmark">${BRAND}</div>
            <div class="contact">${SITE} · ${SUPPORT_EMAIL}</div>
          </div>
        </div>
        <div class="title">
          <h1>${escapeHtml(docLabelSr)}</h1>
          <div class="en">${escapeHtml(docLabel)}</div>
          <div class="no">Br. / No. ${escapeHtml(number)}</div>
          <span class="pill">${escapeHtml(statusLabel)}</span>
        </div>
      </header>
      <section class="meta">
        ${meta
          .map(
            ([sr, en, value]) =>
              `<div><div class="cap">${escapeHtml(sr)}<small>${escapeHtml(en)}</small></div><strong>${escapeHtml(String(value))}</strong></div>`,
          )
          .join('')}
      </section>
      <section class="parties">
        <div class="card">
          <div class="cap">Prodavac<small>Seller</small></div>
          <h2>${escapeHtml(sellerName)}</h2>
          ${rowsHtml(sellerRows)}
        </div>
        <div class="card buyer">
          <div class="cap">Kupac<small>Buyer</small></div>
          <h2>${escapeHtml(buyerName)}</h2>
          ${rowsHtml(buyerRows)}
        </div>
      </section>
      <table>
        <thead>
          <tr>
            <th class="num">#</th>
            <th>Opis<small>Description</small></th>
            <th class="r">Kol.<small>Qty</small></th>
            <th class="r">${hasVat ? 'Cena sa PDV<small>Unit price incl. VAT</small>' : 'Cena<small>Unit price</small>'}</th>
            <th class="r">${hasVat ? 'Iznos sa PDV<small>Amount incl. VAT</small>' : 'Iznos<small>Amount</small>'}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <section class="boxes">
        <div class="pay">
          <div class="cap">Plaćanje<small>Payment</small></div>
          ${rowsHtml(paymentRows)}
        </div>
        <div class="totals">
          <div class="line"><span>Osnovica / Subtotal</span><span>${escapeHtml(amountText(subtotal, currency))}</span></div>
          ${hasVat ? `<div class="line"><span>PDV ${rateText(vatRate)}% / VAT ${rateText(vatRate)}%</span><span>${escapeHtml(amountText(vatAmount, currency))}</span></div>` : ''}
          <div class="grand"><div class="cap">Ukupno<small>Total</small></div><strong>${escapeHtml(amountText(total, currency))}</strong></div>
        </div>
      </section>
      ${
        taxNote || legalNotes.length
          ? `<section class="notes">
        <div class="cap">Napomene<small>Notes</small></div>
        ${taxNote ? `<div class="tax"><div class="cap">PDV / VAT</div>${escapeHtml(taxNote)}</div>` : ''}
        ${legalNotes.length ? `<ul>${legalNotes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>` : ''}
      </section>`
          : ''
      }
      <footer>
        ${escapeHtml(footerCompany.join(' · '))}<br/>${SITE} · ${SUPPORT_EMAIL}
      </footer>
    </div>
  </div>
  <div class="actions">
    <button type="button" onclick="window.print()">Print / Save PDF</button>
    <a href="/dashboard/billing">Back to billing</a>
  </div>
</body>
</html>`;
}
