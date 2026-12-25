import { config } from '../../../config';
import { normalizeEmail } from './resend-inbound-email';

export function listOwnerInboundSenderEmails(): string[] {
  const configured = config.ownerInbound.allowedSenderEmails
    .map((e) => normalizeEmail(e))
    .filter(Boolean);
  if (configured.length) return [...new Set(configured)];
  const derived = new Set<string>();
  const admin = config.admin.email.trim();
  if (admin) derived.add(normalizeEmail(admin));
  const contactTo = process.env.CONTACT_EMAIL_TO?.trim();
  if (contactTo) derived.add(normalizeEmail(contactTo));
  return [...derived];
}

export function isAllowedOwnerSender(from: string): boolean {
  const allowed = listOwnerInboundSenderEmails();
  if (!allowed.length) return false;
  return allowed.includes(normalizeEmail(from));
}