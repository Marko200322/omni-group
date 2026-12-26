import {
  deliverablePdfDate,
  generateDeliverablePdf,
  toDeliverablePdfText,
} from '../../modules/billing/service/deliverable-document-pdf.service';

function countPdfPages(buffer: Buffer): number {
  return (buffer.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
}

describe('deliverable PDF renderer', () => {
  it('does not append blank pages for the footer', async () => {
    const longBody = Array.from({ length: 80 }, (_, i) => `${i + 1}. Checklist line for the kickoff`).join('\n');
    const pdf = await generateDeliverablePdf({
      brandName: 'Omni Group',
      title: 'Quick Setup — Go-Live Checklist',
      clientName: 'Buyer GmbH',
      deliverableName: 'Quick setup',
      sections: [
        { heading: 'One', body: longBody },
        { heading: 'Two', body: longBody },
      ],
    });
    expect(pdf.pageCount).toBeGreaterThan(1);
    expect(countPdfPages(pdf.buffer)).toBe(pdf.pageCount);
  });

  it('keeps a single-page document at one page', async () => {
    const pdf = await generateDeliverablePdf({
      brandName: 'Omni Group',
      title: 'Short',
      clientName: 'Buyer GmbH',
      deliverableName: 'Audit',
      sections: [{ heading: 'Summary', body: 'One paragraph.' }],
    });
    expect(pdf.pageCount).toBe(1);
    expect(countPdfPages(pdf.buffer)).toBe(1);
  });

  it('maps glyphs Helvetica cannot encode to readable ASCII', () => {
    expect(toDeliverablePdfText('Checklist: ☐ access ☑ brand ✓ done')).toBe('Checklist: [ ] access [x] brand [x] done');
    expect(toDeliverablePdfText('Login → Billing ≥ 2 ≤ 5')).toBe('Login -> Billing >= 2 <= 5');
  });

  it('keeps cp1252 punctuation and strips diacritics the font lacks', () => {
    expect(toDeliverablePdfText('Café — “quoted” • €10 … Šž')).toBe('Café — “quoted” • €10 … Šž');
    expect(toDeliverablePdfText('Čačak, Niš, Đorđe')).toBe('Cacak, Niš, Djordje');
    expect(toDeliverablePdfText('日本')).toBe('??');
  });

  it('prints the document date as YYYY-MM-DD like invoices', () => {
    expect(deliverablePdfDate(new Date('2027-02-05T23:30:00Z'))).toBe('2027-02-05');
    expect(deliverablePdfDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('drops markdown emphasis and code markers', () => {
    expect(toDeliverablePdfText('Order **ORD-1** paid by `3db9-aa`')).toBe('Order ORD-1 paid by 3db9-aa');
  });
});
