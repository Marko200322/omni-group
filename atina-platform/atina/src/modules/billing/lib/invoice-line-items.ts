import { getDeliverable } from './deliverable-catalog';

export type InvoiceLineItem = { description: string; amount: number; quantity: number };

type ComboLine = { deliverableId: string; listPriceEur: number };

function recurringSuffix(billing: string | null | undefined): string {
  return billing === 'monthly' || billing === 'yearly' ? ` (${billing})` : '';
}

export function parseComboLineItems(raw: unknown): ComboLine[] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const rows: ComboLine[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') return null;
    const { deliverableId, listPriceEur } = row as Record<string, unknown>;
    const price = Number(listPriceEur);
    if (typeof deliverableId !== 'string' || !deliverableId.trim() || !Number.isFinite(price) || price <= 0) {
      return null;
    }
    rows.push({ deliverableId: deliverableId.trim(), listPriceEur: price });
  }
  return rows;
}

/**
 * Splits the charged amount across combo parts by their list-price share, in cents,
 * so the lines always add up to exactly what the buyer paid.
 */
function allocateByListPrice(total: number, parts: ComboLine[]): number[] {
  const totalCents = Math.round(total * 100);
  const listSum = parts.reduce((sum, p) => sum + p.listPriceEur, 0);
  const cents = parts.map((p) => Math.floor((totalCents * p.listPriceEur) / listSum));
  cents[cents.length - 1] += totalCents - cents.reduce((sum, c) => sum + c, 0);
  return cents.map((c) => c / 100);
}

/** Invoice lines for a paid deliverable: one line, or one per part for a custom combo. */
export function deliverableInvoiceLineItems(input: {
  name: string;
  billing: string | null | undefined;
  amount: number;
  comboLineItems?: unknown;
}): InvoiceLineItem[] {
  const combo = parseComboLineItems(input.comboLineItems);
  if (combo) {
    const amounts = allocateByListPrice(input.amount, combo);
    return combo.map((part, i) => {
      const partDeliverable = getDeliverable(part.deliverableId);
      return {
        description: `${input.name}: ${partDeliverable?.name ?? part.deliverableId}`,
        amount: amounts[i],
        quantity: 1,
      };
    });
  }
  return [{ description: `${input.name}${recurringSuffix(input.billing)}`, amount: input.amount, quantity: 1 }];
}
