import { deliverableInvoiceLineItems, parseComboLineItems } from '../../modules/billing/lib/invoice-line-items';

describe('deliverable invoice line items', () => {
  it('one-time packages carry no billing suffix', () => {
    expect(deliverableInvoiceLineItems({ name: 'Technical audit', billing: 'one_time', amount: 730 })).toEqual([
      { description: 'Technical audit', amount: 730, quantity: 1 },
    ]);
  });

  it('retainers keep a readable recurring suffix', () => {
    const [line] = deliverableInvoiceLineItems({ name: 'Priority support', billing: 'monthly', amount: 245 });
    expect(line.description).toBe('Priority support (monthly)');
  });

  it('custom combo is itemized per part and the parts add up to the charge', () => {
    const lines = deliverableInvoiceLineItems({
      name: 'Custom combo (pick & combine)',
      billing: 'one_time',
      amount: 1781,
      comboLineItems: [
        { deliverableId: 'landing__retail', listPriceEur: 1033 },
        { deliverableId: 'audit__retail', listPriceEur: 685 },
        { deliverableId: 'setup-quick__retail', listPriceEur: 454 },
      ],
    });
    expect(lines.map((l) => l.description)).toEqual([
      'Custom combo (pick & combine): Retail — Niche landing page',
      'Custom combo (pick & combine): Retail — Technical audit',
      'Custom combo (pick & combine): Retail — Quick setup',
    ]);
    const cents = lines.reduce((sum, l) => sum + Math.round(l.amount * 100), 0);
    expect(cents).toBe(178100);
    expect(lines[0].amount).toBeGreaterThan(lines[1].amount);
    expect(lines[1].amount).toBeGreaterThan(lines[2].amount);
    for (const l of lines) expect(l.description).not.toMatch(/one_time/);
  });

  it('falls back to one line when combo metadata is missing or malformed', () => {
    for (const comboLineItems of [undefined, [], [{ deliverableId: 'landing__retail', listPriceEur: 0 }, {}], 'x']) {
      const lines = deliverableInvoiceLineItems({ name: 'Custom combo', billing: 'one_time', amount: 100, comboLineItems });
      expect(lines).toEqual([{ description: 'Custom combo', amount: 100, quantity: 1 }]);
    }
    expect(parseComboLineItems([{ deliverableId: 'a', listPriceEur: 1 }])).toBeNull();
  });
});
