describe('config production guards', () => {
  const envBackup = { ...process.env };

  afterEach(() => {
    process.env = { ...envBackup };
    jest.resetModules();
  });

  function loadConfigWith(env: Record<string, string | undefined>) {
    jest.resetModules();
    process.env = { ...envBackup, ...env, NODE_ENV: 'production' };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('../../config/index');
  }

  it('rejects placeholder JWT_SECRET', () => {
    expect(() =>
      loadConfigWith({
        JWT_SECRET: 'change-me-in-production',
        JWT_REFRESH_SECRET: 'x'.repeat(32),
        DB_PASSWORD: 'secure-db',
        ADMIN_PASSWORD: 'secure-admin',
        REDIS_PASSWORD: 'secure-redis',
      })
    ).toThrow('JWT_SECRET');
  });

  it('rejects short JWT_REFRESH_SECRET', () => {
    expect(() =>
      loadConfigWith({
        JWT_SECRET: 'x'.repeat(32),
        JWT_REFRESH_SECRET: 'short',
        DB_PASSWORD: 'secure-db',
        ADMIN_PASSWORD: 'secure-admin',
        REDIS_PASSWORD: 'secure-redis',
      })
    ).toThrow('JWT_REFRESH_SECRET');
  });

  it('rejects default DB_PASSWORD', () => {
    expect(() =>
      loadConfigWith({
        JWT_SECRET: 'x'.repeat(32),
        JWT_REFRESH_SECRET: 'y'.repeat(32),
        DB_PASSWORD: 'atina_password',
        ADMIN_PASSWORD: 'secure-admin',
        REDIS_PASSWORD: 'secure-redis',
      })
    ).toThrow('DB_PASSWORD');
  });

  it('rejects default ADMIN_PASSWORD', () => {
    expect(() =>
      loadConfigWith({
        JWT_SECRET: 'x'.repeat(32),
        JWT_REFRESH_SECRET: 'y'.repeat(32),
        DB_PASSWORD: 'secure-db',
        ADMIN_PASSWORD: 'Admin@123456',
        REDIS_PASSWORD: 'secure-redis',
      })
    ).toThrow('ADMIN_PASSWORD');
  });

  const SECURE = {
    JWT_SECRET: 'x'.repeat(32),
    JWT_REFRESH_SECRET: 'y'.repeat(32),
    DB_PASSWORD: 'secure-db',
    ADMIN_PASSWORD: 'secure-admin',
    REDIS_PASSWORD: 'secure-redis',
    PAYMENTS_MODE: 'manual',
    ALLOW_MANUAL_PAYMENTS_IN_PRODUCTION: 'true',
    FACTORY_PHASE: 'M6',
  };

  it('warns at boot when the email provider and COMPANY_* fields are missing', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { config } = loadConfigWith({
      ...SECURE,
      RESEND_API_KEY: '',
      SMTP_USER: '',
      EMAIL_FROM: '',
      CONTACT_EMAIL_FROM: '',
      EMAIL_FROM_NAME: '',
      BRAND_NAME: '',
      COMPANY_LEGAL_NAME: '',
      COMPANY_TAX_ID: '',
      COMPANY_ADDRESS: '',
      COMPANY_REGISTRATION_NUMBER: '',
    });
    const messages = warn.mock.calls.map((c) => String(c[0]));
    warn.mockRestore();
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^\[config\] No transactional email provider/),
        expect.stringMatching(/^\[config\] EMAIL_FROM is not set/),
        expect.stringMatching(/^\[config\] COMPANY_LEGAL_NAME, COMPANY_TAX_ID, COMPANY_ADDRESS, COMPANY_REGISTRATION_NUMBER not set/),
      ]),
    );
    expect(config.smtp.from).toBe('noreply@omnigrouptech.com');
    expect(config.smtp.fromName).toBe('Omni Group Tech');
    expect(config.app.brandName).toBe('Omni Group Tech');
  });

  it('does not warn about email or company fields when they are configured', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    loadConfigWith({
      ...SECURE,
      RESEND_API_KEY: 're_key',
      EMAIL_FROM: 'billing@omnigrouptech.com',
      COMPANY_LEGAL_NAME: 'Omni Group Tech DOO',
      COMPANY_TAX_ID: '123456789',
      COMPANY_ADDRESS: 'Beograd',
      COMPANY_REGISTRATION_NUMBER: '12345678',
    });
    const messages = warn.mock.calls.map((c) => String(c[0]));
    warn.mockRestore();
    expect(messages.filter((m) => /email provider|EMAIL_FROM|COMPANY_/.test(m))).toEqual([]);
  });

  it('rejects missing REDIS_PASSWORD', () => {
    expect(() =>
      loadConfigWith({
        JWT_SECRET: 'x'.repeat(32),
        JWT_REFRESH_SECRET: 'y'.repeat(32),
        DB_PASSWORD: 'secure-db',
        ADMIN_PASSWORD: 'secure-admin',
        REDIS_PASSWORD: '',
      }),
    ).toThrow('REDIS_PASSWORD');
  });
});
