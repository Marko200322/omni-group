/**
 * Cold-outbound compliance gates (sender identification, unsubscribe, recipient policy, lawful basis).
 * Pure functions — the send loop in OutboundQueueService applies them before every message.
 */

import { createHmac, timingSafeEqual } from 'crypto';
import { emailDomain } from '../../client-hunter/lib/company-email';

export const DEFAULT_ROLE_LOCAL_PARTS = [
  'info', 'kontakt', 'contact', 'office', 'hello', 'hallo', 'mail', 'post', 'sales', 'vertrieb',
  'service', 'kundenservice', 'team', 'business', 'anfrage', 'anfragen', 'buero', 'empfang',
  'zentrale', 'verwaltung', 'marketing', 'partner', 'kooperation', 'einkauf', 'purchasing',
  'procurement', 'enquiries', 'inquiries', 'management', 'geschaeftsfuehrung', 'gf',
] as const;

/** Application/HR inboxes from job ads — never a sales channel (aggravates UWG/DSGVO risk). */
const APPLICATION_LOCAL_PARTS = new Set([
  'bewerbung', 'bewerbungen', 'karriere', 'career', 'careers', 'jobs', 'job', 'hr', 'personal',
  'personalabteilung', 'recruiting', 'recruitment', 'recruiter', 'talent', 'application',
  'applications', 'apply', 'stellen', 'stellenangebote', 'ausbildung', 'praktikum', 'azubi',
]);

const SYSTEM_LOCAL_PARTS = new Set([
  'datenschutz', 'privacy', 'dsb', 'gdpr', 'dpo', 'abuse', 'postmaster', 'hostmaster', 'webmaster',
  'noreply', 'no-reply', 'donotreply', 'do-not-reply', 'mailer-daemon', 'newsletter', 'unsubscribe',
  'bounce', 'bounces', 'billing', 'rechnung', 'rechnungen', 'invoice', 'invoices', 'buchhaltung',
]);

export type RecipientPolicyResult =
  | { ok: true; localPart: string; domain: string }
  | {
      ok: false;
      reason: 'invalid_address' | 'application_address' | 'system_address' | 'personal_or_unknown_local_part';
    };

function parseLocalPart(email: string): { local: string; domain: string } | null {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at <= 0 || at === e.length - 1) return null;
  return { local: e.slice(0, at).split('+')[0], domain: e.slice(at + 1) };
}

