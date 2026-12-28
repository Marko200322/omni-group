import { query } from '../../../database/connection';
import { config } from '../../../config';
import { ValidationError } from '../../../utils/errors';
import { AvatarAgentService } from '../../video-meetings/service/avatar-agent.service';
import type { OwnerInboundChannel } from '../repository/owner-inbound-sessions.repository';
import { OwnerInboundSessionsRepository } from '../repository/owner-inbound-sessions.repository';
import { OwnerInboundDeliveryService } from './owner-inbound-delivery.service';

export type OwnerInboundHandleResult = {
  replied: boolean;
  ignored?: boolean;
  reason?: string;
  replyPreview?: string;
  sessionId?: string;
  delivery?: { ok: boolean; dryRun?: boolean; skipped?: boolean };
};

export class OmiOwnerInboundService {
  constructor(
    private readonly avatar = new AvatarAgentService(),
    private readonly sessions = new OwnerInboundSessionsRepository(),
    private readonly delivery = new OwnerInboundDeliveryService(),
  ) {}

  async resolveAdminUserId(): Promise<string | null> {
    const email = config.admin.email.trim().toLowerCase();
    if (!email) return null;
    const { rows } = await query<{ id: string }>(
      `SELECT id FROM users
       WHERE LOWER(email) = $1
         AND role IN ('admin', 'superadmin')
         AND is_active = true
       LIMIT 1`,
      [email],
    );
    return rows[0]?.id ?? null;
  }

  isOwnerTelegramChat(chatId: string): boolean {
    const ownerChat = config.autonomy.telegram.chatId.trim();
    return Boolean(ownerChat) && String(chatId).trim() === ownerChat;
  }

  private async ensureSession(
    adminUserId: string,
    channel: OwnerInboundChannel,
    channelKey: string,
  ): Promise<string> {
    const existing = await this.sessions.findActiveSession(adminUserId, channel, channelKey);
    if (existing.rows[0]?.id) return existing.rows[0].id;

    const started = await this.avatar.startSession(adminUserId, 'support', undefined, {
      freshConsultation: false,
    });
    const sessionId = started.sessionId;
    await query(
      `UPDATE avatar_conversation_sessions
       SET metadata = metadata || $2::jsonb, updated_at = NOW()
       WHERE id = $1`,
      [
        sessionId,
        JSON.stringify({
          ownerInbound: true,
          channel,
          channelKey,
        }),
      ],
    );
    return sessionId;
  }

  private extractReplyText(chatResult: Awaited<ReturnType<AvatarAgentService['chat']>>): string {
    const text = chatResult.message?.text?.trim() ?? '';
    return text.slice(0, 4000);
  }

  async handleTelegramMessage(chatId: string, text: string): Promise<OwnerInboundHandleResult> {
    if (!config.ownerInbound.enabled) {
      throw new ValidationError('Owner inbound is disabled');
    }
    if (!this.isOwnerTelegramChat(chatId)) {
      return { replied: false, ignored: true, reason: 'not_owner_chat' };
    }
    const adminUserId = await this.resolveAdminUserId();
    if (!adminUserId) {
      return { replied: false, reason: 'admin_user_missing' };
    }
    const sessionId = await this.ensureSession(adminUserId, 'telegram', chatId);
    const chatResult = await this.avatar.chat(adminUserId, 'support', sessionId, text, { path: '/admin' }, {
      ip: 'owner-inbound-telegram',
      ownerInbound: true,
    });
    const reply = this.extractReplyText(chatResult);
    if (!reply) return { replied: false, reason: 'empty_reply', sessionId };
    const delivery = await this.delivery.sendTelegramReply(reply);
    return {
      replied: delivery.ok,
      sessionId,
      replyPreview: reply.slice(0, 200),
      delivery,
    };
  }

  async handleOwnerEmail(input: {
    from: string;
    subject: string;
    text: string;
    channelKey: string;
  }): Promise<OwnerInboundHandleResult> {
    if (!config.ownerInbound.enabled) {
      throw new ValidationError('Owner inbound is disabled');
    }
    const adminUserId = await this.resolveAdminUserId();
    if (!adminUserId) {
      return { replied: false, reason: 'admin_user_missing' };
    }
    const sessionId = await this.ensureSession(adminUserId, 'email', input.channelKey);
    const userMessage = input.text.trim();
    const chatResult = await this.avatar.chat(
      adminUserId,
      'support',
      sessionId,
      userMessage,
      { path: '/admin' },
      { ip: 'owner-inbound-email', ownerInbound: true },
    );
    const reply = this.extractReplyText(chatResult);
    if (!reply) return { replied: false, reason: 'empty_reply', sessionId };
    const subject = input.subject.startsWith('Re:') ? input.subject : `Re: ${input.subject}`;
    const delivery = await this.delivery.sendEmailReply(input.from, subject, reply);
    return {
      replied: delivery.ok,
      sessionId,
      replyPreview: reply.slice(0, 200),
      delivery,
    };
  }
}