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
  buyer?: InvoiceBuyer;
};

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

    await this.notifications.sendEmail(input.toEmail, subject, html, text, [
      {
        filename: `${proformaNumber}.pdf`,
        content: pdf,
        contentType: 'application/pdf',
      },
    ]);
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

    await this.notifications.sendEmail(input.toEmail, subject, html, text, [
      {
        filename: `${input.invoiceNumber}.pdf`,
        content: pdf,
        contentType: 'application/pdf',
      },
    ]);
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
