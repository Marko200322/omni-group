import { validateProductionEnv } from './validate-production-env';

describe('validateProductionEnv', () => {
  const envBackup = { ...process.env };

  afterEach(() => {
    process.env = { ...envBackup };
  });

  it('is a no-op outside production', () => {
    process.env.NODE_ENV = 'test';
    expect(() => validateProductionEnv()).not.toThrow();
  });

  it('rejects TYPEORM_SYNC in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'x'.repeat(32);
    process.env.CORS_ORIGINS = 'https://example.com';
    process.env.TYPEORM_SYNC = 'true';
    process.env.POSTGRES_USER = 'prod_user';
    process.env.POSTGRES_PASSWORD = 'prod_pass';
    expect(() => validateProductionEnv()).toThrow('TYPEORM_SYNC');
  });
});