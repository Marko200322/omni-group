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

export type InvoicePdfFontFiles = { body: string | null; fallback: string | null; bold?: string | null };

function bundledFont(file: string): string | null {
  try {
    return require.resolve(`dejavu-fonts-ttf/ttf/${file}`);
  } catch {
    return null;
  }
}

/**
 * Body font: `INVOICE_PDF_FONT_PATH`, else bundled DejaVu Sans (Latin incl. č/ć/đ/ä/ö/ü/ß, Greek, Cyrillic,
 * Armenian, Georgian, Hebrew). `INVOICE_PDF_FALLBACK_FONT_PATH` (e.g. a Noto Sans CJK .ttf/.otf) is used
 * only for characters the body font has no glyph for. Bold is DejaVu Sans Bold with the bundled body font;
 * a custom body font has no bold companion, so headings then use the body font.
 */
export function resolveInvoicePdfFontFiles(): InvoicePdfFontFiles {
  const configured = config.invoicePdf.fontPath.trim();
  const body: string | null = configured || bundledFont('DejaVuSans.ttf');
  const bold: string | null = configured ? null : bundledFont('DejaVuSans-Bold.ttf');
  const fallback = config.invoicePdf.fallbackFontPath.trim() || null;
  const readable = (p: string | null) => (p && fs.existsSync(p) ? p : null);
  return { body: readable(body), fallback: readable(fallback), bold: readable(bold) };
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

export const PDF_BOLD_FONT = 'InvoiceBold';

export type PdfTextOptions = PDFKit.Mixins.TextOptions & { bold?: boolean };

export type PdfTextWriter = ((text: string, options?: PdfTextOptions) => void) & {
  /** Select the body (or bold) font on the doc, e.g. before `heightOfString` / `widthOfString`. */
  useFont(bold?: boolean): void;
};

function withoutBold(options: PdfTextOptions | undefined): PDFKit.Mixins.TextOptions | undefined {
  if (!options) return undefined;
  const { bold: _bold, ...rest } = options;
  return rest;
}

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
    const helvetica = (text: string, options?: PdfTextOptions) => {
      doc.font(options?.bold ? 'Helvetica-Bold' : 'Helvetica');
      doc.text(pdfSafeText(text), withoutBold(options));
      doc.font('Helvetica');
    };
    return Object.assign(helvetica, {
      useFont: (bold?: boolean) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica');
      },
    });
  }

  doc.registerFont(PDF_BODY_FONT, files.body);
  const boldFont = files.bold ? PDF_BOLD_FONT : PDF_BODY_FONT;
  if (files.bold) doc.registerFont(PDF_BOLD_FONT, files.bold);
  const fonts: FontCoverage[] = [];
  const body = glyphCoverage(doc, PDF_BODY_FONT);
  if (body) fonts.push(body);
  if (files.fallback) {
    doc.registerFont(PDF_FALLBACK_FONT, files.fallback);
    const fallback = glyphCoverage(doc, PDF_FALLBACK_FONT);
    if (fallback) fonts.push(fallback);
  }
  doc.font(PDF_BODY_FONT);

  const styled = (font: string, bold: boolean | undefined) => (bold && font === PDF_BODY_FONT ? boldFont : font);

  const write = (text: string, options?: PdfTextOptions) => {
    const bold = options?.bold;
    const textOptions = withoutBold(options);
    const runs = splitFontRuns(text, fonts);
    if (runs.length <= 1) {
      doc.font(styled(runs[0]?.font ?? PDF_BODY_FONT, bold)).text(text, textOptions);
    } else {
      runs.forEach((run, i) => {
        const last = i === runs.length - 1;
        doc
          .font(styled(run.font, bold))
          .text(run.text, { ...textOptions, continued: last ? Boolean(options?.continued) : true });
      });
    }
    doc.font(PDF_BODY_FONT);
  };
  return Object.assign(write, {
    useFont: (bold?: boolean) => {
      doc.font(bold ? boldFont : PDF_BODY_FONT);
    },
  });
}
