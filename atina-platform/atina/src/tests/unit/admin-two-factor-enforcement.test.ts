import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { authenticate, adminNeedsSecondFactor } from '../../api/middleware/auth.middleware';
import { config } from '../../config';
import { AuthService } from '../../modules/auth/service/auth.service';
import { AuthRepository, type UserRecord } from '../../modules/auth/repository/auth.repository';
import { generateTotpCode, generateTotpSecret } from '../../modules/auth/lib/totp';
import { encryptTotpSecret } from '../../modules/auth/lib/totp-secret';
import { AuthenticationError, ValidationError } from '../../utils/errors';

jest.mock('../../modules/auth/repository/auth.repository');
jest.mock('../../database/connection');
jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

const MockAuthRepository = AuthRepository as jest.MockedClass<typeof AuthRepository>;
const originalEnforce = config.security.adminRequireTwoFactor;

function user(over: Partial<UserRecord> = {}): UserRecord {
  return {
    id: 'admin-1',
    email: 'admin@example.test',
    password_hash: 'hash',
    name: 'Admin',
    role: 'admin',
    plan_id: null,
    is_active: true,
    is_email_verified: true,
    email_verification_token: null,
    password_reset_token: null,
    password_reset_expires: null,
    last_login_at: new Date(),
    created_at: new Date(),
    updated_at: new Date(),
    ...over,
  };
}

afterEach(() => {
  config.security.adminRequireTwoFactor = originalEnforce;
});

describe('authenticate: admin second-factor enforcement', () => {
  const sign = (payload: Record<string, unknown>) => jwt.sign(payload, config.jwt.secret, { expiresIn: '5m' });
  const run = (token: string, originalUrl: string) => {
    const req = { headers: { authorization: `Bearer ${token}` }, originalUrl } as unknown as Request;
    const next = jest.fn();
    let error: unknown;
    try {
      authenticate(req, {} as Response, next as NextFunction);
    } catch (e) {
      error = e;
    }
    return { req, next, error: error as { statusCode?: number; code?: string } | undefined };
  };

  beforeEach(() => {
    config.security.adminRequireTwoFactor = true;
  });

  it('blocks a password-only admin token everywhere except 2FA enrollment', () => {
    const token = sign({ userId: 'a1', email: 'a@x', role: 'admin' });
    const blocked = run(token, '/api/v1/admin/payments/pending');
    expect(blocked.error).toMatchObject({ statusCode: 403, code: 'MFA_REQUIRED' });
    expect(blocked.next).not.toHaveBeenCalled();

    for (const path of [
      '/api/v1/auth/me',
      '/api/v1/auth/2fa/status',
      '/api/v1/auth/2fa/setup',
      '/api/v1/auth/2fa/confirm?x=1',
    ]) {
      const allowed = run(token, path);
      expect(allowed.error).toBeUndefined();
      expect(allowed.next).toHaveBeenCalled();
    }
    // Disabling or changing credentials needs a second-factor session.
    expect(run(token, '/api/v1/auth/2fa/disable').error).toMatchObject({ code: 'MFA_REQUIRED' });
    expect(run(token, '/api/v1/auth/change-password').error).toMatchObject({ code: 'MFA_REQUIRED' });
  });

  it('covers every platform admin role', () => {
    for (const role of ['admin', 'superadmin', 'owner', 'operator']) {
      expect(run(sign({ userId: 'a1', email: 'a@x', role }), '/api/v1/tasks').error).toMatchObject({
        code: 'MFA_REQUIRED',
      });
    }
  });

  it('lets admins with a second-factor token and regular users through', () => {
    const admin = run(sign({ userId: 'a1', email: 'a@x', role: 'admin', mfa: true }), '/api/v1/admin/x');
    expect(admin.error).toBeUndefined();
    expect(admin.req.user).toMatchObject({ role: 'admin', mfa: true, authType: 'jwt' });

    const client = run(sign({ userId: 'u1', email: 'u@x', role: 'user' }), '/api/v1/tasks');
    expect(client.error).toBeUndefined();
  });

  it('does nothing when enforcement is off (non-production default)', () => {
    config.security.adminRequireTwoFactor = false;
    expect(run(sign({ userId: 'a1', email: 'a@x', role: 'admin' }), '/api/v1/admin/x').error).toBeUndefined();
    expect(adminNeedsSecondFactor({ role: 'admin' })).toBe(false);
  });
});

