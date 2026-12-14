/** Status line on the client documents panel. Never mention internal rollout notes. */
export function clientBillingDocumentsNote(sellerVatReady: boolean): string {
  return sellerVatReady
    ? 'Invoices include the seller legal name and tax ID.'
    : 'These are payment receipts. Contact support if you need a formal tax invoice.';
}
