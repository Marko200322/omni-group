import { config } from '../../../config';

export type ResendInboundEmail = {
  emailId: string;
  from: string;
  to: string[];
  subject: string;
  text: string;
};

function normalizeEmail(addr: string): string {
  const trimmed = addr.trim();
  const match = trimmed.match(/<([^>]+)>/);
  return (match?.[1] ?? trimmed).trim().toLowerCase();
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Map Resend `email.received` webhook payload (partial — body may require API fetch). */
export function parseResendInboundReceived(payload: Record<string, unknown>): Omit<
  ResendInboundEmail,
  'text'
> | null {
  const type = String(payload.type ?? '');
  if (type !== 'email.received') return null;
  const data =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : {};
  const emailId = String(data.email_id ?? data.id ?? '').trim();
  if (!emailId) return null;
  const from = normalizeEmail(String(data.from ?? ''));
  if (!from) return null;
  const toRaw = Array.isArray(data.to) ? data.to : [];
  const to = toRaw.map((row) => normalizeEmail(String(row))).filter(Boolean);
  const subject = String(data.subject ?? '(no subject)').trim();
  return { emailId, from, to, subject };
}

export function extractInlineEmailBody(data: Record<string, unknown>): string {
  if (typeof data.text === 'string' && data.text.trim()) return data.text.trim();
  if (typeof data.body === 'string' && data.body.trim()) return data.body.trim();
  if (typeof data.html === 'string' && data.html.trim()) return stripHtml(data.html);
  return '';
}

/** Load full text for a received email via Resend Receiving API (requires RESEND_API_KEY). */
export async function fetchResendReceivedEmailBody(emailId: string): Promise<string> {
  const apiKey = config.resend.apiKey.trim();
  if (!apiKey || !emailId.trim()) return '';
  try {
    const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return '';
    const json = (await res.json()) as Record<string, unknown>;
    const data =
      json.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : json;
    return extractInlineEmailBody(data);
  } catch {
    return '';
  }
}

export async function resolveResendInboundEmail(
  payload: Record<string, unknown>,
): Promise<ResendInboundEmail | null> {
  const partial = parseResendInboundReceived(payload);
  if (!partial) return null;
  const data =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : {};
  let text = extractInlineEmailBody(data);
  if (!text) {
    text = await fetchResendReceivedEmailBody(partial.emailId);
  }
  if (!text) return null;
  return { ...partial, text: text.slice(0, 8000) };
}

export { normalizeEmail };