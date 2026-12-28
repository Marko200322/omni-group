import {
  escapeHtml,
  formatBillingCycleSr,
  formatDateSr,
  formatMoney,
  isBankTransferMethod,
  renderManualCheckoutInvoiceEmail,
  renderPaidInvoiceEmail,
} from '../../modules/payments/templates/invoice-email.template';

const paidEmail = {
  brand: { name: 'Omni Group Tech', url: 'https://omnigrouptech.com' },
  toName: 'Jürgen',
  toEmail: 'juergen@mueller.de',
  invoiceNumber: 'INV-202702-0001',
  planName: 'Landing page',
  planSlug: 'landing',
  billingCycle: 'one_time',
  amount: 562.5,
  total: 562.5,
  currency: 'EUR',
  lineItems: [],
  periodStart: '2027-02-05T10:15:00.000Z',
  periodEnd: '2027-02-05T10:15:00.000Z',
  purchasedAt: '2027-02-05T10:15:00.000Z',
  billingUrl: 'https://omnigrouptech.com/dashboard/billing',
  bank: { accountName: 'Omni Group Tech DOO', iban: 'RS35000000000000000000', swift: 'SMPLRSBG' },
  paymentReference: 'OMNI-1A2B3C4D-1770287400000',
};

describe('invoice-email.template helpers', () => {
  it('escapeHtml encodes dangerous characters', () => {
    expect(escapeHtml('<script>"x"&</script>')).toBe('&lt;script&gt;&quot;x&quot;&amp;&lt;/script&gt;');
  });

  it('formatMoney formats known currencies', () => {
    expect(formatMoney(49.99, 'eur')).toMatch(/49\.99/);
  });

  it('formatMoney falls back for invalid currency codes', () => {
    expect(formatMoney(10, 'NOTREAL')).toBe('10.00 NOTREAL');
  });

  it('formatDateSr returns ISO input when date is invalid', () => {
    expect(formatDateSr('not-a-date')).toBe('not-a-date');
  });

  it('formatDateSr formats valid ISO dates', () => {
    expect(formatDateSr('2026-06-15T00:00:00.000Z')).toBe('2026-06-15');
    expect(formatDateSr('2027-02-05T23:30:00.000Z')).toBe('2027-02-05');
  });

  it('formatBillingCycleSr maps billing cycles', () => {
    expect(formatBillingCycleSr('yearly')).toBe('Annual subscription');
    expect(formatBillingCycleSr('monthly')).toBe('Monthly subscription');
    expect(formatBillingCycleSr('one_time')).toBe('One-time purchase');
  });

  it('isBankTransferMethod keeps bank details for transfers and old invoices only', () => {
    expect(isBankTransferMethod(undefined)).toBe(true);
    expect(isBankTransferMethod('Bank transfer')).toBe(true);
    expect(isBankTransferMethod('International transfer (Wise)')).toBe(true);
    expect(isBankTransferMethod('PayPal')).toBe(false);
    expect(isBankTransferMethod('Card (Stripe)')).toBe(false);
  });

  it('renderPaidInvoiceEmail shows PayPal, the paid date and the capture id without the IBAN', () => {
    const { html, text } = renderPaidInvoiceEmail({
      ...paidEmail,
      paymentMethod: 'PayPal',
      paidAt: '2027-02-05T10:15:00.000Z',
      paymentTransactionId: '2GG279541U471931P',
    });
    expect(html).toContain('PayPal');
    expect(html).toContain('2GG279541U471931P');
    expect(html).toContain('OMNI-1A2B3C4D-1770287400000');
    expect(html).not.toContain('RS35000000000000000000');
    expect(text).toContain('Payment method: PayPal');
    expect(text).toContain('Date of payment: 2027-02-05');
    expect(text).toContain('Transaction ID: 2GG279541U471931P');
  });

  it('renderPaidInvoiceEmail keeps the bank details for bank transfers', () => {
    const { html } = renderPaidInvoiceEmail({ ...paidEmail, paymentMethod: 'Bank transfer' });
    expect(html).toContain('Bank transfer');
    expect(html).toContain('RS35000000000000000000');
  });

  it('renderManualCheckoutInvoiceEmail includes optional plan description line', () => {
    const { html, text } = renderManualCheckoutInvoiceEmail({
      brand: { name: 'Omni Group', url: 'https://omnigroup.io' },
      toName: 'Marko',
      toEmail: 'marko@test.com',
      planName: 'Pro',
      planSlug: 'pro',
      planDescription: '  For growing teams  ',
      billingCycle: 'monthly',
      amount: 49.99,
      currency: 'EUR',
      reference: 'ATINA-REF-1',
      proformaNumber: 'PRO-202606-REF1',
      instructions: { iban: 'RS123', accountName: 'Omni', bankName: 'Bank', note: 'Pay soon' },
      issueDate: '2026-06-01T12:00:00.000Z',
    });

    expect(html).toContain('For growing teams');
    expect(text).toContain('RS123');
  });
});
