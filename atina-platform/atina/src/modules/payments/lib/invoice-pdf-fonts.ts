import fs from 'fs';
import { config } from '../../../config';
import logger from '../../../utils/logger';

export const PDF_BODY_FONT = 'InvoiceBody';
export const PDF_FALLBACK_FONT = 'InvoiceFallback';

const PDF_TRANSLITERATION: Record<string, string> = {
  č: 'c', ć: 'c', Č: 'C', Ć: 'C', đ: 'dj', Đ: 'Dj',
};

/**
 * Last resort when no Unicode font file can be read: pdfkit's built-in Helvetica only covers WinAnsi,
 * so č/ć/đ would print as wrong glyphs. Transliterate them; š/ž are in WinAnsi and stay.
 */
export function pdfSafeText(value: string): string {
  return value.replace(/[čćČĆđĐ]/g, (ch) => PDF_TRANSLITERATION[ch] ?? ch);
}

export type InvoicePdfFontFiles = { body: string | null; fallback: string | null };

/**
 * Body font: `INVOICE_PDF_FONT_PATH`, else bundled DejaVu Sans (Latin incl. č/ć/đ/ä/ö/ü/ß, Greek, Cyrillic,
 * Armenian, Georgian, Hebrew). `INVOICE_PDF_FALLBACK_FONT_PATH` (e.g. a Noto Sans CJK .ttf/.otf) is used
 * only for characters the body font has no glyph for.
 */
export function resolveInvoicePdfFontFiles(): InvoicePdfFontFiles {
  const configured = config.invoicePdf.fontPath.trim();
  let body: string | null = configured || null;
  if (!body) {
    try {
      body = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
    } catch {
      body = null;
    }
  }
  const fallback = config.invoicePdf.fallbackFontPath.trim() || null;
  return {
    body: body && fs.existsSync(body) ? body : null,
    fallback: fallback && fs.existsSync(fallback) ? fallback : null,
  };
}

type GlyphCoverage = { hasGlyphForCodePoint(codePoint: number): boolean };
export type FontCoverage = { name: string; covers(codePoint: number): boolean };
export type FontRun = { font: string; text: string };

/** Split text into runs so each character uses the first font that has a glyph for it. */
export function splitFontRuns(text: string, fonts: FontCoverage[]): FontRun[] {
  if (!fonts.length) return [{ font: PDF_BODY_FONT, text }];
  const runs: FontRun[] = [];
  let current = fonts[0].name;
  for (const ch of Array.from(text)) {
    const cp = ch.codePointAt(0) ?? 0;
    if (!/\s/.test(ch)) {
      current = fonts.find((f) => f.covers(cp))?.name ?? fonts[0].name;
    }
    const last = runs[runs.length - 1];
    if (last && last.font === current) last.text += ch;
    else runs.push({ font: current, text: ch });
  }
  return runs.length ? runs : [{ font: fonts[0].name, text }];
}

export type PdfTextWriter = (text: string, options?: PDFKit.Mixins.TextOptions) => void;

function glyphCoverage(doc: PDFKit.PDFDocument, fontName: string): FontCoverage | null {
  doc.font(fontName);
  const loaded = (doc as unknown as { _font?: { font?: Partial<GlyphCoverage> } })._font?.font;
  if (typeof loaded?.hasGlyphForCodePoint !== 'function') return null;
  const font = loaded as GlyphCoverage;
  return { name: fontName, covers: (cp) => font.hasGlyphForCodePoint(cp) };
}

let warnedMissingFont = false;

/**
 * Register the invoice fonts on `doc` and return a text writer that picks a font per character run.
 * Without a readable Unicode font it falls back to Helvetica with `pdfSafeText`.
 */
export function useInvoicePdfFonts(
  doc: PDFKit.PDFDocument,
  files: InvoicePdfFontFiles = resolveInvoicePdfFontFiles(),
): PdfTextWriter {
  if (!files.body) {
    if (!warnedMissingFont) {
      warnedMissingFont = true;
      logger.warn('Invoice PDF Unicode font not found — falling back to Helvetica (non-Latin text will not render)');
    }
    doc.font('Helvetica');
    return (text, options) => {
      doc.text(pdfSafeText(text), options);
    };
  }

  doc.registerFont(PDF_BODY_FONT, files.body);
  const fonts: FontCoverage[] = [];
  const body = glyphCoverage(doc, PDF_BODY_FONT);
  if (body) fonts.push(body);
  if (files.fallback) {
    doc.registerFont(PDF_FALLBACK_FONT, files.fallback);
    const fallback = glyphCoverage(doc, PDF_FALLBACK_FONT);
    if (fallback) fonts.push(fallback);
  }
  doc.font(PDF_BODY_FONT);

  return (text, options) => {
    const runs = splitFontRuns(text, fonts);
    if (runs.length <= 1) {
      doc.font(runs[0]?.font ?? PDF_BODY_FONT).text(text, options);
    } else {
      runs.forEach((run, i) => {
        const last = i === runs.length - 1;
        doc.font(run.font).text(run.text, { ...options, continued: last ? Boolean(options?.continued) : true });
      });
    }
    doc.font(PDF_BODY_FONT);
  };
}
