import PDFDocument from 'pdfkit';
import { drawOmniLogoMark, INVOICE_COLORS as C } from './invoice-pdf-brand';
import { useInvoicePdfFonts, type PdfTextWriter } from './invoice-pdf-fonts';
import type { InvoiceDocumentKind } from './invoice-legal-notes';

/** Bilingual label: Serbian first (legal language of the document), English for foreign buyers. */
export type BiLabel = { sr: string; en: string };
export type LabeledValue = { label: BiLabel; value: string; strong?: boolean };

export type InvoiceDocumentParty = {
  heading: BiLabel;
  name: string;
  rows: LabeledValue[];
  /**
   * E-signature placement tag (e.g. a Yousign smart anchor), printed invisibly under the rows. The card
   * grows by {@link SIGNATURE_FIELD_H} so the provider's signature field fits inside it.
   */
  signatureAnchor?: string;
};

/** Annex appended on its own pages (e.g. the data processing agreement), with its own numbered clauses. */
export type InvoiceDocumentAnnex = { title: BiLabel; reference: string; sections: InvoiceDocumentSection[] };

export type InvoiceDocumentItem = {
  description: string;
  detail?: string;
  quantity: number;
  unitPrice: number;
};

/** Extra rows between subtotal and total (e.g. VAT once domestic VAT is charged). */
export type InvoiceDocumentTaxLine = { label: BiLabel; amount: number };

/** Totals in a second currency (RSD equivalent for Serbian buyers), printed under the subtotal/VAT rows. */
export type InvoiceDocumentEquivalent = { currency: string; rows: Array<{ label: BiLabel; amount: number }> };

/** Contract clause: Serbian and English paragraphs side by side, paired by index. */
export type InvoiceDocumentSection = { heading: BiLabel; sr: string[]; en: string[] };

/** Contract documents (order form, enterprise agreement, partner agreement) share the invoice layout. */
export type ContractDocumentKind = 'order_form' | 'enterprise_agreement' | 'partner_agreement';

export type InvoiceDocumentModel = {
  kind: InvoiceDocumentKind | ContractDocumentKind;
  title: BiLabel;
  number: string;
  status?: BiLabel;
  brandName: string;
  website?: string;
  email?: string;
  meta: LabeledValue[];
  seller: InvoiceDocumentParty;
  buyer: InvoiceDocumentParty;
  currency: string;
  items: InvoiceDocumentItem[];
  /** Item prices include VAT (VAT is split out under the subtotal). */
  itemsIncludeVat?: boolean;
  subtotal: number;
  taxLines?: InvoiceDocumentTaxLine[];
  equivalent?: InvoiceDocumentEquivalent;
  total: number;
  totalLabel: BiLabel;
  payment: { heading: BiLabel; rows: LabeledValue[]; note?: string };
  /** Payment box spans the full width and the totals box is not drawn. */
  hideTotals?: boolean;
  sections?: InvoiceDocumentSection[];
  /** Seller / buyer signature or acceptance cards, drawn last in the same card style as the parties. */
  signatures?: { seller: InvoiceDocumentParty; buyer: InvoiceDocumentParty };
  annexes?: InvoiceDocumentAnnex[];
  /** Diagonal watermark on every page (contracts whose wording is not yet approved by counsel). */
  draftStamp?: string;
  taxNote?: string;
  legalNotes: string[];
  footerLines: string[];
};

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const M = 42;
const CW = PAGE_W - 2 * M;
const TOP = 40;
export const SIGNATURE_FIELD_H = 46;
const FOOTER_TOP = PAGE_H - 62;
const BOTTOM_LIMIT = FOOTER_TOP - 12;

