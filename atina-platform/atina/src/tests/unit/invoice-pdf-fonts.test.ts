import zlib from 'zlib';
import PDFDocument from 'pdfkit';
import {
  PDF_BODY_FONT,
  PDF_FALLBACK_FONT,
  resolveInvoicePdfFontFiles,
  splitFontRuns,
  useInvoicePdfFonts,
} from '../../modules/payments/lib/invoice-pdf-fonts';
import {
  generateInvoicePdfBuffer,
  generateProformaPdfBuffer,
} from '../../modules/payments/service/invoice-pdf.service';

const DEJAVU_DIR = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf').replace(/DejaVuSans\.ttf$/, '');

/** Unicode code points that the PDF's ToUnicode CMaps say were drawn, per embedded font. */
function drawnCodePoints(pdf: Buffer): { fonts: string[]; codePoints: Set<number> } {
  const raw = pdf.toString('latin1');
  const fonts = Array.from(new Set(raw.match(/\/BaseFont \/[A-Z]{6}\+[^\s/>]+/g) ?? [])).map((f) =>
    f.replace(/^\/BaseFont \/[A-Z]{6}\+/, ''),
  );
  const codePoints = new Set<number>();
  const streams = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = streams.exec(raw))) {
    let body: string;
    try {
      body = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    if (!body.includes('beginbfrange')) continue;
    const ranges = body.split('beginbfrange')[1]?.split('endbfrange')[0] ?? '';
    for (const arr of ranges.match(/\[([^\]]*)\]/g) ?? []) {
      for (const hex of arr.match(/<([0-9a-fA-F]+)>/g) ?? []) {
        codePoints.add(parseInt(hex.slice(1, -1), 16));
      }
    }
  }
  return { fonts, codePoints };
}

const cps = (text: string) => Array.from(text).map((ch) => ch.codePointAt(0) as number);

const base = {
  invoiceNumber: 'INV-202702-0001',
  brandName: 'Omni Group Tech',
  toEmail: 'kupac@example.rs',
  planName: 'Website pro',
  billingCycle: 'one_time',
  amount: 549,
  total: 549,
  currency: 'EUR',
  purchasedAt: '2027-02-05T12:00:00.000Z',
};

describe('invoice PDF fonts', () => {
  it('bundles a Unicode body font by default', () => {
    const files = resolveInvoicePdfFontFiles();
    expect(files.body).toMatch(/DejaVuSans\.ttf$/);
    expect(files.fallback).toBeNull();
  });

  it('renders Serbian, German, Greek and Cyrillic names with real glyphs (no transliteration)', async () => {
    const names = 'Đorđe Čučković Ćirić · Jürgen Müller Straße · Αθηνά Παπαδοπούλου · Милош Јовановић';
    const pdf = await generateInvoicePdfBuffer({
      ...base,
      toName: names,
      lineItems: [{ description: 'Izrada sajta — Beograd, Knez Mihailova 5', amount: 549, quantity: 1 }],
      buyer: { company: 'Ελληνική Εταιρεία Α.Ε.', billingAddress: 'Ул. Тверская 1, Москва' },
    });
    const { fonts, codePoints } = drawnCodePoints(pdf);
    expect(fonts).toContain('DejaVuSans');
    expect(pdf.toString('latin1')).not.toMatch(/\/BaseFont \/Helvetica/);
    for (const cp of cps('ĐđČčĆćüßΑθηνάΠМилошЈћУлТв')) {
      expect(codePoints).toContain(cp);
    }
  });

  it('prints dates as ISO 8601 (YYYY-MM-DD) on invoices and proformas', async () => {
    const text = jest.spyOn(PDFDocument.prototype, 'text');
    await generateInvoicePdfBuffer({
      ...base,
      toName: 'Client',
      lineItems: [{ description: 'Pro', amount: 549, quantity: 1 }],
      periodStart: '2027-02-05T00:00:00.000Z',
      periodEnd: '2027-03-05T00:00:00.000Z',
    });
    await generateProformaPdfBuffer({
      proformaNumber: 'PRO-202702-ABC',
      brandName: 'Omni Group Tech',
      toName: 'Client',
      toEmail: 'c@example.com',
      planName: 'Pro',
      billingCycle: 'monthly',
      amount: 49,
      currency: 'EUR',
      reference: 'ATINA-REF',
      instructions: { iban: 'RS35000000000000000000', accountName: 'Omni Group Tech DOO' },
      issueDate: '2027-02-05T12:00:00.000Z',
    });
    const lines = text.mock.calls.map((call) => String(call[0]));
    text.mockRestore();
    expect(lines.filter((l) => l === 'DATUM IZDAVANJA')).toHaveLength(2);
    expect(lines.filter((l) => l === '2027-02-05').length).toBeGreaterThanOrEqual(3);
    expect(lines).toContain('Period usluge / Service period: 2027-02-05 – 2027-03-05');
    expect(lines.join('\n')).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
  });

  it('uses the fallback font only for characters the body font lacks', async () => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
    const write = useInvoicePdfFonts(doc, {
      body: `${DEJAVU_DIR}DejaVuSansMono.ttf`,
      fallback: `${DEJAVU_DIR}DejaVuSans.ttf`,
    });
    write('Bill to: אבי כהן Ltd');
    doc.end();
    const { fonts } = drawnCodePoints(await done);
    expect(fonts).toEqual(expect.arrayContaining(['DejaVuSansMono', 'DejaVuSans']));
  });

  it('falls back to Helvetica with transliteration when no font file is readable', async () => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
    const text = jest.spyOn(doc, 'text');
    const write = useInvoicePdfFonts(doc, { body: null, fallback: null });
    write('Đorđe Čačak');
    doc.end();
    await done;
    expect(text).toHaveBeenCalledWith('Djordje Cacak', undefined);
  });

  describe('splitFontRuns', () => {
    const latinOnly = { name: 'A', covers: (cp: number) => cp < 0x0300 };
    const cjk = { name: 'B', covers: (cp: number) => cp >= 0x3000 };

    it('keeps a single run when the first font covers everything', () => {
      expect(splitFontRuns('Müller GmbH', [latinOnly, cjk])).toEqual([{ font: 'A', text: 'Müller GmbH' }]);
    });

    it('switches fonts per script and keeps spaces in the current run', () => {
      expect(splitFontRuns('Tokyo 東京 Ltd', [latinOnly, cjk])).toEqual([
        { font: 'A', text: 'Tokyo ' },
        { font: 'B', text: '東京 ' },
        { font: 'A', text: 'Ltd' },
      ]);
    });

    it('uses the body font for characters no font covers', () => {
      expect(splitFontRuns('ок', [latinOnly])).toEqual([{ font: 'A', text: 'ок' }]);
      expect(splitFontRuns('x', [])).toEqual([{ font: PDF_BODY_FONT, text: 'x' }]);
      expect(PDF_FALLBACK_FONT).not.toBe(PDF_BODY_FONT);
    });
  });
});
