import { config } from '../../config';
import { adminOpsNotifier } from '../../modules/admin/service/admin-ops-notifier.service';
import {
  buildProformaNumber,
  PaymentNotificationsService,
} from '../../modules/payments/service/payment-notifications.service';

const sendEmail = jest.fn().mockResolvedValue(undefined);
const createNotification = jest.fn().mockResolvedValue({ id: 'n1' });

jest.mock('../../modules/notifications/service/notifications.service', () => ({
  NotificationsService: jest.fn().mockImplementation(() => ({
    sendEmail,
    createNotification,
  })),
}));

jest.mock('../../modules/admin/service/admin-ops-notifier.service', () => ({
  adminOpsNotifier: { notify: jest.fn().mockResolvedValue(true) },
}));

// Mock PDF generators to avoid accumulating large buffers across tests (prevents GC pressure / OOM)
jest.mock('../../modules/payments/service/invoice-pdf.service', () => ({
  ...jest.requireActual('../../modules/payments/service/invoice-pdf.service'),
  generateInvoicePdfBuffer: jest.fn().mockResolvedValue(Buffer.from('mock-pdf')),
  generateProformaPdfBuffer: jest.fn().mockResolvedValue(Buffer.from('mock-pdf')),
}));

describe('PaymentNotificationsService', () => {
  let service: PaymentNotificationsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PaymentNotificationsService();
    (config as { paymentNotifyEmail: string }).paymentNotifyEmail = '';
    (config as { admin: { email: string } }).admin.email = 'owner@test.com';
    (config as { app: { name: string; url: string } }).app.name = 'ATINA';
    (config as { app: { name: string; url: string } }).app.url = 'https://omnigroup.io';
  });

  it('sendDeliverableFailedToAdmin sends Telegram and an escaped admin email', async () => {
    await service.sendDeliverableFailedToAdmin({
      toEmail: 'owner@test.com',
      clientName: 'Acme',
      deliverableName: 'Landing page',
      paymentId: 'pay-9',
      error: 'Site not live <script>x</script>',
    });

    expect(adminOpsNotifier.notify).toHaveBeenCalledWith(
      'fulfillment_failed',
      expect.arrayContaining(['Payment: pay-9', 'Paket: Landing page']),
    );
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [to, subject, html, text] = sendEmail.mock.calls[0];
    expect(to).toBe('owner@test.com');
    expect(subject).toBe('Delivery failed: Landing page');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(text).toContain('Retry delivery');
    expect(text).toContain('/admin/billing');
  });

  it('sendDeliverableFailedToAdmin still sends Telegram when no admin email is configured', async () => {
    await service.sendDeliverableFailedToAdmin({
      toEmail: null,
      clientName: 'Acme',
      deliverableName: 'Landing page',
      paymentId: 'pay-10',
      error: 'boom',
    });
    expect(adminOpsNotifier.notify).toHaveBeenCalledWith('fulfillment_failed', expect.any(Array));
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sendManualCheckoutInstructions emails client with IBAN details', async () => {
    await service.sendManualCheckoutInstructions({
      toEmail: 'client@test.com',
      toName: 'Marko',
      planName: 'Pro',
      planSlug: 'pro',
      planDescription: 'Premium tier',
      billingCycle: 'monthly',
      amount: 49.99,
      currency: 'EUR',
      reference: 'ATINA-REF-1',
      paymentId: 'pay-1',
      instructions: {
        iban: 'RS123',
        accountName: 'Marko K',
        bankName: 'Banka',
        note: 'Ukljuci referencu',
      },
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'client@test.com',
      expect.stringContaining('Proforma invoice'),
      expect.stringContaining('RS123'),
      expect.stringContaining('ATINA-REF-1'),
      expect.arrayContaining([
        expect.objectContaining({ filename: expect.stringMatching(/\.pdf$/i), content: expect.any(Buffer) }),
      ]),
    );
  });

  it('attaches the order contract to the proforma email and points the buyer to acceptance', async () => {
    const contractPdf = { filename: 'ORD-202702-REF1.pdf', content: Buffer.from('contract'), contentType: 'application/pdf' };
    const documents = {
      issueForCheckout: jest.fn().mockResolvedValue({
        document: { number: 'ORD-202702-REF1' },
        attachment: contractPdf,
        reviewUrl: 'https://omnigrouptech.com/dashboard/documents',
        esign: false,
      }),
      contractAttachmentForInvoice: jest.fn(),
    };
    const svc = new PaymentNotificationsService(documents as never);
    await svc.sendManualCheckoutInstructions({
      toEmail: 'client@test.com',
      toName: 'Marko',
      planName: 'Website package',
      planSlug: 'website',
      billingCycle: 'one_time',
      amount: 1490,
      currency: 'EUR',
      reference: 'OMNI-REF1',
      paymentId: 'pay-1',
      instructions: { iban: 'RS123' },
      buyer: { company: 'Kunde GmbH', country: 'DE' },
      userId: 'user-1',
    });
    expect(documents.issueForCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        paymentId: 'pay-1',
        proformaPdf: expect.any(Buffer),
        items: [{ description: 'Website package', billingCycle: 'one_time', quantity: 1, unitPrice: 1490 }],
        billing: 'one_time',
      }),
    );
    const [, , html, text, attachments] = sendEmail.mock.calls[0];
    expect(attachments).toHaveLength(2);
    expect(attachments[1]).toBe(contractPdf);
    expect(text).toContain('https://omnigrouptech.com/dashboard/documents');
    expect(html).toContain('ORD-202702-REF1');
  });

  it('still sends the proforma when the contract cannot be issued', async () => {
    const documents = { issueForCheckout: jest.fn().mockRejectedValue(new Error('disk full')), contractAttachmentForInvoice: jest.fn() };
    const svc = new PaymentNotificationsService(documents as never);
    await svc.sendManualCheckoutInstructions({
      toEmail: 'client@test.com',
      toName: 'Marko',
      planName: 'Pro',
      planSlug: 'pro',
      billingCycle: 'monthly',
      amount: 49,
      currency: 'EUR',
      reference: 'OMNI-REF2',
      paymentId: 'pay-2',
      instructions: { iban: 'RS123' },
      userId: 'user-1',
    });
    expect(sendEmail.mock.calls[0][4]).toHaveLength(1);
  });

  it('attaches the contract (signed copy when available) to the invoice email', async () => {
    const signed = { filename: 'ORD-202702-REF1-signed.pdf', content: Buffer.from('signed'), contentType: 'application/pdf' };
    const documents = { issueForCheckout: jest.fn(), contractAttachmentForInvoice: jest.fn().mockResolvedValue(signed) };
    const svc = new PaymentNotificationsService(documents as never);
    await svc.sendInvoiceConfirmationToClient({
      toEmail: 'client@test.com',
      toName: 'Marko',
      invoiceNumber: 'INV-2027-0001',
      planName: 'Website package',
      planSlug: 'website',
      billingCycle: 'one_time',
      amount: 1490,
      total: 1490,
      currency: 'EUR',
      paymentId: 'pay-1',
      lineItems: [{ description: 'Website package', amount: 1490, quantity: 1 }],
      periodStart: '2027-02-06T00:00:00.000Z',
      periodEnd: '2027-02-06T00:00:00.000Z',
      purchasedAt: '2027-02-06T00:00:00.000Z',
      paymentReference: 'OMNI-REF1',
      userId: 'user-1',
    });
    expect(documents.contractAttachmentForInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay-1', reference: 'OMNI-REF1', items: [expect.objectContaining({ unitPrice: 1490 })] }),
    );
    const attachments = sendEmail.mock.calls[0][4];
    expect(attachments.map((a: { filename: string }) => a.filename)).toEqual(['INV-2027-0001.pdf', 'ORD-202702-REF1-signed.pdf']);
  });

  it('brands proforma and invoice PDFs as the Omni company, not the internal APP_NAME', async () => {
    const pdf = jest.requireMock('../../modules/payments/service/invoice-pdf.service') as {
      generateInvoicePdfBuffer: jest.Mock;
      generateProformaPdfBuffer: jest.Mock;
    };
    await service.sendManualCheckoutInstructions({
      toEmail: 'client@test.com',
      toName: 'Đorđe',
      planName: 'Pro',
      planSlug: 'pro',
      billingCycle: 'monthly',
      amount: 49.99,
      currency: 'EUR',
      reference: 'ATINA-REF-9',
      paymentId: 'pay-9',
      instructions: { iban: 'RS123', accountName: 'Omni Group Tech DOO' },
    });
    await service.sendInvoiceConfirmationToClient({
      toEmail: 'client@test.com',
      toName: 'Đorđe',
      invoiceNumber: 'INV-202702-0009',
      planName: 'Pro',
      planSlug: 'pro',
      billingCycle: 'monthly',
      amount: 49.99,
      total: 49.99,
      currency: 'EUR',
      paymentId: 'pay-9',
      lineItems: [{ description: 'Pro', amount: 49.99, quantity: 1 }],
      periodStart: '2027-02-05T00:00:00.000Z',
      periodEnd: '2027-03-05T00:00:00.000Z',
      purchasedAt: '2027-02-05T12:00:00.000Z',
    });
    expect(pdf.generateProformaPdfBuffer).toHaveBeenCalledWith(expect.objectContaining({ brandName: 'Omni Group Tech' }));
    expect(pdf.generateInvoicePdfBuffer).toHaveBeenCalledWith(expect.objectContaining({ brandName: 'Omni Group Tech' }));
    for (const call of sendEmail.mock.calls) {
      expect(call[2]).toContain('Omni Group Tech');
      expect(call[2]).not.toMatch(/>\s*ATINA\s*</);
    }
  });

  it('notifyAdminPaymentPending emails owner inbox', async () => {
    await service.notifyAdminPaymentPending({
      userEmail: 'client@test.com',
      userName: 'Marko',
      planName: 'Pro',
      billingCycle: 'monthly',
      amount: 49.99,
      currency: 'EUR',
      reference: 'ATINA-REF-1',
      paymentId: 'pay-1',
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'owner@test.com',
      expect.stringContaining('pending'),
      expect.stringContaining('client@test.com'),
      expect.stringContaining('pay-1')
    );
  });

  it('links in admin pending and client invoice emails point at the web app, not the API host', async () => {
    (config as { app: { webUrl?: string; url: string } }).app.url = 'https://api.omnigroup.test';
    (config as { app: { webUrl?: string; url: string } }).app.webUrl = 'https://omnigroup.test/';

    await service.notifyAdminPaymentPending({
      userEmail: 'client@test.com',
      userName: 'Marko',
      planName: 'Pro',
      billingCycle: 'monthly',
      amount: 49.99,
      currency: 'EUR',
      reference: 'ATINA-REF-1',
      paymentId: 'pay-1',
    });
    await service.sendInvoiceConfirmationToClient({
      toEmail: 'client@test.com',
      toName: 'Marko',
      invoiceNumber: 'INV-202612-0001',
      planName: 'Pro',
      planSlug: 'pro',
      billingCycle: 'monthly',
      amount: 49.99,
      total: 49.99,
      currency: 'EUR',
      paymentId: 'pay-1',
      lineItems: [{ description: 'Pro Plan (monthly)', amount: 49.99, quantity: 1 }],
      periodStart: '2026-12-01T00:00:00.000Z',
      periodEnd: '2027-01-01T00:00:00.000Z',
      purchasedAt: '2026-12-01T12:00:00.000Z',
    });

    const [adminMail, invoiceMail] = sendEmail.mock.calls;
    expect(adminMail[2]).toContain('https://omnigroup.test/admin');
    expect(invoiceMail[2]).toContain('https://omnigroup.test/dashboard/billing');
    for (const call of sendEmail.mock.calls) {
      expect(`${call[2]}${call[3]}`).not.toContain('https://api.omnigroup.test/');
    }
    delete (config as { app: { webUrl?: string } }).app.webUrl;
  });

  it('sendInvoiceConfirmationToClient emails purchase receipt with line items', async () => {
    await service.sendInvoiceConfirmationToClient({
      toEmail: 'client@test.com',
      toName: 'Marko',
      invoiceNumber: 'INV-202605-0001',
      planName: 'Pro',
      planSlug: 'pro',
      planDescription: 'For growing teams',
      billingCycle: 'monthly',
      amount: 49.99,
      total: 49.99,
      currency: 'EUR',
      paymentId: 'pay-1',
      lineItems: [{ description: 'Pro Plan (monthly)', amount: 49.99, quantity: 1 }],
      periodStart: '2026-05-21T00:00:00.000Z',
      periodEnd: '2026-06-21T00:00:00.000Z',
      purchasedAt: '2026-05-21T12:00:00.000Z',
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'client@test.com',
      expect.stringMatching(/^(Invoice|Payment receipt) INV-202605-0001/),
      expect.stringContaining('Paid'),
      expect.any(String),
      expect.arrayContaining([
        expect.objectContaining({ filename: expect.stringMatching(/\.pdf$/i), content: expect.any(Buffer) }),
      ]),
    );
  });

  it('sendInvoiceConfirmationToClient adds buyer VAT ID, bank details and reverse-charge note for EU business buyer', async () => {
    const { generateInvoicePdfBuffer } = jest.requireMock('../../modules/payments/service/invoice-pdf.service') as {
      generateInvoicePdfBuffer: jest.Mock;
    };
    const manual = config.payments.manual as Record<string, string>;
    const saved = { ...manual };
    Object.assign(manual, {
      companyLegalName: 'Omni Group DOO',
      companyTaxId: '112233445',
      companyRegistrationNumber: '21765432',
      companyAddress: 'Bulevar 1, Beograd',
      accountName: 'Omni Group DOO',
      iban: 'RS35000000000000000000',
      swift: 'TESTRSBG',
      bankName: 'Test Banka',
    });
    try {
      await service.sendInvoiceConfirmationToClient({
        toEmail: 'buyer@acme.de',
        toName: 'Anna',
        invoiceNumber: 'INV-202612-0001',
        planName: 'Setup Quick',
        planSlug: 'setup-quick',
        billingCycle: 'one_time',
        amount: 299,
        total: 299,
        currency: 'EUR',
        paymentId: 'pay-de',
        lineItems: [{ description: 'Quick setup', amount: 299, quantity: 1 }],
        periodStart: '2026-12-10T00:00:00.000Z',
        periodEnd: '2026-12-10T00:00:00.000Z',
        purchasedAt: '2026-12-10T12:00:00.000Z',
        paymentReference: 'ATINA-DE-1',
        buyer: { company: 'Acme GmbH', vatId: 'DE123456789', billingAddress: 'Hauptstr. 1, Berlin' },
      });

      const [, , html, text] = sendEmail.mock.calls[0] as [string, string, string, string];
      expect(html).toContain('VAT ID: DE123456789');
      expect(html).toContain('Reverse charge');
      expect(html).toContain('RS35000000000000000000');
      expect(html).toContain('TESTRSBG');
      expect(html).toContain('Reg. no. / MB: 21765432');
      expect(text).toMatch(/VAT note: .*član 12\. stav 4\. ZPDV.*Reverse charge/);
      expect(text).toContain('Payment reference: ATINA-DE-1');
      expect(text).toContain('Faktura je punovažna bez pečata i potpisa.');
      expect(generateInvoicePdfBuffer).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentReference: 'ATINA-DE-1',
          website: expect.stringMatching(/^https?:\/\//),
          buyer: expect.objectContaining({ vatId: 'DE123456789' }),
          taxNote: expect.stringContaining('Art. 196'),
          bank: expect.objectContaining({ iban: 'RS35000000000000000000', swift: 'TESTRSBG' }),
          issuer: expect.objectContaining({ companyRegistrationNumber: '21765432' }),
        }),
      );
    } finally {
      Object.assign(manual, saved);
    }
  });

  it('sendManualCheckoutInstructions omits the tax note for a domestic (PIB) buyer', async () => {
    await service.sendManualCheckoutInstructions({
      toEmail: 'kupac@test.rs',
      toName: 'Petar',
      planName: 'Pro',
      planSlug: 'pro',
      billingCycle: 'monthly',
      amount: 49.99,
      currency: 'EUR',
      reference: 'ATINA-REF-2',
      paymentId: 'pay-2',
      instructions: { iban: 'RS123', accountName: 'Omni', bankName: 'Banka' },
      buyer: { company: 'Firma DOO', vatId: '101234567' },
    });

    const [, , html, text] = sendEmail.mock.calls[0] as [string, string, string, string];
    expect(html).toContain('VAT ID: 101234567');
    expect(html).not.toContain('VAT note');
    expect(text).toContain('Predračun nije poreska faktura');
  });

  it('buildProformaNumber strips ATINA prefix and uses YYYYMM suffix', () => {
    expect(buildProformaNumber('ATINA-REF-12345678', new Date('2026-06-15T00:00:00.000Z'))).toBe(
      'PRO-202606-12345678',
    );
    expect(buildProformaNumber('XY', new Date('2026-01-02T00:00:00.000Z'))).toBe('PRO-202601-XY');
    expect(buildProformaNumber('ATINA-', new Date('2026-03-01T00:00:00.000Z'))).toBe('PRO-202603-ATINA-');
    expect(buildProformaNumber('ATINA-LIVE')).toMatch(/^PRO-\d{6}-/);
  });

  it('buildProformaNumber strips both the OMNI prefix and the legacy ATINA prefix', () => {
    const date = new Date('2027-02-05T00:00:00.000Z');
    expect(buildProformaNumber('OMNI-1A2B3C4D-1770287400000', date)).toBe('PRO-202702-87400000');
    expect(buildProformaNumber('ATINA-1A2B3C4D-1770287400000', date)).toBe('PRO-202702-87400000');
    expect(buildProformaNumber('OMNI-AB12', date)).toBe('PRO-202702-AB12');
    expect(buildProformaNumber('ATINA-AB12', date)).toBe('PRO-202702-AB12');
    expect(buildProformaNumber('omni-ab12', date)).toBe('PRO-202702-AB12');
  });

  it('buildPurchaseConfirmedMessage formats purchase summary', () => {
    const message = service.buildPurchaseConfirmedMessage({
      planName: 'Pro',
      billingCycle: 'monthly',
      total: 49.99,
      currency: 'EUR',
      invoiceNumber: 'INV-202606-0001',
      periodEnd: '2026-07-01T00:00:00.000Z',
    });

    expect(message).toContain('Pro');
    expect(message).toContain('INV-202606-0001');
    expect(message).toContain('49.99');
  });

  it('createInAppPaymentNotification persists in-app alert', async () => {
    await service.createInAppPaymentNotification(
      'user-1',
      'payment_confirmed',
      'Payment confirmed',
      'Your plan is active.',
      { paymentId: 'pay-1' },
    );

    expect(createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        type: 'payment_confirmed',
        channel: 'in_app',
        actionUrl: '/dashboard/billing',
        metadata: { paymentId: 'pay-1' },
      }),
    );
  });

  it('createInAppPaymentNotification swallows notification errors', async () => {
    createNotification.mockRejectedValueOnce(new Error('db down'));

    await expect(
      service.createInAppPaymentNotification('user-1', 'payment_pending', 'Pending', 'Awaiting transfer'),
    ).resolves.toBeUndefined();
  });

  it('createInAppPaymentNotification logs non-Error failures', async () => {
    createNotification.mockRejectedValueOnce('offline');

    await expect(
      service.createInAppPaymentNotification('user-1', 'payment_pending', 'Pending', 'Awaiting transfer'),
    ).resolves.toBeUndefined();
  });

  it('notifyAdminPaymentPending uses admin email when payment notify is blank', async () => {
    (config as { app: { name: string; url: string } }).app.name = '';
    (config as { app: { name: string; url: string } }).app.url = '';

    await service.notifyAdminPaymentPending({
      userEmail: 'client@test.com',
      userName: 'Marko',
      planName: 'Pro',
      billingCycle: 'monthly',
      amount: 49.99,
      currency: 'EUR',
      reference: 'ATINA-REF-1',
      paymentId: 'pay-1',
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'owner@test.com',
      expect.any(String),
      expect.any(String),
      expect.any(String),
    );
  });

  it('notifyAdminPaymentPending prefers paymentNotifyEmail when configured', async () => {
    (config as { paymentNotifyEmail: string }).paymentNotifyEmail = 'billing@test.com';

    await service.notifyAdminPaymentPending({
      userEmail: 'client@test.com',
      userName: 'Marko',
      planName: 'Pro',
      billingCycle: 'monthly',
      amount: 49.99,
      currency: 'EUR',
      reference: 'ATINA-REF-1',
      paymentId: 'pay-2',
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'billing@test.com',
      expect.any(String),
      expect.any(String),
      expect.any(String),
    );
  });

  it('sendDeliverableQaPendingToAdmin emails admin with optional public URL', async () => {
    (config as { app: { webUrl?: string; url: string } }).app.webUrl = 'https://app.test/';

    await service.sendDeliverableQaPendingToAdmin({
      toEmail: 'ops@test.com',
      clientName: 'Acme',
      deliverableName: 'Starter site',
      paymentId: 'pay-del-1',
      artifactCount: 3,
      publicUrl: 'sites/acme',
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'ops@test.com',
      expect.stringContaining('QA pending'),
      expect.stringContaining('https://app.test/sites/acme'),
      expect.stringContaining('https://app.test/admin'),
    );
  });

  it('sendDeliverableQaPendingToAdmin omits site line when publicUrl is absent', async () => {
    await service.sendDeliverableQaPendingToAdmin({
      toEmail: 'ops@test.com',
      clientName: 'Acme',
      deliverableName: 'Starter site',
      paymentId: 'pay-del-2',
      artifactCount: 1,
    });

    const htmlBody = sendEmail.mock.calls[0][2] as string;
    expect(htmlBody).not.toContain('Site:');
  });

  it('sendDeliverableReadyToClient includes site, artifacts, and attachments', async () => {
    (config as { app: { webUrl?: string; url: string } }).app.webUrl = 'https://app.test';

    await service.sendDeliverableReadyToClient({
      toEmail: 'client@test.com',
      toName: 'Anna',
      deliverableName: 'Growth pack',
      deliverableId: 'del-1',
      publicUrl: '/sites/anna',
      paymentId: 'pay-del-3',
      artifactLabels: ['Brief', 'Wireframe'],
      attachments: [{ filename: 'brief.pdf', content: Buffer.from('pdf') }],
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'client@test.com',
      expect.stringContaining('Delivered: Growth pack'),
      expect.stringContaining('https://app.test/sites/anna'),
      expect.stringContaining('Brief'),
      [{ filename: 'brief.pdf', content: expect.any(Buffer) }],
    );
  });

  it('sendDeliverableReadyToClient falls back when name and artifacts are missing', async () => {
    await service.sendDeliverableReadyToClient({
      toEmail: 'client@test.com',
      toName: '',
      deliverableName: 'Growth pack',
      deliverableId: 'del-2',
      paymentId: 'pay-del-4',
    });

    const textBody = sendEmail.mock.calls[0][3] as string;
    expect(textBody).toContain('Hi there,');
    expect(textBody).toContain('Check your dashboard for full delivery details.');
  });

  it('sendDeliverableQaPendingToAdmin uses app.url when webUrl is unset', async () => {
    delete (config as { app: { webUrl?: string; url: string } }).app.webUrl;
    (config as { app: { url: string } }).app.url = 'https://fallback.test/';

    await service.sendDeliverableQaPendingToAdmin({
      toEmail: 'ops@test.com',
      clientName: 'Acme',
      deliverableName: 'Starter site',
      paymentId: 'pay-del-5',
      artifactCount: 2,
      publicUrl: 'sites/acme',
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'ops@test.com',
      expect.any(String),
      expect.stringContaining('https://fallback.test/sites/acme'),
      expect.any(String),
    );
  });
});