export function formatInvoiceAmount(amount: number): string {
  const n = Number.isFinite(amount) ? amount : 0;
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function inlineLabel(label: BiLabel): string {
  return label.en && label.en !== label.sr ? `${label.sr} / ${label.en}` : label.sr;
}

function formatQuantity(q: number): string {
  return Number.isInteger(q) ? String(q) : q.toFixed(2);
}

type TextStyle = {
  width: number;
  size: number;
  bold?: boolean;
  color?: string | PDFKit.PDFGradient;
  align?: 'left' | 'right' | 'center';
  lineGap?: number;
  lineBreak?: boolean;
};

class InvoicePainter {
  y = TOP;

  constructor(
    private readonly doc: PDFKit.PDFDocument,
    private readonly write: PdfTextWriter,
  ) {}

  text(value: string, x: number, y: number, style: TextStyle): number {
    const { doc } = this;
    doc.fontSize(style.size).fillColor(style.color ?? C.text);
    doc.x = x;
    doc.y = y;
    this.write(value, {
      width: style.width,
      align: style.align,
      lineGap: style.lineGap ?? 1,
      bold: style.bold,
      ...(style.lineBreak === false ? { lineBreak: false } : {}),
    });
    return doc.y;
  }

  height(value: string, style: TextStyle): number {
    this.write.useFont(style.bold);
    this.doc.fontSize(style.size);
    const h = this.doc.heightOfString(value || ' ', { width: style.width, lineGap: style.lineGap ?? 1 });
    this.write.useFont(false);
    return h;
  }

  width(value: string, size: number, bold?: boolean): number {
    this.write.useFont(bold);
    this.doc.fontSize(size);
    const w = this.doc.widthOfString(value);
    this.write.useFont(false);
    return w;
  }

  /** Two-line bilingual label: Serbian (bold) over English (muted). Returns the y below it. */
  label(label: BiLabel, x: number, y: number, width: number, color: string = C.violetDeep, align: TextStyle['align'] = 'left'): number {
    const after = this.text(label.sr.toUpperCase(), x, y, { width, size: 6.8, bold: true, color, align });
    if (!label.en || label.en === label.sr) return after;
    return this.text(label.en, x, after, { width, size: 6.6, color: C.muted, align });
  }

  /** `PIB / Tax ID: value` with a muted label and ink value. */
  row(item: LabeledValue, x: number, y: number, width: number, size = 8.4): number {
    const { doc } = this;
    doc.fontSize(size);
    doc.x = x;
    doc.y = y;
    doc.fillColor(C.muted);
    this.write(`${inlineLabel(item.label)}: `, { width, continued: true, lineGap: 1.5 });
    doc.fillColor(C.ink);
    this.write(item.value, { bold: item.strong, lineGap: 1.5 });
    return doc.y;
  }

  rowHeight(item: LabeledValue, width: number, size = 8.4): number {
    return this.height(`${inlineLabel(item.label)}: ${item.value}`, { width, size, bold: item.strong, lineGap: 1.5 });
  }

  ensure(space: number): void {
    if (this.y + space <= BOTTOM_LIMIT) return;
    this.doc.addPage();
    this.y = TOP;
  }

  sectionBar(x: number, y: number, h: number, color: string): void {
    this.doc.roundedRect(x, y, 3, h, 1.5).fill(color);
  }
}

function drawHeader(p: InvoicePainter, doc: PDFKit.PDFDocument, m: InvoiceDocumentModel): void {
  drawOmniLogoMark(doc, M, 30, 50);

  const wordX = M + 60;
  const wordW = 230;
  const wordmark = doc.linearGradient(wordX, 0, wordX + p.width(m.brandName, 19, true), 0);
  wordmark.stop(0, C.violetDeep).stop(0.55, C.violet).stop(1, C.cyanDeep);
  p.text(m.brandName, wordX, 36, { width: wordW, size: 19, bold: true, color: wordmark, lineBreak: false });
  const contact = [m.website?.replace(/^https?:\/\//, ''), m.email].filter(Boolean).join('  ·  ');
  if (contact) p.text(contact, wordX, 62, { width: wordW + 40, size: 8.5, color: C.muted });

  const rightX = M + CW / 2;
  const rightW = CW / 2;
  let y = p.text(m.title.sr.toUpperCase(), rightX, 30, { width: rightW, size: 20, bold: true, color: C.violetDeep, align: 'right' });
  y = p.text(m.title.en, rightX, y - 1, { width: rightW, size: 9.5, color: C.muted, align: 'right' });
  y = p.text(`Br. / No.  ${m.number}`, rightX, y + 3, { width: rightW, size: 10.5, bold: true, color: C.ink, align: 'right' });

  if (m.status) {
    const label = `${m.status.sr} · ${m.status.en}`.toUpperCase();
    const w = p.width(label, 6.8, true) + 14;
    const pillX = M + CW - w;
    const pillY = y + 4;
    doc.roundedRect(pillX, pillY, w, 14, 7).fillAndStroke(C.violetTint, C.violet);
    p.text(label, pillX, pillY + 3.6, { width: w, size: 6.8, bold: true, color: C.violetDeep, align: 'center', lineBreak: false });
  }

  const ruleY = 104;
  const rule = doc.linearGradient(M, 0, M + CW, 0);
  rule.stop(0, C.violet).stop(1, C.cyan);
  doc.rect(M, ruleY, CW, 1.6).fill(rule);
  p.y = ruleY + 12;
}

function drawMeta(p: InvoicePainter, doc: PDFKit.PDFDocument, meta: LabeledValue[]): void {
  if (!meta.length) return;
  const cellW = CW / meta.length;
  const pad = 10;
  const valueHeights = meta.map((cell) => p.height(cell.value, { width: cellW - 2 * pad, size: 9.6, bold: true }));
  const h = 30 + Math.max(...valueHeights) + 8;
  doc.roundedRect(M, p.y, CW, h, 6).fillAndStroke('#f8fafc', C.border);
  meta.forEach((cell, i) => {
    const x = M + i * cellW;
    if (i > 0) doc.moveTo(x, p.y + 8).lineTo(x, p.y + h - 8).lineWidth(0.6).stroke(C.border);
    const after = p.label(cell.label, x + pad, p.y + 8, cellW - 2 * pad);
    p.text(cell.value, x + pad, after + 2, { width: cellW - 2 * pad, size: 9.6, bold: true, color: C.ink });
  });
  p.y += h + 12;
}

function partyHeight(p: InvoicePainter, party: InvoiceDocumentParty, innerW: number): number {
  let h = 12 + 18 + p.height(party.name, { width: innerW, size: 10.5, bold: true }) + 4;
  for (const row of party.rows) h += p.rowHeight(row, innerW);
  return h + 10 + (party.signatureAnchor ? SIGNATURE_FIELD_H : 0);
}

function drawParty(p: InvoicePainter, doc: PDFKit.PDFDocument, party: InvoiceDocumentParty, x: number, w: number, h: number, accent: string): void {
  const top = p.y;
  const pad = 12;
  const innerW = w - 2 * pad;
  doc.roundedRect(x, top, w, h, 6).lineWidth(0.8).stroke(C.border);
  p.sectionBar(x + pad, top + 11, 16, accent);
  p.label(party.heading, x + pad + 8, top + 10, innerW - 8);
  let y = p.text(party.name, x + pad, top + 12 + 20, { width: innerW, size: 10.5, bold: true, color: C.ink });
  y += 3;
  for (const row of party.rows) y = p.row(row, x + pad, y, innerW);
  if (party.signatureAnchor) {
    p.text(party.signatureAnchor, x + pad, y + 4, { width: innerW, size: 4, color: '#ffffff', lineBreak: false });
  }
}

function drawParties(
  p: InvoicePainter,
  doc: PDFKit.PDFDocument,
  parties: { seller: InvoiceDocumentParty; buyer: InvoiceDocumentParty },
): void {
  const gap = 14;
  const w = (CW - gap) / 2;
  const innerW = w - 24;
  const h = Math.max(partyHeight(p, parties.seller, innerW), partyHeight(p, parties.buyer, innerW));
  p.ensure(h);
  drawParty(p, doc, parties.seller, M, w, h, C.violet);
  drawParty(p, doc, parties.buyer, M + w + gap, w, h, C.cyan);
  p.y += h + 16;
}

type Column = { label: BiLabel; width: number; align: 'left' | 'right' | 'center'; pad: number };

function itemColumns(currency: string, includeVat = false): Column[] {
  const priceW = includeVat ? 100 : 92;
  const amountW = includeVat ? 102 : 96;
  const fixed = 26 + 48 + priceW + amountW;
  const withVat = includeVat ? ' sa PDV' : '';
  const withVatEn = includeVat ? ' incl. VAT' : '';
  return [
    { label: { sr: '#', en: '' }, width: 26, align: 'center', pad: 3 },
    { label: { sr: 'Opis', en: 'Description' }, width: CW - fixed, align: 'left', pad: 7 },
    { label: { sr: 'Kol.', en: 'Qty' }, width: 48, align: 'right', pad: 7 },
    { label: { sr: `Cena${withVat} (${currency})`, en: `Unit price${withVatEn}` }, width: priceW, align: 'right', pad: 7 },
    { label: { sr: `Iznos${withVat} (${currency})`, en: `Amount${withVatEn}` }, width: amountW, align: 'right', pad: 7 },
  ];
}

function drawTableHeader(p: InvoicePainter, doc: PDFKit.PDFDocument, cols: Column[]): void {
  const h = 26;
  doc.save();
  doc.roundedRect(M, p.y, CW, h, 5).fill(C.violet);
  doc.restore();
  let x = M;
  for (const col of cols) {
    const { pad } = col;
    p.text(col.label.sr.toUpperCase(), x + pad, p.y + 5, { width: col.width - 2 * pad, size: 7, bold: true, color: '#ffffff', align: col.align });
    if (col.label.en) {
      p.text(col.label.en, x + pad, p.y + 14, { width: col.width - 2 * pad, size: 6.6, color: '#ffffff', align: col.align });
    }
    x += col.width;
  }
  p.y += h;
}

function drawItems(p: InvoicePainter, doc: PDFKit.PDFDocument, m: InvoiceDocumentModel): void {
  const cols = itemColumns(m.currency.toUpperCase(), m.itemsIncludeVat);
  p.ensure(26 + 40);
  drawTableHeader(p, doc, cols);
  const descPad = cols[1].pad;
  const descW = cols[1].width - 2 * descPad;
  m.items.forEach((item, i) => {
    const descH = p.height(item.description, { width: descW, size: 9, bold: true })
      + (item.detail ? p.height(item.detail, { width: descW, size: 7.6 }) + 1 : 0);
    const h = Math.max(descH, 11) + 2 * 8;
    if (p.y + h > BOTTOM_LIMIT) {
      doc.addPage();
      p.y = TOP;
      drawTableHeader(p, doc, cols);
    }
    if (i % 2 === 1) doc.rect(M, p.y, CW, h).fill(C.zebra);
    doc.moveTo(M, p.y + h).lineTo(M + CW, p.y + h).lineWidth(0.6).stroke(C.border);
    const cells = [
      String(i + 1),
      '',
      formatQuantity(item.quantity),
      formatInvoiceAmount(item.unitPrice),
      formatInvoiceAmount(item.unitPrice * item.quantity),
    ];
    let x = M;
    cols.forEach((col, c) => {
      if (c === 1) {
        const after = p.text(item.description, x + descPad, p.y + 8, { width: descW, size: 9, bold: true, color: C.ink });
        if (item.detail) p.text(item.detail, x + descPad, after + 1, { width: descW, size: 7.6, color: C.muted });
      } else {
        p.text(cells[c], x + col.pad, p.y + 8, {
          width: col.width - 2 * col.pad,
          size: 9,
          bold: c === 4,
          color: c === 0 ? C.muted : C.ink,
          align: col.align,
        });
      }
      x += col.width;
    });
    p.y += h;
  });
  p.y += 14;
}

function paymentBoxHeight(p: InvoicePainter, payment: InvoiceDocumentModel['payment'], innerW: number): number {
  let h = 12 + 22;
  for (const row of payment.rows) h += p.rowHeight(row, innerW, 8.6);
  if (payment.note) h += 6 + p.height(payment.note, { width: innerW, size: 7.6, lineGap: 1.5 });
  return h + 10;
}

function totalsBoxHeight(m: InvoiceDocumentModel): number {
  const equivalentRows = m.equivalent?.rows.length ? m.equivalent.rows.length + 1 : 0;
  return 12 + 16 * (1 + (m.taxLines?.length ?? 0) + equivalentRows) + 8 + 44;
}

function drawTotalsAndPayment(p: InvoicePainter, doc: PDFKit.PDFDocument, m: InvoiceDocumentModel): void {
  const { payment } = m;
  const gap = 14;
  const totalsW = m.hideTotals ? 0 : 222;
  const payW = m.hideTotals ? CW : CW - totalsW - gap;
  const payInner = payW - 24;
  const payH = paymentBoxHeight(p, payment, payInner);
  const totH = m.hideTotals ? 0 : totalsBoxHeight(m);
  p.ensure(Math.max(payH, totH));
  const top = p.y;
  const cur = m.currency.toUpperCase();

  doc.roundedRect(M, top, payW, payH, 6).fillAndStroke(C.cyanTint, '#a5f3fc');
  p.sectionBar(M + 12, top + 11, 16, C.cyanDeep);
  p.label(payment.heading, M + 20, top + 10, payInner - 8, C.cyanDeep);
  let y = top + 12 + 22;
  for (const row of payment.rows) y = p.row(row, M + 12, y, payInner, 8.6);
  if (payment.note) p.text(payment.note, M + 12, y + 6, { width: payInner, size: 7.6, color: C.muted, lineGap: 1.5 });
  if (m.hideTotals) {
    p.y = top + payH + 16;
    return;
  }

  const tx = M + CW - totalsW;
  doc.roundedRect(tx, top, totalsW, totH, 6).lineWidth(0.8).stroke(C.border);
  const lineRow = (label: BiLabel, amount: number, rowY: number, currency = cur) => {
    p.text(inlineLabel(label), tx + 12, rowY, { width: totalsW - 110, size: 8.4, color: C.muted });
    p.text(`${formatInvoiceAmount(amount)} ${currency}`, tx + totalsW - 112, rowY, { width: 100, size: 9, color: C.ink, align: 'right' });
  };
  let ry = top + 12;
  lineRow({ sr: 'Osnovica', en: 'Subtotal' }, m.subtotal, ry);
  for (const tax of m.taxLines ?? []) {
    ry += 16;
    lineRow(tax.label, tax.amount, ry);
  }
  if (m.equivalent?.rows.length) {
    ry += 16;
    doc.moveTo(tx + 12, ry + 4).lineTo(tx + totalsW - 12, ry + 4).lineWidth(0.6).stroke(C.border);
    p.text(`Protivvrednost / Equivalent (${m.equivalent.currency})`.toUpperCase(), tx + 12, ry + 7, {
      width: totalsW - 24,
      size: 6.6,
      bold: true,
      color: C.violetDeep,
    });
    for (const row of m.equivalent.rows) {
      ry += 16;
      lineRow(row.label, row.amount, ry, m.equivalent.currency);
    }
  }
  const bandY = top + totH - 50;
  doc.save();
  doc.roundedRect(tx + 6, bandY, totalsW - 12, 44, 5).fill(C.violetTint);
  doc.restore();
  p.sectionBar(tx + 6, bandY, 44, C.violet);
  p.label(m.totalLabel, tx + 16, bandY + 8, totalsW - 30);
  p.text(`${formatInvoiceAmount(m.total)} ${cur}`, tx + 16, bandY + 24, { width: totalsW - 32, size: 14, bold: true, color: C.violetDeep, align: 'right' });

  p.y = top + Math.max(payH, totH) + 16;
}

/** Numbered clauses: bilingual heading with the section bar, then SR | EN columns paired per paragraph. */
function drawSections(p: InvoicePainter, sections: InvoiceDocumentSection[]): void {
  const gap = 18;
  const colW = (CW - 12 - gap) / 2;
  const srX = M + 12;
  const enX = srX + colW + gap;
  const style = { width: colW, size: 7.9, lineGap: 1.5 };
  sections.forEach((section, i) => {
    const pairs = Math.max(section.sr.length, section.en.length);
    const firstH = pairs ? Math.max(p.height(section.sr[0] ?? '', style), p.height(section.en[0] ?? '', style)) : 0;
    p.ensure(24 + firstH);
    p.sectionBar(M, p.y, 16, i % 2 ? C.cyan : C.violet);
    p.label(
      { sr: `${i + 1}. ${section.heading.sr}`, en: `${i + 1}. ${section.heading.en}` },
      M + 9,
      p.y,
      CW - 9,
    );
    p.y += 21;
    for (let k = 0; k < pairs; k += 1) {
      const sr = section.sr[k] ?? '';
      const en = section.en[k] ?? '';
      const h = Math.max(p.height(sr, style), p.height(en, style));
      p.ensure(h + 4);
      p.text(sr, srX, p.y, { ...style, color: C.text });
      p.text(en, enX, p.y, { ...style, color: C.muted });
      p.y += h + 4;
    }
    p.y += 6;
  });
  p.y += 4;
}

function drawNotes(p: InvoicePainter, doc: PDFKit.PDFDocument, m: InvoiceDocumentModel): void {
  const notes = m.legalNotes.filter((n) => n.trim());
  if (!m.taxNote?.trim() && !notes.length) return;
  p.ensure(40);
  p.sectionBar(M, p.y, 16, C.violet);
  p.label({ sr: 'Napomene', en: 'Notes' }, M + 9, p.y, 200);
  p.y += 22;

  const tax = m.taxNote?.trim();
  if (tax) {
    const innerW = CW - 26;
    const h = p.height(tax, { width: innerW, size: 8.4, lineGap: 1.5 }) + 18 + 12;
    p.ensure(h);
    doc.save();
    doc.roundedRect(M, p.y, CW, h, 5).fill(C.violetTint);
    doc.restore();
    p.sectionBar(M, p.y, h, C.violet);
    p.text('PDV / VAT', M + 14, p.y + 7, { width: innerW, size: 6.8, bold: true, color: C.violetDeep });
    p.text(tax, M + 14, p.y + 18, { width: innerW, size: 8.4, color: C.ink, lineGap: 1.5 });
    p.y += h + 8;
  }

  for (const note of notes) {
    const h = p.height(note, { width: CW - 12, size: 7.8, lineGap: 1.4 });
    p.ensure(h + 4);
    doc.circle(M + 3, p.y + 4.5, 1.6).fill(C.violet);
    p.text(note, M + 12, p.y, { width: CW - 12, size: 7.8, color: C.text, lineGap: 1.4 });
    p.y += h + 4;
  }
}

function drawAnnex(p: InvoicePainter, doc: PDFKit.PDFDocument, annex: InvoiceDocumentAnnex, index: number): void {
  doc.addPage();
  drawOmniLogoMark(doc, M, 26, 36);
  const textX = M + 46;
  const textW = CW - 46;
  let y = p.text(`PRILOG ${index + 1} · ${annex.title.sr.toUpperCase()}`, textX, 28, { width: textW, size: 13, bold: true, color: C.violetDeep });
  y = p.text(`Annex ${index + 1} · ${annex.title.en}`, textX, y, { width: textW, size: 9, color: C.muted });
  p.text(annex.reference, textX, y + 2, { width: textW, size: 8.4, bold: true, color: C.ink });
  const ruleY = 78;
  const rule = doc.linearGradient(M, 0, M + CW, 0);
  rule.stop(0, C.violet).stop(1, C.cyan);
  doc.rect(M, ruleY, CW, 1.6).fill(rule);
  p.y = ruleY + 14;
  drawSections(p, annex.sections);
}

function drawPageChrome(p: InvoicePainter, doc: PDFKit.PDFDocument, m: InvoiceDocumentModel): void {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    const band = doc.linearGradient(0, 0, PAGE_W, 0);
    band.stop(0, C.violet).stop(1, C.cyan);
    doc.rect(0, 0, PAGE_W, 7).fill(band);

    if (m.draftStamp) {
      doc.save();
      doc.rotate(-35, { origin: [PAGE_W / 2, PAGE_H / 2] });
      doc.fillOpacity(0.07);
      p.text(m.draftStamp, 0, PAGE_H / 2 - 36, { width: PAGE_W, size: 64, bold: true, color: C.violet, align: 'center', lineBreak: false });
      doc.restore();
    }

    const rule = doc.linearGradient(M, 0, M + CW, 0);
    rule.stop(0, C.violet).stop(1, C.cyan);
    doc.rect(M, FOOTER_TOP, CW, 0.8).fill(rule);
    let y = FOOTER_TOP + 8;
    for (const line of m.footerLines) {
      p.text(line, M, y, { width: CW - 50, size: 7.2, color: C.muted, lineBreak: false });
      y += 10;
    }
    p.text(`${i + 1} / ${range.count}`, M + CW - 50, FOOTER_TOP + 8, { width: 50, size: 7.2, color: C.muted, align: 'right', lineBreak: false });
  }
}

/** Branded A4 invoice / proforma: white page, violet→cyan accents, readable in grayscale. */
export function renderInvoiceDocumentPdf(m: InvoiceDocumentModel): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: TOP, bottom: 20, left: M, right: M },
      bufferPages: true,
      info: { Title: `${m.title.en} ${m.number}`, Author: m.brandName },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const write = useInvoicePdfFonts(doc);
    const p = new InvoicePainter(doc, write);

    drawHeader(p, doc, m);
    drawMeta(p, doc, m.meta);
    drawParties(p, doc, m);
    if (m.items.length) drawItems(p, doc, m);
    drawTotalsAndPayment(p, doc, m);
    if (m.sections?.length) drawSections(p, m.sections);
    drawNotes(p, doc, m);
    if (m.signatures) {
      p.y += 8;
      drawParties(p, doc, m.signatures);
    }
    m.annexes?.forEach((annex, i) => drawAnnex(p, doc, annex, i));
    drawPageChrome(p, doc, m);

    doc.end();
  });
}
