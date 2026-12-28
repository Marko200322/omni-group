import fs from 'fs';
import path from 'path';
import { parseTelegramInboundMessage } from '../../../modules/owner-inbound/lib/telegram-update';
import {
  parseResendInboundReceived,
  resolveResendInboundEmail,
} from '../../../modules/owner-inbound/lib/resend-inbound-email';
import { isAllowedOwnerSender, listOwnerInboundSenderEmails } from '../../../modules/owner-inbound/lib/owner-email-allowlist';

const fixtureDir = path.join(__dirname, '../../fixtures/owner-inbound');

describe('owner-inbound parsers', () => {
  it('parses Telegram fixture message', () => {
    const update = JSON.parse(
      fs.readFileSync(path.join(fixtureDir, 'telegram-owner-message.json'), 'utf8'),
    );
    const parsed = parseTelegramInboundMessage(update);
    expect(parsed).toEqual({ chatId: '999888777', text: 'Koji paketi su spremni za prodaju?' });
  });

  it('parses Resend email.received fixture with inline body', async () => {
    const payload = JSON.parse(
      fs.readFileSync(path.join(fixtureDir, 'resend-email-received.json'), 'utf8'),
    );
    const partial = parseResendInboundReceived(payload);
    expect(partial?.from).toBe('owner@omnigrouptech.com');
    const full = await resolveResendInboundEmail(payload);
    expect(full?.text).toContain('outreach');
  });

  it('honours owner sender allowlist', () => {
    const { config } = require('../../../config') as typeof import('../../../config');
    const prev = [...config.ownerInbound.allowedSenderEmails];
    config.ownerInbound.allowedSenderEmails = ['owner@omnigrouptech.com'];
    expect(listOwnerInboundSenderEmails()).toContain('owner@omnigrouptech.com');
    expect(isAllowedOwnerSender('owner@omnigrouptech.com')).toBe(true);
    expect(isAllowedOwnerSender('stranger@example.com')).toBe(false);
    config.ownerInbound.allowedSenderEmails = prev;
  });
});