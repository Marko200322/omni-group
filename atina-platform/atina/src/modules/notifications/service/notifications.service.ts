import nodemailer from 'nodemailer';
import { config } from '../../../config';
import { DEFAULT_BRAND_NAME, DEFAULT_EMAIL_FROM } from '../../../config/launch-env';
import { getCommsClient } from '../../../integrations';
import logger from '../../../utils/logger';
import type { NotificationsListQueryDtoType } from '../dto/notifications.dto';
import { NotificationsRepository } from '../repository/notifications.repository';

/** Sender for client-facing (transactional) mail: the Omni company identity, never a relay default. */
export function transactionalSender(): { name: string; email: string; header: string } {
  const email = (config.smtp.from || config.resend.from || '').trim() || DEFAULT_EMAIL_FROM;
  const name = (config.smtp.fromName || '').replace(/["\r\n]/g, '').trim() || DEFAULT_BRAND_NAME;
  return { name, email, header: `"${name}" <${email}>` };
}

export class NotificationsService {
  private readonly repo = new NotificationsRepository();
  private readonly transporter: nodemailer.Transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user
        ? { user: config.smtp.user, pass: config.smtp.password }
        : undefined,
    });
  }

  verifySmtpIfConfigured(): void {
    if (!this.isSmtpConfigured()) return;
    this.transporter
      .verify()
      .then(() => logger.info('SMTP connection verified'))
      .catch((err: Error) => logger.warn('SMTP not available', { error: err.message }));
  }

  isSmtpConfigured(): boolean {
    if (!config.smtp.enabled) return false;
    const smtpUser = (config.smtp.user || '').trim().toLowerCase();
    if (!smtpUser) return false;
    const placeholderMarkers = ['your_', 'example', 'change-me', 'placeholder'];
    return !placeholderMarkers.some((marker) => smtpUser.includes(marker));
  }

  async sendEmail(
    to: string,
    subject: string,
    html: string,
    text?: string,
    attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>,
  ): Promise<void> {
    // Resend first: it sends from our own verified Omni sender; the comms aggregator is a shared relay.
    if (await this.sendViaResend(to, subject, html, text, attachments)) {
      return;
    }

    const comms = getCommsClient();
    if (comms.isConfigured() && !attachments?.length) {
      const sender = transactionalSender();
      const sent = await comms.sendEmail({
        to,
        subject,
        html,
        text,
        channel: 'email',
        from: sender.header,
        fromName: sender.name,
        fromEmail: sender.email,
      });
      if (sent) {
        logger.info('Email sent via comms aggregator', { to, subject });
        return;
      }
    }

    if (!this.isSmtpConfigured()) {
      const msg = attachments?.length
        ? 'Email with attachments not sent — Resend failed and SMTP not configured'
        : 'Email not sent — SMTP not configured';
      logger.warn(msg, { to, subject });
      if (attachments?.length) {
        throw new Error(msg);
      }
      return;
    }
    await this.transporter.sendMail({
      from: transactionalSender().header,
      to,
      subject,
      html,
      text: text || subject,
      attachments: attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType ?? 'application/pdf',
      })),
    });
    logger.info('Email sent', { to, subject, attachments: attachments?.length ?? 0 });
  }

  /**
   * Cold outbound only: Resend (preferred) or SMTP, with custom headers (List-Unsubscribe).
   * Throws when nothing was handed to a provider — callers must never mark such a message as sent.
   * The comms aggregator is skipped because it cannot carry the unsubscribe headers.
   */
  async sendOutboundEmail(input: {
    to: string;
    subject: string;
    html: string;
    text: string;
    from: string;
    fromName: string;
    headers: Record<string, string>;
  }): Promise<{ provider: 'resend' | 'smtp'; providerMessageId: string | null }> {
    const apiKey = config.resend.apiKey?.trim();
    if (apiKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: `"${input.fromName}" <${input.from}>`,
          to: [input.to],
          subject: input.subject,
          html: input.html,
          text: input.text,
          headers: input.headers,
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`Resend rejected outbound email (${res.status}) ${detail.slice(0, 200)}`.trim());
      }
      const body = (await res.json().catch(() => ({}))) as { id?: string };
      return { provider: 'resend', providerMessageId: body.id ?? null };
    }
    if (this.isSmtpConfigured()) {
      const info = await this.transporter.sendMail({
        from: `"${input.fromName}" <${input.from}>`,
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
        headers: input.headers,
      });
      return { provider: 'smtp', providerMessageId: (info as { messageId?: string })?.messageId ?? null };
    }
    throw new Error('No outbound email provider configured (RESEND_API_KEY or SMTP_*)');
  }

  private async sendViaResend(
    to: string,
    subject: string,
    html: string,
    text?: string,
    attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>,
  ): Promise<boolean> {
    const apiKey = config.resend.apiKey?.trim();
    if (!apiKey) return false;

    const payload: Record<string, unknown> = {
      from: transactionalSender().header,
      to: [to],
      subject,
      html,
      text: text || subject,
    };
    if (attachments?.length) {
      payload.attachments = attachments.map((a) => ({
        filename: a.filename,
        content: a.content.toString('base64'),
      }));
    }

    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });

      if (!res.ok) {
        // Degrade to the next transport (SMTP) instead of hard-failing the caller.
        const detail = await res.text().catch(() => '');
        logger.warn('Resend delivery failed — falling back', {
          to,
          subject,
          status: res.status,
          detail: detail ? detail.slice(0, 200) : undefined,
        });
        return false;
      }
      logger.info('Email sent via Resend', { to, subject });
      return true;
    } catch (err) {
      logger.warn('Resend request error — falling back', {
        to,
        subject,
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  }

  async createNotification(data: {
    userId: string;
    type: string;
    title: string;
    message: string;
    channel?: string;
    actionUrl?: string;
    metadata?: Record<string, unknown>;
  }) {
    const channel = data.channel || 'in_app';
    const { rows } = await this.repo.insert({
      userId: data.userId,
      type: data.type,
      title: data.title,
      message: data.message,
      channel,
      actionUrl: data.actionUrl ?? null,
      metadata: data.metadata ?? {},
    });

    if (channel === 'email') {
      const { rows: userRows } = await this.repo.getUserEmail(data.userId);
      if (userRows[0]) {
        await this.sendEmail(
          userRows[0].email,
          data.title,
          `<p>${data.message}</p>${data.actionUrl ? `<p><a href="${data.actionUrl}">View</a></p>` : ''}`
        );
      }
    }
    return rows[0];
  }

  async list(userId: string, query: NotificationsListQueryDtoType) {
    const offset = (query.page - 1) * query.limit;
    const [countResult, listResult] = await this.repo.list(userId, {
      unreadOnly: query.unreadOnly === 'true',
      limit: query.limit,
      offset,
    });
    return {
      rows: listResult.rows,
      total: parseInt(countResult.rows[0]?.count ?? '0', 10),
      page: query.page,
      limit: query.limit,
    };
  }

  async markRead(id: string, userId: string) {
    await this.repo.markRead(id, userId);
  }

  async markAllRead(userId: string) {
    await this.repo.markAllRead(userId);
  }

  async delete(id: string, userId: string) {
    await this.repo.delete(id, userId);
  }

  async unreadCount(userId: string) {
    try {
      await this.repo.markStaleRead(userId, 14);
    } catch (err) {
      logger.warn('Failed to auto-clear stale notifications', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    const { rows } = await this.repo.unreadCount(userId);
    const count = parseInt(rows[0]?.count ?? '0', 10);
    if (count >= 99) {
      try {
        await this.repo.markAllRead(userId);
        return 0;
      } catch (err) {
        logger.warn('Failed to clear flooded notification inbox', {
          userId,
          error: err instanceof Error ? err.message : String(err),
        });
        return 99;
      }
    }
    return count;
  }
}
