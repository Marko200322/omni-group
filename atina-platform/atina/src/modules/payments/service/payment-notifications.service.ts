import { config } from '../../../config';
import { DEFAULT_BRAND_NAME, DEFAULT_PAYMENT_REFERENCE_PREFIX } from '../../../config/launch-env';
import { adminOpsNotifier } from '../../admin/service/admin-ops-notifier.service';
import { NotificationsService } from '../../notifications/service/notifications.service';
import logger from '../../../utils/logger';
import {
  formatBillingCycleSr,
  formatDateSr,
  formatMoney,
  renderAdminPendingEmail,
  renderManualCheckoutInvoiceEmail,
  renderPaidInvoiceEmail,
  escapeHtml,
  type InvoiceLineItem,
} from '../templates/invoice-email.template';
import { generateInvoicePdfBuffer, generateProformaPdfBuffer } from './invoice-pdf.service';
import { invoiceTaxSummary, resolveInvoiceTaxNote, type InvoiceBuyer } from '../lib/invoice-tax-notes';
import { orderDocuments, type Attachment, type IssuedContract, type OrderDocumentsService } from './order-documents.service';
import type { ContractTemplateContext } from '../lib/contract-templates';

export { formatBillingCycleSr, formatDateSr, type InvoiceLineItem };

/** `ATINA` is the pre-launch prefix: payments created before the switch keep their `ATINA-…` reference. */
const LEGACY_REFERENCE_PREFIXES = ['ATINA'];

function stripReferencePrefix(reference: string): string {
  const prefixes = [config.payments.manual.referencePrefix, DEFAULT_PAYMENT_REFERENCE_PREFIX, ...LEGACY_REFERENCE_PREFIXES]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p));
  const upper = reference.toUpperCase();
  const match = prefixes.find((p) => upper.startsWith(p.toUpperCase()));
  return match ? reference.slice(match.length).replace(/^-/, '') : reference;
}

export function buildProformaNumber(reference: string, date = new Date()): string {
  const ym = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
  const suffix = stripReferencePrefix(reference).slice(-8).toUpperCase() || reference.slice(-6).toUpperCase();
  return `PRO-${ym}-${suffix}`;
}

function invoiceBrand() {
  return {
    name: config.app.brandName.trim() || DEFAULT_BRAND_NAME,
    url: (config.app.webUrl || config.app.url || 'https://omnigrouptech.com').replace(/\/+$/, ''),
    tagline: 'Digital platform for growth and automation',
    supportEmail: config.paymentNotifyEmail.trim() || config.admin.email || undefined,
  };
}

export type ManualCheckoutEmailInput = {
  toEmail: string;
  toName: string;
  planName: string;
  planSlug: string;
  planDescription?: string;
  billingCycle: string;
  amount: number;
  currency: string;
  reference: string;
  instructions: Record<string, string>;
  paymentId: string;
  buyer?: InvoiceBuyer;
  /** Buyer account: with it the order form / services agreement is issued, stored and attached. */
  userId?: string;
};

export type PaymentPendingAdminInput = {
  userEmail: string;
  userName: string;
  planName: string;
  billingCycle: string;
  amount: number;
  currency: string;
  reference: string;
  paymentId: string;
};

export type InvoicePaidEmailInput = {
  toEmail: string;
  toName: string;
  invoiceNumber: string;
  planName: string;
  planSlug: string;
  planDescription?: string;
  billingCycle: string;
  amount: number;
  total: number;
  currency: string;
  paymentId: string;
  lineItems: InvoiceLineItem[];
  periodStart: string;
  periodEnd: string;
  purchasedAt: string;
  /** Bank-transfer reference the buyer paid with (manual payments); printed on the invoice. */
  paymentReference?: string;
  /** How the buyer paid, e.g. `Bank transfer`, `PayPal`; printed on the invoice. */
  paymentMethod?: string;
  /** Provider transaction id (PayPal capture id). */
  paymentTransactionId?: string;
  /** ISO time the provider reported the payment as completed. */
  paidAt?: string;
  buyer?: InvoiceBuyer;
  /** Buyer account: with it the order contract is attached again (accepted/signed copy when available). */
  userId?: string;
};

