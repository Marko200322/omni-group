import {
  DEFAULT_EMAIL_FROM,
  launchEnvWarnings,
  missingCompanyLegalFields,
  transactionalEmailProviderConfigured,
} from '../../config/launch-env';

const COMPLETE = {
  RESEND_API_KEY: 're_live_key',
  EMAIL_FROM: 'billing@omnigrouptech.com',
  COMPANY_LEGAL_NAME: 'Omni Group Tech DOO',
  COMPANY_TAX_ID: '123456789',
  COMPANY_ADDRESS: 'Knez Mihailova 1, Beograd',
  COMPANY_REGISTRATION_NUMBER: '12345678',
  INVOICE_VAT_STATUS_NOTE: 'not_in_vat_system',
};

describe('launch env checks', () => {
  it('reports nothing when email provider, sender and company fields are set', () => {
    expect(launchEnvWarnings(COMPLETE)).toEqual([]);
  });

  it('PayPal: silent when unused or fully configured for live', () => {
    expect(
      launchEnvWarnings({
        ...COMPLETE,
        PAYPAL_CLIENT_ID: 'id',
        PAYPAL_CLIENT_SECRET: 'secret',
        PAYPAL_WEBHOOK_ID: 'WH-1',
        PAYPAL_MODE: 'live',
      }),
    ).toEqual([]);
  });

  it('PayPal: names the missing key when only part of it is set (the button stays hidden)', () => {
    const warnings = launchEnvWarnings({ ...COMPLETE, PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 'secret', PAYPAL_MODE: 'live' });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^PAYPAL_WEBHOOK_ID not set/);
  });

  it('PayPal: warns when configured but still in sandbox mode', () => {
    const warnings = launchEnvWarnings({
      ...COMPLETE,
      PAYPAL_CLIENT_ID: 'id',
      PAYPAL_CLIENT_SECRET: 'secret',
      PAYPAL_WEBHOOK_ID: 'WH-1',
    });
    expect(warnings).toEqual([expect.stringMatching(/PAYPAL_MODE is not "live"/)]);
  });

  it('accepts SMTP as the email provider unless disabled or a placeholder', () => {
    expect(transactionalEmailProviderConfigured({ SMTP_USER: 'mailer@omnigrouptech.com' })).toBe(true);
    expect(transactionalEmailProviderConfigured({ SMTP_USER: 'mailer', SMTP_ENABLED: 'false' })).toBe(false);
    expect(transactionalEmailProviderConfigured({ SMTP_USER: 'your_smtp_user' })).toBe(false);
    expect(transactionalEmailProviderConfigured({ RESEND_API_KEY: '  ' })).toBe(false);
  });

  it('warns when no email provider is configured', () => {
    const warnings = launchEnvWarnings({ ...COMPLETE, RESEND_API_KEY: '' });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/No transactional email provider/);
  });

  it('warns when the sender address falls back to the default', () => {
    const warnings = launchEnvWarnings({ ...COMPLETE, EMAIL_FROM: '' });
    expect(warnings).toEqual([expect.stringContaining(DEFAULT_EMAIL_FROM)]);
    expect(launchEnvWarnings({ ...COMPLETE, EMAIL_FROM: '', CONTACT_EMAIL_FROM: 'hi@omnigrouptech.com' })).toEqual([]);
  });

  it('lists every missing COMPANY_* field', () => {
    expect(missingCompanyLegalFields({ COMPANY_LEGAL_NAME: 'Omni', COMPANY_TAX_ID: ' ' })).toEqual([
      'COMPANY_TAX_ID',
      'COMPANY_ADDRESS',
      'COMPANY_REGISTRATION_NUMBER',
    ]);
    const warnings = launchEnvWarnings({ ...COMPLETE, COMPANY_TAX_ID: '', COMPANY_ADDRESS: '' });
    expect(warnings).toEqual([expect.stringMatching(/^COMPANY_TAX_ID, COMPANY_ADDRESS not set.*Payment receipt/)]);
  });

  it('warns until the accountant picks the seller VAT status line', () => {
    expect(launchEnvWarnings({ ...COMPLETE, INVOICE_VAT_STATUS_NOTE: ' ' })).toEqual([
      expect.stringMatching(/^INVOICE_VAT_STATUS_NOTE is not set/),
    ]);
  });

  it('INVOICE_VAT_STATUS alone is enough; custom note text without it or a typo is reported', () => {
    expect(launchEnvWarnings({ ...COMPLETE, INVOICE_VAT_STATUS_NOTE: '', INVOICE_VAT_STATUS: 'in_vat_system' })).toEqual([]);
    expect(
      launchEnvWarnings({ ...COMPLETE, INVOICE_VAT_STATUS_NOTE: 'Obveznik PDV-a.', INVOICE_VAT_STATUS: 'in_vat_system' }),
    ).toEqual([]);
    expect(launchEnvWarnings({ ...COMPLETE, INVOICE_VAT_STATUS_NOTE: 'Obveznik PDV-a.' })).toEqual([
      expect.stringMatching(/^INVOICE_VAT_STATUS is not set/),
    ]);
    expect(launchEnvWarnings({ ...COMPLETE, INVOICE_VAT_STATUS: 'yes' })).toEqual([
      expect.stringMatching(/^INVOICE_VAT_STATUS="yes" is not recognised/),
    ]);
  });
});