export function parseRoleLocalParts(csv: string | null | undefined): string[] {
  const list = (csv ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.length ? list : [...DEFAULT_ROLE_LOCAL_PARTS];
}

/**
 * Only generic company role inboxes (info@, kontakt@, office@, …) may receive cold email.
 * Personal-looking addresses (max.mustermann@) and application/HR/system inboxes are refused.
 */
export function classifyRecipientAddress(
  email: string | null | undefined,
  allowedRoleLocalParts: readonly string[] = DEFAULT_ROLE_LOCAL_PARTS,
): RecipientPolicyResult {
  const parsed = email ? parseLocalPart(email) : null;
  if (!parsed || !parsed.local || !parsed.domain.includes('.')) return { ok: false, reason: 'invalid_address' };
  const segments = parsed.local.split(/[.\-_]/).filter(Boolean);
  if (segments.some((s) => APPLICATION_LOCAL_PARTS.has(s))) return { ok: false, reason: 'application_address' };
  if (SYSTEM_LOCAL_PARTS.has(parsed.local) || segments.some((s) => SYSTEM_LOCAL_PARTS.has(s))) {
    return { ok: false, reason: 'system_address' };
  }
  const allowed = new Set(allowedRoleLocalParts.map((s) => s.toLowerCase()));
  if (!allowed.has(parsed.local) && !allowed.has(segments[0] ?? '')) {
    return { ok: false, reason: 'personal_or_unknown_local_part' };
  }
  return { ok: true, localPart: parsed.local, domain: parsed.domain };
}

const DACH_TLDS = ['.de', '.at', '.ch', '.li'];

export function isDachRecipient(email: string | null | undefined, locale?: string | null): boolean {
  const domain = email ? emailDomain(email) : '';
  if (DACH_TLDS.some((tld) => domain.endsWith(tld))) return true;
  const region = (locale ?? '').toLowerCase();
  return region === 'de' || region.startsWith('de-');
}

export const LAWFUL_BASES = ['consent', 'existing_customer', 'legitimate_interest_b2b'] as const;
export type LawfulBasis = (typeof LAWFUL_BASES)[number];

export function normalizeLawfulBasis(v: unknown): LawfulBasis | null {
  return typeof v === 'string' && (LAWFUL_BASES as readonly string[]).includes(v) ? (v as LawfulBasis) : null;
}

export type LawfulBasisCheck = { ok: true; basis: LawfulBasis } | { ok: false; reason: string };

export function dachAllowsLegitimateInterestB2b(input: {
  dachAllowLegitimateInterest: boolean;
  dachOwnerB2bPublicOverride?: boolean;
}): boolean {
  return Boolean(input.dachAllowLegitimateInterest || input.dachOwnerB2bPublicOverride);
}

/**
 * Draft-time lawful basis: do not default legitimate-interest B2B for DE/AT/CH
 * when outreach flags disallow it — send gate would block anyway; drafts stay honest.
 */
export function resolveDraftLawfulBasis(input: {
  explicitBasis: unknown;
  leadEmail?: string | null;
  locale?: string | null;
  defaultLawfulBasis: string;
  dachAllowLegitimateInterest: boolean;
  dachOwnerB2bPublicOverride?: boolean;
}): LawfulBasis | null {
  const explicit = normalizeLawfulBasis(input.explicitBasis);
  if (explicit) return explicit;
  const fallback = normalizeLawfulBasis(input.defaultLawfulBasis);
  if (!fallback) return null;
  if (
    fallback === 'legitimate_interest_b2b' &&
    isDachRecipient(input.leadEmail, input.locale) &&
    !dachAllowsLegitimateInterestB2b({
      dachAllowLegitimateInterest: input.dachAllowLegitimateInterest,
      dachOwnerB2bPublicOverride: input.dachOwnerB2bPublicOverride,
    })
  ) {
    return null;
  }
  return fallback;
}

export function evaluateLawfulBasis(input: {
  lawfulBasis: unknown;
  sourceUrl: string | null | undefined;
  dach: boolean;
  dachAllowLegitimateInterest: boolean;
  dachOwnerB2bPublicOverride?: boolean;
}): LawfulBasisCheck {
  const basis = normalizeLawfulBasis(input.lawfulBasis);
  if (!basis) return { ok: false, reason: 'missing_lawful_basis' };
  if (!input.sourceUrl?.trim()) return { ok: false, reason: 'missing_source_url' };
  if (
    input.dach &&
    basis === 'legitimate_interest_b2b' &&
    !dachAllowsLegitimateInterestB2b(input)
  ) {
    return { ok: false, reason: 'dach_requires_consent' };
  }
  return { ok: true, basis };
}

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function sign(email: string, secret: string): string {
  return b64url(createHmac('sha256', secret).update(`unsubscribe:${email}`).digest()).slice(0, 32);
}

/** Stateless unsubscribe token: base64url(email).hmac — works without a DB lookup. */
export function buildUnsubscribeToken(email: string, secret: string): string {
  const normalized = email.trim().toLowerCase();
  return `${b64url(Buffer.from(normalized, 'utf8'))}.${sign(normalized, secret)}`;
}

export function verifyUnsubscribeToken(token: string | null | undefined, secret: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const email = fromB64url(payload).toString('utf8').trim().toLowerCase();
  if (!email.includes('@')) return null;
  const expected = Buffer.from(sign(email, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return email;
}

export function buildUnsubscribeUrl(baseUrl: string, token: string): string {
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}token=${encodeURIComponent(token)}`;
}

/** RFC 2369 + RFC 8058 one-click headers. */
export function buildListUnsubscribeHeaders(unsubscribeUrl: string, mailto?: string | null): Record<string, string> {
  const targets = [`<${unsubscribeUrl}>`];
  if (mailto?.trim()) targets.push(`<mailto:${mailto.trim()}?subject=unsubscribe>`);
  return {
    'List-Unsubscribe': targets.join(', '),
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

export type SenderIdentityInput = {
  legalName: string;
  address: string;
  taxId: string;
  registrationNumber: string;
  contactEmail: string;
};

export type SenderIdentity =
  | ({ ok: true } & SenderIdentityInput)
  | { ok: false; missing: string[] };

/** Same company data as the Impressum / invoices (COMPANY_* env). All fields are required to send. */
export function resolveSenderIdentity(input: Partial<SenderIdentityInput>): SenderIdentity {
  const fields: Array<[keyof SenderIdentityInput, string]> = [
    ['legalName', 'COMPANY_LEGAL_NAME'],
    ['address', 'COMPANY_ADDRESS'],
    ['taxId', 'COMPANY_TAX_ID'],
    ['registrationNumber', 'COMPANY_REGISTRATION_NUMBER'],
    ['contactEmail', 'OUTREACH_FROM_EMAIL'],
  ];
  const missing = fields.filter(([k]) => !input[k]?.trim()).map(([, env]) => env);
  if (missing.length) return { ok: false, missing };
  return {
    ok: true,
    legalName: input.legalName!.trim(),
    address: input.address!.trim(),
    taxId: input.taxId!.trim(),
    registrationNumber: input.registrationNumber!.trim(),
    contactEmail: input.contactEmail!.trim(),
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderComplianceFooter(input: {
  identity: SenderIdentityInput;
  unsubscribeUrl: string;
  sourceUrl?: string | null;
  locale?: string | null;
}): { text: string; html: string } {
  const de = (input.locale ?? '').toLowerCase().startsWith('de');
  const id = input.identity;
  const lines = de
    ? [
        `Absender: ${id.legalName}, ${id.address} · Steuer-Nr. (PIB) ${id.taxId} · Registernr. (MB, APR Serbien) ${id.registrationNumber} · ${id.contactEmail}`,
        input.sourceUrl
          ? `Ihre geschäftliche Adresse stammt aus einer öffentlichen Quelle: ${input.sourceUrl}`
          : 'Ihre geschäftliche Adresse stammt aus einer öffentlichen Quelle.',
        'Sie können der Nutzung Ihrer Daten jederzeit widersprechen (Art. 21 DSGVO). Keine weiteren E-Mails:',
        input.unsubscribeUrl,
      ]
    : [
        `Sender: ${id.legalName}, ${id.address} · Tax ID (PIB) ${id.taxId} · Company reg. no. (MB, APR Serbia) ${id.registrationNumber} · ${id.contactEmail}`,
        input.sourceUrl
          ? `We found your business address in a public source: ${input.sourceUrl}`
          : 'We found your business address in a public source.',
        'You can object to this use of your data at any time. To receive no further emails:',
        input.unsubscribeUrl,
      ];
  const text = `\n\n--\n${lines.join('\n')}`;
  const linkLabel = de ? 'Abmelden' : 'Unsubscribe';
  const html = [
    '<hr style="border:none;border-top:1px solid #ddd;margin:24px 0 12px"/>',
    '<p style="font-size:12px;color:#666;line-height:1.5">',
    lines.slice(0, 3).map(escapeHtml).join('<br/>'),
    `<br/><a href="${escapeHtml(input.unsubscribeUrl)}">${linkLabel}</a>`,
    '</p>',
  ].join('');
  return { text, html };
}