function contractBilling(billingCycle: string): ContractTemplateContext['billing'] {
  if (billingCycle === 'monthly' || billingCycle === 'yearly') return billingCycle;
  return 'one_time';
}

function contractEmailNote(contract: IssuedContract): { html: string; text: string } {
  const title = `${contract.document.number}`;
  const text = contract.esign
    ? `The contract ${title} is attached. You will receive a separate e-signature request by email; please sign it before paying. / Ugovor ${title} je u prilogu; zahtev za elektronski potpis stiže posebnim mejlom.`
    : `The contract ${title} is attached. Please review and accept it in your portal before paying: ${contract.reviewUrl} / Ugovor ${title} je u prilogu; pregledajte ga i prihvatite u portalu pre uplate.`;
  return {
    text,
    html: `<p style="margin:16px 0;padding:12px 16px;border-left:3px solid #7c3aed;background:#f5f3ff;font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${escapeHtml(text)}</p>`,
  };
}

function withNote(html: string, text: string, note: { html: string; text: string }) {
  const at = html.lastIndexOf('</body>');
  return {
    html: at >= 0 ? `${html.slice(0, at)}${note.html}${html.slice(at)}` : `${html}${note.html}`,
    text: `${text}\n\n${note.text}`,
  };
}

function invoiceIssuer() {
  const manual = config.payments.manual;
  return {
    companyLegalName: manual.companyLegalName,
    companyTaxId: manual.companyTaxId,
    companyRegistrationNumber: manual.companyRegistrationNumber,
    companyAddress: manual.companyAddress,
  };
}

function invoiceBank() {
  const manual = config.payments.manual;
  return {
    accountName: manual.accountName,
    iban: manual.iban,
    bankName: manual.bankName,
    swift: manual.swift,
  };
}

export class PaymentNotificationsService {
  private readonly notifications = new NotificationsService();

  constructor(private readonly documents: Pick<OrderDocumentsService, 'issueForCheckout' | 'contractAttachmentForInvoice'> = orderDocuments) {}

  private paymentNotifyEmail(): string {
    return config.paymentNotifyEmail.trim() || config.admin.email;
  }

