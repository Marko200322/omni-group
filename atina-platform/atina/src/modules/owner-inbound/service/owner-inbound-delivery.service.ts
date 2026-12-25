import { config } from '../../../config';
import { sendTelegramDirect } from '../../../integrations/telegram-direct';
import { NotificationsService } from '../../notifications/service/notifications.service';
import logger from '../../../utils/logger';

export type OwnerDeliveryResult = { ok: boolean; dryRun?: boolean; skipped?: boolean };

export class OwnerInboundDeliveryService {
  private readonly notifications = new NotificationsService();

  async sendTelegramReply(text: string): Promise<OwnerDeliveryResult> {
    if (config.ownerInbound.dryRun) {
      return { ok: true, dryRun: true };
    }
    const token = config.autonomy.telegram.botToken.trim();
    const chatId = config.autonomy.telegram.chatId.trim();
    if (!token || !chatId) {
      logger.warn('Owner inbound Telegram reply skipped — bot not configured');
      return { ok: false, skipped: true };
    }
    const ok = await sendTelegramDirect(token, chatId, text);
    return { ok };
  }

  async sendEmailReply(to: string, subject: string, text: string): Promise<OwnerDeliveryResult> {
    if (config.ownerInbound.dryRun) {
      return { ok: true, dryRun: true };
    }
    const from = config.resend.from.trim();
    if (!config.resend.apiKey.trim() || !from) {
      logger.warn('Owner inbound email reply skipped — Resend not configured');
      return { ok: false, skipped: true };
    }
    try {
      await this.notifications.sendEmail(
        to,
        subject,
        `<pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(text)}</pre>`,
        text,
      );
      return { ok: true };
    } catch (err) {
      logger.warn('Owner inbound email reply failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      return { ok: false };
    }
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}