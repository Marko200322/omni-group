/** Customer-facing defaults: the Omni company, never the internal ATINA platform name. */
export const DEFAULT_BRAND_NAME = 'Omni Group Tech';
export const DEFAULT_EMAIL_FROM = 'noreply@omnigrouptech.com';
/** Bank-transfer reference prefix (`OMNI-…`). References issued before launch start with `ATINA-` and stay valid. */
export const DEFAULT_PAYMENT_REFERENCE_PREFIX = 'OMNI';

export const COMPANY_LEGAL_ENV_KEYS = [
  'COMPANY_LEGAL_NAME',
  'COMPANY_TAX_ID',
  'COMPANY_ADDRESS',
  'COMPANY_REGISTRATION_NUMBER',
] as const;

type Env = Record<string, string | undefined>;

const trimmed = (env: Env, key: string): string => (env[key] ?? '').trim();

const SMTP_USER_PLACEHOLDERS = ['your_', 'example', 'change-me', 'placeholder'];

/** Resend or SMTP — the only transports that carry the proforma/invoice PDF attachments. */
export function transactionalEmailProviderConfigured(env: Env): boolean {
  if (trimmed(env, 'RESEND_API_KEY')) return true;
  const smtpEnabled = trimmed(env, 'SMTP_ENABLED').toLowerCase() !== 'false';
  const smtpUser = trimmed(env, 'SMTP_USER').toLowerCase();
  return smtpEnabled && smtpUser.length > 0 && !SMTP_USER_PLACEHOLDERS.some((m) => smtpUser.includes(m));
}

export function missingCompanyLegalFields(env: Env): string[] {
  return COMPANY_LEGAL_ENV_KEYS.filter((key) => !trimmed(env, key));
}

/** Production launch gaps that do not block boot but break invoices or client email. */
export function launchEnvWarnings(env: Env): string[] {
  const warnings: string[] = [];
  if (!transactionalEmailProviderConfigured(env)) {
    warnings.push(
      'No transactional email provider: set RESEND_API_KEY (or SMTP_USER/SMTP_PASSWORD). Proforma, invoice, ' +
        'email-verification and password-reset emails will not be delivered.',
    );
  }
  if (!trimmed(env, 'EMAIL_FROM') && !trimmed(env, 'CONTACT_EMAIL_FROM')) {
    warnings.push(
      `EMAIL_FROM is not set; transactional email is sent as ${DEFAULT_EMAIL_FROM}. ` +
        'Set EMAIL_FROM to an address on a domain verified with your email provider.',
    );
  }
  const missing = missingCompanyLegalFields(env);
  if (missing.length) {
    warnings.push(
      `${missing.join(', ')} not set. Paid documents are issued as "Payment receipt" instead of "Invoice" ` +
        'and the issuer block on proforma/invoice PDFs is incomplete.',
    );
  }
  if (!trimmed(env, 'INVOICE_VAT_STATUS_NOTE')) {
    warnings.push(
      'INVOICE_VAT_STATUS_NOTE is not set: proforma/invoice PDFs carry no seller VAT status line. Ask the ' +
        'accountant and set not_in_vat_system, in_vat_system or custom text.',
    );
  }
  return warnings;
}
