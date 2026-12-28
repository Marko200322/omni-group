/**
 * Integration: assembled config respects NODE_ENV after resetModules.
 */
describe('config index (assembled)', () => {
  const snapshot = { ...process.env };

  afterEach(() => {
    jest.resetModules();
    process.env = { ...snapshot };
  });

  afterAll(() => {
    process.env = snapshot;
  });

  it('sets isDev when NODE_ENV is development', () => {
    process.env = { ...snapshot, NODE_ENV: 'development' };
    jest.resetModules();
    const { config } = require('../../config');
    expect(config.app.isDev).toBe(true);
    expect(config.app.isProd).toBe(false);
  });

  it('sets isProd when NODE_ENV is production', () => {
    process.env = {
      ...snapshot,
      NODE_ENV: 'production',
      PAYMENTS_MODE: 'sandbox',
      JWT_SECRET: 'unit-test-production-jwt-secret-min-32-chars',
      JWT_REFRESH_SECRET: 'unit-test-production-refresh-secret-min-32',
      DB_PASSWORD: 'unit-test-production-db-password-not-default',
      ADMIN_PASSWORD: 'UnitTestAdmin@NotDefault123',
      REDIS_PASSWORD: 'unit-test-production-redis-password',
    };
    jest.resetModules();
    const { config } = require('../../config');
    expect(config.app.isDev).toBe(false);
    expect(config.app.isProd).toBe(true);
  });

  it('always requires admin 2FA in production, even when ADMIN_REQUIRE_2FA=false', () => {
    process.env = {
      ...snapshot,
      NODE_ENV: 'production',
      ADMIN_REQUIRE_2FA: 'false',
      JWT_SECRET: 'unit-test-production-jwt-secret-min-32-chars',
      JWT_REFRESH_SECRET: 'unit-test-production-refresh-secret-min-32',
      DB_PASSWORD: 'unit-test-production-db-password-not-default',
      ADMIN_PASSWORD: 'UnitTestAdmin@NotDefault123',
      REDIS_PASSWORD: 'unit-test-production-redis-password',
    };
    jest.resetModules();
    const { config } = require('../../config');
    expect(config.security.adminRequireTwoFactor).toBe(true);
  });

  it('makes admin 2FA opt-in outside production', () => {
    process.env = { ...snapshot, NODE_ENV: 'development', ADMIN_REQUIRE_2FA: '' };
    jest.resetModules();
    expect(require('../../config').config.security.adminRequireTwoFactor).toBe(false);
    process.env = { ...snapshot, NODE_ENV: 'development', ADMIN_REQUIRE_2FA: 'true' };
    jest.resetModules();
    expect(require('../../config').config.security.adminRequireTwoFactor).toBe(true);
  });
});