describe('AuthService: admin 2FA', () => {
  let service: AuthService;
  let repo: jest.Mocked<AuthRepository>;
  const signSpy = jest.spyOn(jwt, 'sign');

  beforeEach(() => {
    jest.clearAllMocks();
    config.security.adminRequireTwoFactor = true;
    service = new AuthService({
      postLoginBootstrap: { bootstrapTemplates: jest.fn().mockResolvedValue({}) },
      notifications: { sendEmail: jest.fn() },
    });
    repo = MockAuthRepository.mock.instances[MockAuthRepository.mock.instances.length - 1] as jest.Mocked<AuthRepository>;
    repo.saveRefreshToken.mockResolvedValue(undefined);
    repo.updateLastLogin.mockResolvedValue(undefined);
    repo.setTwoFactorRecord.mockResolvedValue(undefined);
    repo.revokeAllUserTokens.mockResolvedValue(undefined);
  });

  const accessPayloads = () =>
    signSpy.mock.calls.filter((c) => !(c[2] as { jwtid?: string })?.jwtid && (c[0] as { typ?: string }).typ !== '2fa');

  it('password-only admin login is flagged for enrollment and gets no mfa claim', async () => {
    const hash = await bcrypt.hash('Secret@123', 4);
    repo.findUserByEmail.mockResolvedValue(user({ password_hash: hash }));
    const r = await service.login('admin@example.test', 'Secret@123');
    expect('requiresTwoFactor' in r).toBe(false);
    expect((r as { user: { twoFactorEnrollmentRequired?: boolean } }).user.twoFactorEnrollmentRequired).toBe(true);
    expect(accessPayloads().at(-1)?.[0]).not.toHaveProperty('mfa');
    expect(repo.saveRefreshToken.mock.calls[0][0]).toMatchObject({ mfaVerified: false });
  });

  it('regular users are never flagged', async () => {
    const hash = await bcrypt.hash('Secret@123', 4);
    repo.findUserByEmail.mockResolvedValue(user({ role: 'user', password_hash: hash }));
    const r = await service.login('u@example.test', 'Secret@123');
    expect((r as { user: Record<string, unknown> }).user.twoFactorEnrollmentRequired).toBeUndefined();
  });

  it('a completed 2FA login issues an mfa token and an mfa refresh row', async () => {
    const secret = generateTotpSecret();
    repo.findUserById.mockResolvedValue(
      user({ metadata: { twoFactor: { enabled: true, secretEnc: encryptTotpSecret(secret) } } }),
    );
    const challenge = jwt.sign(
      { userId: 'admin-1', rememberMe: false, typ: '2fa' },
      (await import('../../modules/auth/lib/totp-secret')).twoFactorChallengeSecret(),
    );
    const r = await service.completeTwoFactorLogin(challenge, generateTotpCode(secret));
    expect(r.user.twoFactorEnrollmentRequired).toBeUndefined();
    expect(accessPayloads().at(-1)?.[0]).toMatchObject({ mfa: true, role: 'admin' });
    expect(repo.saveRefreshToken.mock.calls[0][0]).toMatchObject({ mfaVerified: true });
    expect(repo.setTwoFactorRecord.mock.calls[0][1]).toMatchObject({ lastTotpStep: expect.any(Number) });
  });

  it('rejects a TOTP code that was already used (replay within its 30s window)', async () => {
    const secret = generateTotpSecret();
    const step = Math.floor(Date.now() / 1000 / 30);
    repo.findUserById.mockResolvedValue(
      user({
        metadata: { twoFactor: { enabled: true, secretEnc: encryptTotpSecret(secret), lastTotpStep: step } },
      }),
    );
    const challenge = jwt.sign(
      { userId: 'admin-1', rememberMe: false, typ: '2fa' },
      (await import('../../modules/auth/lib/totp-secret')).twoFactorChallengeSecret(),
    );
    await expect(service.completeTwoFactorLogin(challenge, generateTotpCode(secret))).rejects.toThrow(
      AuthenticationError,
    );
    expect(repo.saveRefreshToken).not.toHaveBeenCalled();
  });

  it('confirming setup revokes password-only sessions and returns second-factor tokens', async () => {
    const secret = generateTotpSecret();
    repo.findUserById.mockResolvedValue(
      user({ metadata: { twoFactor: { enabled: false, pendingSecretEnc: encryptTotpSecret(secret) } } }),
    );
    const r = await service.confirmTwoFactorSetup('admin-1', generateTotpCode(secret), '1.2.3.4', 'UA');
    expect(r.enabled).toBe(true);
    expect(r.backupCodes).toHaveLength(8);
    expect(r.accessToken).toBeTruthy();
    expect(r.refreshToken).toBeTruthy();
    expect(r.user.twoFactorEnrollmentRequired).toBeUndefined();
    expect(repo.revokeAllUserTokens).toHaveBeenCalledWith('admin-1');
    expect(repo.revokeAllUserTokens.mock.invocationCallOrder[0]).toBeLessThan(
      repo.saveRefreshToken.mock.invocationCallOrder[0],
    );
    expect(repo.saveRefreshToken.mock.calls[0][0]).toMatchObject({ mfaVerified: true, ip: '1.2.3.4' });
    expect(accessPayloads().at(-1)?.[0]).toMatchObject({ mfa: true });
  });

  it('admins cannot disable 2FA while it is enforced', async () => {
    const hash = await bcrypt.hash('Secret@123', 4);
    const secret = generateTotpSecret();
    repo.findUserById.mockResolvedValue(
      user({ password_hash: hash, metadata: { twoFactor: { enabled: true, secretEnc: encryptTotpSecret(secret) } } }),
    );
    await expect(service.disableTwoFactor('admin-1', 'Secret@123', generateTotpCode(secret))).rejects.toThrow(
      ValidationError,
    );
    expect(repo.setTwoFactorRecord).not.toHaveBeenCalled();
  });

  it('refresh keeps the second-factor claim of the login', async () => {
    repo.claimRefreshTokenForRotation.mockResolvedValue({
      kind: 'claimed',
      record: {
        id: 'rt',
        user_id: 'admin-1',
        token_hash: 'h',
        expires_at: new Date(),
        is_revoked: true,
        family_id: 'f',
        mfa_verified: true,
      },
    });
    repo.findUserById.mockResolvedValue(user());
    await service.refreshTokens('rt');
    expect(accessPayloads().at(-1)?.[0]).toMatchObject({ mfa: true });
    expect(repo.saveRefreshToken.mock.calls[0][0]).toMatchObject({ mfaVerified: true, familyId: 'f' });
  });
});
