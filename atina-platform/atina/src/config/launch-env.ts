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

/** `INVOICE_VAT_STATUS` values (also accepted as `INVOICE_VAT_STATUS_NOTE` preset keys). */
const SELLER_VAT_STATUSES = ['in_vat_system', 'not_in_vat_system'];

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
  const vatStatus = trimmed(env, 'INVOICE_VAT_STATUS').toLowerCase();
  const vatStatusNote = trimmed(env, 'INVOICE_VAT_STATUS_NOTE');
  const isPreset = (v: string) => SELLER_VAT_STATUSES.includes(v.toLowerCase());
  if (vatStatus && !isPreset(vatStatus)) {
    warnings.push(
      `INVOICE_VAT_STATUS="${vatStatus}" is not recognised: use in_vat_system or not_in_vat_system. ` +
        'Invoices to Serbian buyers carry no VAT treatment until it is fixed.',
    );
  }
  if (!vatStatusNote && !vatStatus) {
    warnings.push(
      'INVOICE_VAT_STATUS_NOTE is not set (nor INVOICE_VAT_STATUS): proforma/invoice PDFs carry no seller VAT ' +
        'status line and invoices to Serbian buyers no VAT treatment. Ask the accountant and set ' +
        'INVOICE_VAT_STATUS to in_vat_system or not_in_vat_system.',
    );
  } else if (!isPreset(vatStatus) && !isPreset(vatStatusNote)) {
    warnings.push(
      'INVOICE_VAT_STATUS is not set and INVOICE_VAT_STATUS_NOTE is custom text: invoices to Serbian buyers ' +
        'carry no VAT treatment. Set INVOICE_VAT_STATUS to in_vat_system or not_in_vat_system.',
    );
  }
  warnings.push(...paypalEnvWarnings(env));
  return warnings;
}

export const PAYPAL_ENV_KEYS = ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_WEBHOOK_ID'] as const;

/** PayPal checkout is offered only when all of `PAYPAL_ENV_KEYS` are set. */
function paypalEnvWarnings(env: Env): string[] {
  const set = PAYPAL_ENV_KEYS.filter((key) => trimmed(env, key));
  if (!set.length) return [];
  if (set.length < PAYPAL_ENV_KEYS.length) {
    const missing = PAYPAL_ENV_KEYS.filter((key) => !trimmed(env, key));
    return [`${missing.join(', ')} not set: the PayPal button stays hidden until ${PAYPAL_ENV_KEYS.join(', ')} are all set.`];
  }
  if (trimmed(env, 'PAYPAL_MODE').toLowerCase() !== 'live') {
    return ['PAYPAL_MODE is not "live": PayPal checkout uses the sandbox and takes no real payments.'];
  }
  return [];
}