  async sendManualCheckoutInstructions(input: ManualCheckoutEmailInput): Promise<void> {
    const issueDate = new Date().toISOString();
    const proformaNumber = buildProformaNumber(input.reference, new Date(issueDate));
    const taxTreatment = resolveInvoiceTaxNote(input.buyer);
    const taxNote = taxTreatment?.note || undefined;
    const { extraNotes } = invoiceTaxSummary(taxTreatment, { total: input.amount, currency: input.currency, kind: 'proforma' });
    const instructions = {
      ...input.instructions,
      companyRegistrationNumber:
        input.instructions.companyRegistrationNumber ?? config.payments.manual.companyRegistrationNumber,
    };
    const { subject, html, text } = renderManualCheckoutInvoiceEmail({
      brand: invoiceBrand(),
      toName: input.toName,
      toEmail: input.toEmail,
      planName: input.planName,
      planSlug: input.planSlug,
      planDescription: input.planDescription,
      billingCycle: input.billingCycle,
      amount: input.amount,
      currency: input.currency,
      reference: input.reference,
      proformaNumber,
      instructions,
      issueDate,
      buyer: input.buyer,
      taxNote,
      extraNotes,
    });

    const pdf = await generateProformaPdfBuffer({
      proformaNumber,
      brandName: invoiceBrand().name,
      website: invoiceBrand().url,
      supportEmail: invoiceBrand().supportEmail,
      toName: input.toName,
      toEmail: input.toEmail,
      planName: input.planName,
      billingCycle: input.billingCycle,
      amount: input.amount,
      currency: input.currency,
      reference: input.reference,
      instructions,
      issueDate,
      buyer: input.buyer,
      taxNote,
      taxTreatment,
    });

    const attachments: Attachment[] = [{ filename: `${proformaNumber}.pdf`, content: pdf, contentType: 'application/pdf' }];
    let body = { html, text };
    if (input.userId) {
      try {
        const contract = await this.documents.issueForCheckout({
          userId: input.userId,
          paymentId: input.paymentId,
          reference: input.reference,
          proformaNumber,
          issueDate,
          proformaPdf: pdf,
          toName: input.toName,
          toEmail: input.toEmail,
          buyer: input.buyer,
          currency: input.currency,
          items: [{ description: input.planName, billingCycle: input.billingCycle, quantity: 1, unitPrice: input.amount }],
          billing: contractBilling(input.billingCycle),
        });
        if (contract) {
          attachments.push(contract.attachment);
          body = withNote(html, text, contractEmailNote(contract));
        }
      } catch (error) {
        logger.error('Order contract was not issued; proforma sent without it', {
          paymentId: input.paymentId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    await this.notifications.sendEmail(input.toEmail, subject, body.html, body.text, attachments);
  }

  async notifyAdminPaymentPending(input: PaymentPendingAdminInput): Promise<void> {
    const adminTo = this.paymentNotifyEmail();
    const dashboardUrl = webAppUrl('/admin');
    const { subject, html, text } = renderAdminPendingEmail({
      brand: invoiceBrand(),
      userEmail: input.userEmail,
      userName: input.userName,
      planName: input.planName,
      billingCycle: input.billingCycle,
      amount: input.amount,
      currency: input.currency,
      reference: input.reference,
      paymentId: input.paymentId,
      dashboardUrl,
      issueDate: new Date().toISOString(),
    });

    await this.notifications.sendEmail(adminTo, subject, html, text);

    void adminOpsNotifier.notify('payment_pending', [
      `Klijent: ${input.userName} (${input.userEmail})`,
      `Paket: ${input.planName} · ${formatBillingCycleSr(input.billingCycle)}`,
      `Iznos: ${formatMoney(input.amount, input.currency)}`,
      `Referenca: ${input.reference}`,
      `Payment ID: ${input.paymentId}`,
    ]);

    try {
      const { WebPushService } = await import('../../admin/service/web-push.service');
      const { WebPushRepository } = await import('../../admin/repository/web-push.repository');
      const push = new WebPushService();
      if (push.isConfigured()) {
        await push.notifyAdmins({
          title: 'New payment pending',
          body: `${input.userName} · ${formatMoney(input.amount, input.currency)} · ${input.planName}`,
          url: '/admin/billing',
          tag: `payment-pending-${input.paymentId}`,
        });
      }
      const adminIds = await new WebPushRepository().listAdminUserIds();
      const title = 'New payment pending';
      const message = `${input.userName} · ${formatMoney(input.amount, input.currency)} · ${input.planName}`;
      await Promise.all(
        adminIds.map((userId) =>
          this.notifications.createNotification({
            userId,
            type: 'payment_pending',
            title,
            message,
            actionUrl: '/admin/billing',
            metadata: {
              paymentId: input.paymentId,
              reference: input.reference,
              planName: input.planName,
            },
          }),
        ),
      );
    } catch {
      /* push / in-app optional */
    }
  }

  async sendInvoiceConfirmationToClient(input: InvoicePaidEmailInput): Promise<void> {
    const billingUrl = webAppUrl('/dashboard/billing');
    const taxTreatment = resolveInvoiceTaxNote(input.buyer);
    const taxNote = taxTreatment?.note || undefined;
    const issuer = invoiceIssuer();
    const { extraNotes } = invoiceTaxSummary(taxTreatment, {
      total: input.total,
      currency: input.currency,
      kind: issuer.companyLegalName?.trim() && issuer.companyTaxId?.trim() ? 'invoice' : 'receipt',
    });
    const { subject, html, text } = renderPaidInvoiceEmail({
      brand: invoiceBrand(),
      toName: input.toName,
      toEmail: input.toEmail,
      invoiceNumber: input.invoiceNumber,
      planName: input.planName,
      planSlug: input.planSlug,
      planDescription: input.planDescription,
      billingCycle: input.billingCycle,
      amount: input.amount,
      total: input.total,
      currency: input.currency,
      lineItems: input.lineItems,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      purchasedAt: input.purchasedAt,
      paymentReference: input.paymentReference,
      paymentMethod: input.paymentMethod,
      paymentTransactionId: input.paymentTransactionId,
      paidAt: input.paidAt,
      billingUrl,
      issuer,
      bank: invoiceBank(),
      buyer: input.buyer,
      taxNote,
      extraNotes,
    });

    const pdf = await generateInvoicePdfBuffer({
      invoiceNumber: input.invoiceNumber,
      brandName: invoiceBrand().name,
      website: invoiceBrand().url,
      supportEmail: invoiceBrand().supportEmail,
      paymentReference: input.paymentReference,
      paymentMethod: input.paymentMethod,
      paymentTransactionId: input.paymentTransactionId,
      paidAt: input.paidAt,
      toName: input.toName,
      toEmail: input.toEmail,
      planName: input.planName,
      billingCycle: input.billingCycle,
      amount: input.amount,
      total: input.total,
      currency: input.currency,
      lineItems: input.lineItems,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      purchasedAt: input.purchasedAt,
      issuer: { ...issuer, accountName: config.payments.manual.accountName },
      bank: invoiceBank(),
      buyer: input.buyer,
      taxNote,
      taxTreatment,
    });

    const attachments: Attachment[] = [{ filename: `${input.invoiceNumber}.pdf`, content: pdf, contentType: 'application/pdf' }];
    if (input.userId) {
      try {
        const reference = input.paymentReference || input.paymentId;
        const contract = await this.documents.contractAttachmentForInvoice({
          userId: input.userId,
          paymentId: input.paymentId,
          reference,
          proformaNumber: buildProformaNumber(reference, new Date(input.purchasedAt)),
          issueDate: input.purchasedAt,
          toName: input.toName,
          toEmail: input.toEmail,
          buyer: input.buyer,
          currency: input.currency,
          items: (input.lineItems.length
            ? input.lineItems
            : [{ description: input.planName, amount: input.total, quantity: 1 }]
          ).map((item) => ({ description: item.description, billingCycle: input.billingCycle, quantity: item.quantity ?? 1, unitPrice: item.amount })),
          billing: contractBilling(input.billingCycle),
        });
        if (contract) attachments.push(contract);
      } catch (error) {
        logger.error('Order contract not attached to the invoice email', {
          paymentId: input.paymentId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    await this.notifications.sendEmail(input.toEmail, subject, html, text, attachments);
  }

  buildPurchaseConfirmedMessage(input: {
    planName: string;
    billingCycle: string;
    total: number;
    currency: string;
    invoiceNumber: string;
    periodEnd: string;
  }): string {
    return [
      `Purchased: ${input.planName} (${formatBillingCycleSr(input.billingCycle)}).`,
      `Amount: ${formatMoney(input.total, input.currency)}.`,
      `Invoice: ${input.invoiceNumber}.`,
      `Plan active until ${formatDateSr(input.periodEnd)}.`,
    ].join(' ');
  }

  async createInAppPaymentNotification(
    userId: string,
    type: 'payment_pending' | 'payment_confirmed',
    title: string,
    message: string,
    metadata?: Record<string, unknown>
  ): Promise<void> {
    try {
      await this.notifications.createNotification({
        userId,
        type,
        title,
        message,
        channel: 'in_app',
        actionUrl: '/dashboard/billing',
        metadata,
      });
    } catch (err) {
      logger.warn('In-app payment notification failed', {
        userId,
        type,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async sendPaymentRejectedToClient(input: {
    toEmail: string;
    toName: string;
    productLabel: string;
    amount: number;
    currency: string;
    reason: string;
    paymentId: string;
  }): Promise<void> {
    const brand = invoiceBrand();
    const subject = `Payment update — ${input.productLabel}`;
    const amount = formatMoney(input.amount, input.currency);
    const support = brand.supportEmail ?? brand.url;
    const text = [
      `Hello ${input.toName},`,
      '',
      `We reviewed your pending payment (${amount} for ${input.productLabel}) and could not confirm it.`,
      '',
      `Reason: ${input.reason}`,
      '',
      `Reference: ${input.paymentId}`,
      '',
      `If you believe this is a mistake, reply to this email or contact us at ${support}.`,
      '',
      brand.name,
      brand.url,
    ].join('\n');
    const html = [
      `<p>Hello ${escapeHtml(input.toName)},</p>`,
      `<p>We reviewed your pending payment (<strong>${escapeHtml(amount)}</strong> for <strong>${escapeHtml(input.productLabel)}</strong>) and could not confirm it.</p>`,
      `<p><strong>Reason:</strong> ${escapeHtml(input.reason)}</p>`,
      `<p style="font-size:12px;color:#666">Reference: ${escapeHtml(input.paymentId)}</p>`,
      `<p>If you believe this is a mistake, contact us at <a href="mailto:${escapeHtml(support)}">${escapeHtml(support)}</a>.</p>`,
    ].join('');
    await this.notifications.sendEmail(input.toEmail, subject, html, text);
  }

  async sendDeliverableQaPendingToAdmin(input: {
    toEmail: string;
    clientName: string;
    deliverableName: string;
    paymentId: string;
    artifactCount: number;
    publicUrl?: string;
  }): Promise<void> {
    const adminUrl = webAppUrl('/admin');
    const body = [
      'Fulfillment QA review required',
      '',
      `Client: ${input.clientName}`,
      `Deliverable: ${input.deliverableName}`,
      `Payment: ${input.paymentId}`,
      `Artifacts: ${input.artifactCount}`,
      input.publicUrl ? `Site: ${webAppUrl(input.publicUrl)}` : '',
      '',
      `Review and approve in admin: ${adminUrl}`,
    ]
      .filter(Boolean)
      .join('\n');

    await this.notifications.sendEmail(
      input.toEmail,
      `QA pending: ${input.deliverableName}`,
      body.replace(/\n/g, '<br/>'),
      body,
    );

    void adminOpsNotifier.notify('fulfillment_qa', [
      `Klijent: ${input.clientName}`,
      `Paket: ${input.deliverableName}`,
      `Payment: ${input.paymentId}`,
      `Artifacts: ${input.artifactCount}`,
      input.publicUrl ? `URL: ${webAppUrl(input.publicUrl)}` : '',
    ]);
  }

  /** Telegram goes out even when the email transport is missing or fails. */
  async sendDeliverableFailedToAdmin(input: {
    toEmail: string | null;
    clientName: string;
    deliverableName: string;
    paymentId: string;
    error: string;
  }): Promise<void> {
    const adminUrl = webAppUrl('/admin/billing');
    const reason = input.error.slice(0, 600);
    void adminOpsNotifier.notify('fulfillment_failed', [
      `Klijent: ${input.clientName}`,
      `Paket: ${input.deliverableName}`,
      `Payment: ${input.paymentId}`,
      reason,
    ]);
    if (!input.toEmail) return;
    const body = [
      'A paid delivery failed and is not visible to the client',
      '',
      `Client: ${input.clientName}`,
      `Deliverable: ${input.deliverableName}`,
      `Payment: ${input.paymentId}`,
      `Error: ${reason}`,
      '',
      `Open the fulfillment queue and use "Retry delivery": ${adminUrl}`,
    ].join('\n');
    await this.notifications.sendEmail(
      input.toEmail,
      `Delivery failed: ${input.deliverableName}`,
      escapeHtml(body).replace(/\n/g, '<br/>'),
      body,
    );
  }

  async sendDeliverableReadyToClient(input: {
    toEmail: string;
    toName: string;
    deliverableName: string;
    deliverableId: string;
    publicUrl?: string;
    paymentId: string;
    artifactLabels?: string[];
    attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
  }): Promise<void> {
    const siteLine = input.publicUrl
      ? `\n\nYour deliverable is live: ${webAppUrl(input.publicUrl)}`
      : '';
    const artifactLine =
      input.artifactLabels?.length ?
        `\n\nIncluded documents:\n${input.artifactLabels.map((l) => `• ${l}`).join('\n')}`
      : '\n\nCheck your dashboard for full delivery details.';
    const body = [
      `Hi ${input.toName || 'there'},`,
      '',
      `Your order **${input.deliverableName}** has been delivered automatically.`,
      siteLine,
      artifactLine,
      '',
      'Thank you for your business.',
    ].join('\n');

    await this.notifications.sendEmail(
      input.toEmail,
      `Delivered: ${input.deliverableName}`,
      body.replace(/\n/g, '<br/>'),
      body,
      input.attachments,
    );
  }
}

function webAppUrl(path: string): string {
  const base = (config.app.webUrl || config.app.url).replace(/\/+$/, '');
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${base}${p}`;
}
