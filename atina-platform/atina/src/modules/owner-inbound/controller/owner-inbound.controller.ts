import type { Request, Response } from 'express';
import { timingSafeEqual } from 'crypto';
import { config } from '../../../config';
import { sendError, sendSuccess } from '../../../utils/response';
import { verifyResendSvixSignature } from '../../marketing/lib/email-engagement';
import { parseTelegramInboundMessage } from '../lib/telegram-update';
import { isAllowedOwnerSender, listOwnerInboundSenderEmails } from '../lib/owner-email-allowlist';
import { normalizeEmail, resolveResendInboundEmail } from '../lib/resend-inbound-email';
import { OmiOwnerInboundService } from '../service/omi-owner-inbound.service';

function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function rawBodyString(req: Request): string {
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  const raw = (req as Request & { rawBody?: Buffer | string }).rawBody;
  if (typeof raw === 'string') return raw;
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  return JSON.stringify(req.body ?? {});
}

export class OwnerInboundController {
  private readonly service = new OmiOwnerInboundService();

  status = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, {
      enabled: config.ownerInbound.enabled,
      dryRun: config.ownerInbound.dryRun,
      telegramConfigured: Boolean(
        config.autonomy.telegram.botToken.trim() && config.autonomy.telegram.chatId.trim(),
      ),
      resendConfigured: Boolean(config.resend.apiKey.trim() && config.resend.from.trim()),
      allowedSenders: listOwnerInboundSenderEmails().length,
      inboundMailbox: config.ownerInbound.inboundMailbox.trim() || null,
    });
  };

  telegramWebhook = async (req: Request, res: Response): Promise<void> => {
    if (!config.ownerInbound.enabled) {
      sendError(res, 'OMI_OWNER_INBOUND_ENABLED is false', 503, 'OWNER_INBOUND_DISABLED');
      return;
    }
    const secret = config.ownerInbound.telegramWebhookSecret.trim();
    if (secret) {
      const headerSecret = String(req.headers['x-telegram-bot-api-secret-token'] ?? '');
      if (!secretsEqual(headerSecret, secret)) {
        sendError(res, 'Invalid Telegram webhook secret', 401, 'WEBHOOK_UNAUTHORIZED');
        return;
      }
    } else if (config.app.isProd) {
      sendError(res, 'TELEGRAM_WEBHOOK_SECRET not configured', 503, 'WEBHOOK_UNCONFIGURED');
      return;
    }

    const body =
      req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)
        ? req.body
        : (JSON.parse(rawBodyString(req) || '{}') as Record<string, unknown>);

    const parsed = parseTelegramInboundMessage(body);
    if (!parsed) {
      sendSuccess(res, { ok: true, ignored: true, reason: 'no_text_message' });
      return;
    }

    const result = await this.service.handleTelegramMessage(parsed.chatId, parsed.text);
    sendSuccess(res, { ok: true, ...result });
  };

  resendInboundWebhook = async (req: Request, res: Response): Promise<void> => {
    if (!config.ownerInbound.enabled) {
      sendError(res, 'OMI_OWNER_INBOUND_ENABLED is false', 503, 'OWNER_INBOUND_DISABLED');
      return;
    }
    const secret = config.ownerInbound.resendInboundWebhookSecret.trim();
    const svixId = String(req.headers['svix-id'] ?? '');
    const svixTimestamp = String(req.headers['svix-timestamp'] ?? '');
    const svixSignature = String(req.headers['svix-signature'] ?? '');
    const raw = rawBodyString(req);

    if (secret) {
      let ok = false;
      if (svixId && svixTimestamp && svixSignature) {
        ok = verifyResendSvixSignature({
          rawBody: raw,
          svixId,
          svixTimestamp,
          svixSignature,
          secret,
        });
      } else {
        ok = secretsEqual(String(req.headers['x-resend-webhook-secret'] ?? ''), secret);
      }
      if (!ok) {
        sendError(res, 'Invalid webhook signature', 401, 'WEBHOOK_UNAUTHORIZED');
        return;
      }
    } else if (config.app.isProd) {
      sendError(res, 'RESEND_INBOUND_WEBHOOK_SECRET not configured', 503, 'WEBHOOK_UNCONFIGURED');
      return;
    }

    const body =
      req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)
        ? (req.body as Record<string, unknown>)
        : (JSON.parse(raw || '{}') as Record<string, unknown>);

    const inbound = await resolveResendInboundEmail(body);
    if (!inbound) {
      sendSuccess(res, { ok: true, ignored: true, reason: 'not_inbound_email' });
      return;
    }
    if (!isAllowedOwnerSender(inbound.from)) {
      sendSuccess(res, { ok: true, ignored: true, reason: 'sender_not_allowed' });
      return;
    }

    const channelKey = normalizeEmail(inbound.from);
    const result = await this.service.handleOwnerEmail({
      from: inbound.from,
      subject: inbound.subject,
      text: inbound.text,
      channelKey,
    });
    sendSuccess(res, { ok: true, ...result });
  };
}