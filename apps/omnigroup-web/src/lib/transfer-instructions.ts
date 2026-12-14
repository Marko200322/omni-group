/** Human labels for Atina bank-transfer instruction keys (manual IBAN + Wise). */
const LABELS: Record<string, string> = {
  accountName: 'Account holder',
  iban: 'IBAN',
  bankName: 'Bank',
  swift: 'SWIFT / BIC',
  reference: 'Payment reference',
  amount: 'Amount',
  plan: 'For',
  note: 'Note',
  companyLegalName: 'Beneficiary company',
  companyTaxId: 'Beneficiary tax ID',
  companyRegistrationNumber: 'Beneficiary registration no.',
  companyAddress: 'Beneficiary address',
};

const ORDER = Object.keys(LABELS);

function humanizeKey(key: string): string {
  const spaced = key.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export type TransferInstructionRow = { key: string; label: string; value: string };

/**
 * Ordered, labelled rows for display. `skip` drops keys already shown elsewhere
 * (reference/amount are rendered as the headline rows).
 */
export function transferInstructionRows(
  instructions: Record<string, unknown> | null | undefined,
  skip: string[] = ['reference', 'amount'],
): TransferInstructionRow[] {
  if (!instructions) return [];
  const keys = Object.keys(instructions).sort((a, b) => {
    const ia = ORDER.indexOf(a);
    const ib = ORDER.indexOf(b);
    return (ia < 0 ? ORDER.length : ia) - (ib < 0 ? ORDER.length : ib);
  });
  const rows: TransferInstructionRow[] = [];
  for (const key of keys) {
    if (skip.includes(key)) continue;
    const raw = instructions[key];
    if (raw == null || typeof raw === 'object') continue;
    const value = String(raw).trim();
    if (!value) continue;
    rows.push({ key, label: LABELS[key] ?? humanizeKey(key), value });
  }
  return rows;
}
