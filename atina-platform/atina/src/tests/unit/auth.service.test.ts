import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AuthService } from '../../modules/auth/service/auth.service';
import { AuthRepository } from '../../modules/auth/repository/auth.repository';
import { ConflictError, AuthenticationError, NotFoundError, ValidationError } from '../../utils/errors';
import * as db from '../../database/connection';

jest.mock('../../modules/auth/repository/auth.repository');
jest.mock('../../database/connection');
jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('bcryptjs', () => ({
  __esModule: true,
  default: {
    hash: jest.fn().mockResolvedValue('$2b$12$hashed'),
    compare: jest.fn(),
  },
}));

jest.mock('jsonwebtoken', () => ({
  sign: jest.fn().mockReturnValue('jwt-token'),
  verify: jest.fn(),
}));

import logger from '../../utils/logger';

const MockAuthRepository = AuthRepository as jest.MockedClass<typeof AuthRepository>;
const mockQuery = db.query as jest.MockedFunction<typeof db.query>;

const B2B = { company: 'Acme GmbH', country: 'de', vatId: 'DE123456789', acceptB2bTerms: true };

describe('AuthService', () => {
  let service: AuthService;
  let mockRepo: jest.Mocked<AuthRepository>;
  let postLoginBootstrapMock: { bootstrapTemplates: jest.Mock };
  let notificationsMock: { sendEmail: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    (bcrypt.compare as jest.Mock).mockReset();
    (jwt.sign as jest.Mock).mockReturnValue('jwt-token');
    (jwt.verify as jest.Mock).mockReset();
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as any);
    postLoginBootstrapMock = {
      bootstrapTemplates: jest.fn().mockResolvedValue({ totals: { created: 0 } }),
    };
    notificationsMock = { sendEmail: jest.fn().mockResolvedValue(undefined) };
    service = new AuthService({
      postLoginBootstrap: postLoginBootstrapMock,
      notifications: notificationsMock,
    });
    mockRepo = MockAuthRepository.mock.instances[0] as jest.Mocked<AuthRepository>;
  });

  describe('register', () => {
    it('should throw ConflictError if email already exists', async () => {
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'existing-id',
        email: 'test@example.com',
        password_hash: 'hash',
        name: 'Existing',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });

      await expect(
        service.register({ name: 'Test', email: 'test@example.com', password: 'Test@123', ...B2B })
      ).rejects.toThrow(ConflictError);
    });

    it('should throw ConflictError when email matches existing ignoring case', async () => {
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'existing-id',
        email: 'test@example.com',
        password_hash: 'hash',
        name: 'Existing',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });

      await expect(
        service.register({ name: 'Test', email: 'TEST@EXAMPLE.COM', password: 'Test@123', ...B2B })
      ).rejects.toThrow(ConflictError);
      expect(mockRepo.findUserByEmail).toHaveBeenCalledWith('test@example.com');
    });

    it('should create user and return tokens when email is new', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);
      mockRepo.getStarterPlanId.mockResolvedValue('plan-uuid');
      mockRepo.createUser.mockResolvedValue({
        id: 'new-user-id',
        email: 'new@example.com',
        password_hash: 'hashed',
        name: 'New User',
        role: 'user',
        plan_id: 'plan-uuid',
        is_active: true,
        is_email_verified: false,
        email_verification_token: 'token123',
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);

      const result = await service.register({
        name: 'New User',
        email: 'new@example.com',
        password: 'Test@1234',
        ...B2B,
      });

      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
      expect(result.user.email).toBe('new@example.com');
      expect(mockRepo.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          company: 'Acme GmbH',
          buyer: { country: 'DE', vatId: 'DE123456789', termsVersion: expect.any(String) },
        }),
      );
      expect(notificationsMock.sendEmail).toHaveBeenCalledWith(
        'new@example.com',
        'Verify your Omni Group email',
        expect.stringContaining('/api/v1/auth/verify-email/token123'),
        expect.stringContaining('/api/v1/auth/verify-email/token123'),
      );
    });

    it('still registers when audit INSERT fails with non-Error rejection', async () => {
      mockQuery.mockRejectedValueOnce('audit string');
      mockRepo.findUserByEmail.mockResolvedValue(null);
      mockRepo.getStarterPlanId.mockResolvedValue('plan-uuid');
      mockRepo.createUser.mockResolvedValue({
        id: 'new-user-id',
        email: 'auditstr@example.com',
        password_hash: 'hashed',
        name: 'New User',
        role: 'user',
        plan_id: 'plan-uuid',
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);
      await expect(
        service.register({ name: 'New User', email: 'auditstr@example.com', password: 'Test@1234', ...B2B })
      ).resolves.toMatchObject({ user: { email: 'auditstr@example.com' } });
    });

    it('still registers when audit INSERT fails after successful bootstrap', async () => {
      mockQuery.mockRejectedValueOnce(new Error('audit db'));
      mockRepo.findUserByEmail.mockResolvedValue(null);
      mockRepo.getStarterPlanId.mockResolvedValue('plan-uuid');
      mockRepo.createUser.mockResolvedValue({
        id: 'new-user-id',
        email: 'new2@example.com',
        password_hash: 'hashed',
        name: 'New User',
        role: 'user',
        plan_id: 'plan-uuid',
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);
      await expect(
        service.register({ name: 'New User', email: 'new2@example.com', password: 'Test@1234', ...B2B })
      ).resolves.toMatchObject({ user: { email: 'new2@example.com' } });
    });

    it('still registers when bootstrapTemplates rejects (Error)', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);
      mockRepo.getStarterPlanId.mockResolvedValue('plan-uuid');
      mockRepo.createUser.mockResolvedValue({
        id: 'new-user-id',
        email: 'bootfail@example.com',
        password_hash: 'hashed',
        name: 'New User',
        role: 'user',
        plan_id: 'plan-uuid',
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);
      postLoginBootstrapMock.bootstrapTemplates.mockRejectedValueOnce(new Error('bootstrap down'));

      await expect(
        service.register({ name: 'New User', email: 'bootfail@example.com', password: 'Test@1234', ...B2B })
      ).resolves.toMatchObject({ user: { email: 'bootfail@example.com' } });
      expect(logger.warn).toHaveBeenCalledWith(
        'Workflow template bootstrap failed after register',
        expect.objectContaining({ userId: 'new-user-id' })
      );
    });

    it('still registers when bootstrapTemplates rejects with non-Error', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);
      mockRepo.getStarterPlanId.mockResolvedValue('plan-uuid');
      mockRepo.createUser.mockResolvedValue({
        id: 'new-user-id',
        email: 'bootfail2@example.com',
        password_hash: 'hashed',
        name: 'New User',
        role: 'user',
        plan_id: 'plan-uuid',
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);
      postLoginBootstrapMock.bootstrapTemplates.mockRejectedValueOnce('string rejection');

      await expect(
        service.register({ name: 'New User', email: 'bootfail2@example.com', password: 'Test@1234', ...B2B })
      ).resolves.toMatchObject({ user: { email: 'bootfail2@example.com' } });
    });

    it.each([
      [{ ...B2B, company: ' ' }, 'B2B_COMPANY_REQUIRED'],
      [{ ...B2B, country: 'XX' }, 'B2B_COUNTRY_INVALID'],
      [{ ...B2B, vatId: undefined }, 'B2B_VAT_ID_REQUIRED'],
      [{ ...B2B, vatId: 'DE1' }, 'B2B_VAT_ID_INVALID'],
      [{ ...B2B, acceptB2bTerms: false }, 'B2B_TERMS_REQUIRED'],
    ])('rejects a non-business sign-up before touching the database (%#)', async (b2b, code) => {
      await expect(
        service.register({ name: 'Test', email: 'b2b@example.com', password: 'Test@1234', ...b2b }),
      ).rejects.toMatchObject({ statusCode: 400, code });
      expect(mockRepo.findUserByEmail).not.toHaveBeenCalled();
      expect(mockRepo.createUser).not.toHaveBeenCalled();
    });

    it.each([
      [{ ...B2B, country: 'UA', vatId: undefined }, 'B2B_REGION_REQUIRED'],
      [{ ...B2B, country: 'UA', vatId: undefined, region: 'DE-BY' }, 'B2B_REGION_INVALID'],
    ])('requires a valid region for Ukrainian buyers (%#)', async (b2b, code) => {
      await expect(
        service.register({ name: 'Test', email: 'ua@example.com', password: 'Test@1234', ...b2b }),
      ).rejects.toMatchObject({ statusCode: 400, code });
      expect(mockRepo.createUser).not.toHaveBeenCalled();
    });

    it.each([
      [{ ...B2B, country: 'ir', vatId: undefined }, { scope: 'country', country: 'IR', region: null }],
      [{ ...B2B, country: 'CU', vatId: undefined }, { scope: 'country', country: 'CU', region: null }],
      [
        { ...B2B, country: 'UA', vatId: undefined, region: 'ua-43' },
        { scope: 'region', country: 'UA', region: 'UA-43' },
      ],
      [
        { ...B2B, country: 'UA', vatId: undefined, region: 'UA-14' },
        { scope: 'region', country: 'UA', region: 'UA-14' },
      ],
    ])('refuses a sanctioned sign-up with 403 and an audit event (%#)', async (b2b, block) => {
      await expect(
        service.register({ name: 'Test', email: 'Blocked@Example.com', password: 'Test@1234', ...b2b }),
      ).rejects.toMatchObject({ statusCode: 403, code: 'BUYER_COUNTRY_BLOCKED' });
      expect(mockRepo.findUserByEmail).not.toHaveBeenCalled();
      expect(mockRepo.createUser).not.toHaveBeenCalled();
      const audit = mockQuery.mock.calls.find(([sql]) => String(sql).includes("'buyer_country_blocked'"));
      expect(audit).toBeDefined();
      const [, params] = audit as unknown as [string, unknown[]];
      expect(params.slice(0, 3)).toEqual([null, 'registration', 'blocked@example.com']);
      expect(JSON.parse(params[3] as string)).toEqual({ source: 'registration', email: 'blocked@example.com', ...block });
    });

    it('registers a Ukrainian business outside the sanctioned regions and stores the region', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);
      mockRepo.getStarterPlanId.mockResolvedValue('plan-uuid');
      mockRepo.createUser.mockResolvedValue({
        id: 'ua-user',
        email: 'lviv@example.com',
        password_hash: 'hashed',
        name: 'Lviv Co',
        role: 'user',
        plan_id: 'plan-uuid',
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);
      await service.register({
        name: 'Lviv Co',
        email: 'lviv@example.com',
        password: 'Test@1234',
        company: 'Lviv IT LLC',
        country: 'UA',
        region: 'ua-46',
        acceptB2bTerms: true,
      });
      expect(mockRepo.createUser).toHaveBeenCalledWith(
        expect.objectContaining({ buyer: expect.objectContaining({ country: 'UA', region: 'UA-46' }) }),
      );
      expect(mockQuery.mock.calls.some(([sql]) => String(sql).includes("'buyer_country_blocked'"))).toBe(false);
    });

    it('records the B2B terms acceptance with the visitor IP and user agent', async () => {
      const recordTermsAcceptance = jest.fn().mockResolvedValue('acc-1');
      service = new AuthService({ postLoginBootstrap: postLoginBootstrapMock, notifications: notificationsMock, recordTermsAcceptance });
      mockRepo = MockAuthRepository.mock.instances[MockAuthRepository.mock.instances.length - 1] as jest.Mocked<AuthRepository>;
      mockRepo.findUserByEmail.mockResolvedValue(null);
      mockRepo.getStarterPlanId.mockResolvedValue('plan-uuid');
      mockRepo.createUser.mockResolvedValue({
        id: 'de-user',
        email: 'buyer@acme.de',
        password_hash: 'hashed',
        name: 'Buyer',
        role: 'user',
        plan_id: 'plan-uuid',
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);
      const client = { ip: '203.0.113.5', userAgent: 'Mozilla/5.0 (X11)' };
      await service.register({ name: 'Buyer', email: 'buyer@acme.de', password: 'Test@1234', ...B2B }, { client });
      expect(recordTermsAcceptance).toHaveBeenCalledWith({
        userId: 'de-user',
        source: 'registration',
        client,
        company: 'Acme GmbH',
        country: 'DE',
      });
    });

    it('lets operator invites skip the buyer profile (requireB2bBuyer: false)', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);
      mockRepo.getStarterPlanId.mockResolvedValue('plan-uuid');
      mockRepo.createUser.mockResolvedValue({
        id: 'invited-id',
        email: 'invited@example.com',
        password_hash: 'hashed',
        name: 'Invited',
        role: 'user',
        plan_id: 'plan-uuid',
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);
      await expect(
        service.register(
          { name: 'Invited', email: 'invited@example.com', password: 'Test@1234' },
          { requireB2bBuyer: false },
        ),
      ).resolves.toMatchObject({ user: { email: 'invited@example.com' } });
      expect(mockRepo.createUser).toHaveBeenCalledWith(expect.not.objectContaining({ buyer: expect.anything() }));
    });
  });

  describe('login', () => {
    it('should throw AuthenticationError for non-existent user', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);

      await expect(
        service.login('nobody@example.com', 'password')
      ).rejects.toThrow(AuthenticationError);
    });

    it('uses the same client-facing message for unknown user and wrong password', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);
      await expect(service.login('missing@example.com', 'x')).rejects.toThrow(
        expect.objectContaining({ message: 'Invalid email or password' })
      );

      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid',
        email: 'user@example.com',
        password_hash: '$2b$12$invalidhash',
        name: 'User',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);
      await expect(service.login('user@example.com', 'wrong')).rejects.toThrow(
        expect.objectContaining({ message: 'Invalid email or password' })
      );
    });

    it('should throw AuthenticationError for wrong password', async () => {
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid',
        email: 'user@example.com',
        password_hash: '$2b$12$invalidhash',
        name: 'User',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });

      await expect(
        service.login('user@example.com', 'wrongpassword')
      ).rejects.toThrow(AuthenticationError);
    });

    it('should throw AuthenticationError for inactive user', async () => {
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid',
        email: 'inactive@example.com',
        password_hash: 'hash',
        name: 'Inactive',
        role: 'user',
        plan_id: null,
        is_active: false,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });

      await expect(
        service.login('inactive@example.com', 'any')
      ).rejects.toThrow(AuthenticationError);
    });

    it('returns tokens on valid credentials (returning user)', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid',
        email: 'ok@example.com',
        password_hash: '$2b$12$ok',
        name: 'Ok',
        role: 'user',
        plan_id: null,
        plan_slug: 'starter',
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.updateLastLogin.mockResolvedValue(undefined);
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);

      const r = await service.login('ok@example.com', 'Valid@123', '127.0.0.1', 'ua', false);
      expect(r).toMatchObject({ user: { email: 'ok@example.com' } });
      expect(mockRepo.updateLastLogin).toHaveBeenCalled();
    });

    it('runs first-login bootstrap when last_login_at is null', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid',
        email: 'first@example.com',
        password_hash: '$2b$12$ok',
        name: 'First',
        role: 'user',
        plan_id: null,
        plan_slug: undefined,
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.updateLastLogin.mockResolvedValue(undefined);
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);

      await service.login('first@example.com', 'Valid@123');
      expect(mockRepo.updateLastLogin).toHaveBeenCalled();
    });

    it('completes login when first-login bootstrap fails', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid',
        email: 'firstfail@example.com',
        password_hash: '$2b$12$ok',
        name: 'First',
        role: 'user',
        plan_id: null,
        plan_slug: undefined,
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.updateLastLogin.mockResolvedValue(undefined);
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);
      postLoginBootstrapMock.bootstrapTemplates.mockRejectedValueOnce(new Error('first boot fail'));

      const r = await service.login('firstfail@example.com', 'Valid@123');
      expect(r).toMatchObject({ user: { email: 'firstfail@example.com' } });
      expect(logger.warn).toHaveBeenCalledWith(
        'Workflow template bootstrap failed after first login',
        expect.objectContaining({ userId: 'uid' })
      );
    });

    it('completes login when first-login bootstrap rejects non-Error', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid2',
        email: 'firstfail2@example.com',
        password_hash: '$2b$12$ok',
        name: 'First',
        role: 'user',
        plan_id: null,
        plan_slug: undefined,
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.updateLastLogin.mockResolvedValue(undefined);
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);
      postLoginBootstrapMock.bootstrapTemplates.mockRejectedValueOnce(42);

      await expect(service.login('firstfail2@example.com', 'Valid@123')).resolves.toMatchObject({
        user: { email: 'firstfail2@example.com' },
      });
    });

    it('uses 90d refresh when rememberMe is true', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid',
        email: 'r@example.com',
        password_hash: '$2b$12$ok',
        name: 'R',
        role: 'user',
        plan_id: null,
        plan_slug: undefined,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.updateLastLogin.mockResolvedValue(undefined);
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);

      await service.login('r@example.com', 'p', '', '', true);
      expect(mockRepo.saveRefreshToken).toHaveBeenCalled();
    });

    it('signs every refresh token with a unique jwtid so same-second logins do not collide', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid',
        email: 'r@example.com',
        password_hash: '$2b$12$ok',
        name: 'R',
        role: 'user',
        plan_id: null,
        plan_slug: undefined,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.updateLastLogin.mockResolvedValue(undefined);
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);

      await service.login('r@example.com', 'p', '', '');
      await service.login('r@example.com', 'p', '', '');

      const refreshJtis = (jwt.sign as jest.Mock).mock.calls
        .filter(([payload]) => Object.keys(payload as object).length === 1)
        .map(([, , opts]) => (opts as { jwtid?: string }).jwtid);
      expect(refreshJtis).toHaveLength(2);
      expect(refreshJtis[0]).toEqual(expect.any(String));
      expect(refreshJtis[0]).not.toBe(refreshJtis[1]);
    });

    it('returns a challenge instead of tokens when 2FA is enabled', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'uid',
        email: '2fa@example.com',
        password_hash: '$2b$12$ok',
        name: 'Two',
        role: 'user',
        plan_id: null,
        plan_slug: 'starter',
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        metadata: { twoFactor: { enabled: true, secretEnc: 'enc' } },
      });

      const r = await service.login('2fa@example.com', 'Valid@123');
      expect(r).toEqual({ requiresTwoFactor: true, challengeToken: 'jwt-token' });
      expect(mockRepo.updateLastLogin).not.toHaveBeenCalled();
      expect(mockRepo.saveRefreshToken).not.toHaveBeenCalled();
    });
  });

  describe('completeTwoFactorLogin', () => {
    it('rejects an invalid challenge token', async () => {
      (jwt.verify as jest.Mock).mockImplementation(() => {
        throw new Error('bad');
      });
      await expect(service.completeTwoFactorLogin('bad', '123456')).rejects.toThrow(AuthenticationError);
    });

    it('issues tokens after a valid TOTP code', async () => {
      const { generateTotpSecret, generateTotpCode } = await import('../../modules/auth/lib/totp');
      const { encryptTotpSecret } = await import('../../modules/auth/lib/totp-secret');
      const secret = generateTotpSecret();
      (jwt.verify as jest.Mock).mockReturnValue({ userId: 'uid', rememberMe: false, typ: '2fa' });
      mockRepo.findUserById.mockResolvedValue({
        id: 'uid',
        email: '2fa@example.com',
        password_hash: '$2b$12$ok',
        name: 'Two',
        role: 'user',
        plan_id: null,
        plan_slug: 'starter',
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        metadata: { twoFactor: { enabled: true, secretEnc: encryptTotpSecret(secret) } },
      });
      mockRepo.updateLastLogin.mockResolvedValue(undefined);
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);

      const r = await service.completeTwoFactorLogin('challenge', generateTotpCode(secret));
      expect(r.user.email).toBe('2fa@example.com');
      expect(r.accessToken).toBe('jwt-token');
      expect(mockRepo.updateLastLogin).toHaveBeenCalled();
    });
  });

  describe('two-factor setup', () => {
    it('starts setup and stores a pending encrypted secret', async () => {
      mockRepo.findUserById.mockResolvedValue({
        id: 'uid',
        email: 'ok@example.com',
        password_hash: '$2b$12$ok',
        name: 'Ok',
        role: 'user',
        plan_id: null,
        plan_slug: 'starter',
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.setTwoFactorRecord.mockResolvedValue(undefined);
      const r = await service.startTwoFactorSetup('uid');
      expect(r.secret).toMatch(/^[A-Z2-7]+$/);
      expect(r.otpauthUrl).toContain('otpauth://totp/');
      expect(mockRepo.setTwoFactorRecord).toHaveBeenCalledWith(
        'uid',
        expect.objectContaining({ enabled: false, pendingSecretEnc: expect.any(String) }),
      );
    });

    it('refuses setup when 2FA is already enabled', async () => {
      mockRepo.findUserById.mockResolvedValue({
        id: 'uid',
        email: 'ok@example.com',
        password_hash: '$2b$12$ok',
        name: 'Ok',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        metadata: { twoFactor: { enabled: true, secretEnc: 'enc' } },
      });
      await expect(service.startTwoFactorSetup('uid')).rejects.toThrow(ValidationError);
    });
  });

  describe('refreshTokens', () => {
    const activeUser = () => ({
      id: 'u1',
      email: 'a@b.com',
      password_hash: 'p',
      name: 'A',
      role: 'user',
      plan_id: null,
      plan_slug: 'starter',
      is_active: true,
      is_email_verified: true,
      email_verification_token: null,
      password_reset_token: null,
      password_reset_expires: null,
      last_login_at: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
    });

    it('should throw AuthenticationError for invalid refresh token', async () => {
      mockRepo.claimRefreshTokenForRotation.mockResolvedValue({ kind: 'invalid' });

      await expect(
        service.refreshTokens('invalid-token')
      ).rejects.toThrow(AuthenticationError);
    });

    it('rejects an empty refresh token without touching the database', async () => {
      await expect(service.refreshTokens('  ')).rejects.toThrow(AuthenticationError);
      expect(mockRepo.claimRefreshTokenForRotation).not.toHaveBeenCalled();
    });

    it('rotates within the same family and keeps remember-me', async () => {
      mockRepo.claimRefreshTokenForRotation.mockResolvedValue({
        kind: 'claimed',
        record: {
          id: 'rt1',
          user_id: 'u1',
          token_hash: 'h',
          expires_at: new Date(),
          is_revoked: true,
          family_id: 'fam-1',
          remember_me: true,
        },
      });
      mockRepo.findUserById.mockResolvedValue(activeUser());
      mockRepo.saveRefreshToken.mockResolvedValue(undefined);

      const t = await service.refreshTokens('some-refresh', '10.0.0.9', 'UA/1');
      expect(t.accessToken).toBeDefined();
      expect(mockRepo.claimRefreshTokenForRotation).toHaveBeenCalledWith(expect.any(String), 30);
      const saved = mockRepo.saveRefreshToken.mock.calls[0][0];
      expect(saved).toMatchObject({ userId: 'u1', familyId: 'fam-1', rememberMe: true, ip: '10.0.0.9', userAgent: 'UA/1' });
      const days = (saved.expiresAt.getTime() - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(89);
      const refreshSign = (jwt.sign as jest.Mock).mock.calls.find((c) => c[2]?.jwtid);
      expect(refreshSign?.[2].expiresIn).toBe('90d');
    });

    it('treats a token rotated moments ago as a race: 401 without revoking the session', async () => {
      mockRepo.claimRefreshTokenForRotation.mockResolvedValue({
        kind: 'superseded',
        record: { id: 'rt1', user_id: 'u1', token_hash: 'h', expires_at: new Date(), is_revoked: true, family_id: 'fam-1' },
      });

      await expect(service.refreshTokens('old')).rejects.toMatchObject({
        statusCode: 401,
        code: 'REFRESH_TOKEN_SUPERSEDED',
      });
      expect(mockRepo.revokeRefreshFamily).not.toHaveBeenCalled();
      expect(mockRepo.saveRefreshToken).not.toHaveBeenCalled();
    });

    it('revokes the whole family and audits when a rotated token is reused later', async () => {
      mockRepo.claimRefreshTokenForRotation.mockResolvedValue({
        kind: 'reused',
        record: { id: 'rt1', user_id: 'u1', token_hash: 'h', expires_at: new Date(), is_revoked: true, family_id: 'fam-1' },
      });
      mockRepo.revokeRefreshFamily.mockResolvedValue(1);
      mockRepo.insertSecurityAudit.mockResolvedValue(undefined);

      await expect(service.refreshTokens('stolen', '1.2.3.4')).rejects.toThrow(
        expect.objectContaining({ message: 'Invalid or expired refresh token' })
      );
      expect(mockRepo.revokeRefreshFamily).toHaveBeenCalledWith('fam-1', 'reuse_detected');
      expect(mockRepo.insertSecurityAudit).toHaveBeenCalledWith(
        'u1',
        'auth_refresh_token_reuse',
        'warning',
        expect.objectContaining({ familyId: 'fam-1', ip: '1.2.3.4' }),
      );
      expect(mockRepo.saveRefreshToken).not.toHaveBeenCalled();
    });

    it('throws when user inactive after refresh claim', async () => {
      mockRepo.claimRefreshTokenForRotation.mockResolvedValue({
        kind: 'claimed',
        record: { id: 'rt1', user_id: 'u1' } as any,
      });
      mockRepo.findUserById.mockResolvedValue({ ...activeUser(), is_active: false } as any);

      await expect(service.refreshTokens('rt')).rejects.toThrow(
        expect.objectContaining({ message: 'Invalid or expired refresh token' })
      );
      expect(mockRepo.saveRefreshToken).not.toHaveBeenCalled();
    });

    it('throws generic error when refresh row exists but user was removed', async () => {
      mockRepo.claimRefreshTokenForRotation.mockResolvedValue({
        kind: 'claimed',
        record: { id: 'rt1', user_id: 'deleted' } as any,
      });
      mockRepo.findUserById.mockResolvedValue(null);
      await expect(service.refreshTokens('rt')).rejects.toThrow(
        expect.objectContaining({ message: 'Invalid or expired refresh token' })
      );
    });
  });

  describe('isRefreshSessionActive', () => {
    it('asks the repository with the grace window', async () => {
      mockRepo.isRefreshTokenUsable.mockResolvedValue(true);
      await expect(service.isRefreshSessionActive('rt')).resolves.toBe(true);
      expect(mockRepo.isRefreshTokenUsable).toHaveBeenCalledWith(expect.any(String), 30);
    });

    it('is false for an empty token', async () => {
      await expect(service.isRefreshSessionActive('')).resolves.toBe(false);
      expect(mockRepo.isRefreshTokenUsable).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('revokes every token of the login session', async () => {
      mockRepo.revokeRefreshFamilyByToken.mockResolvedValue(undefined);
      await service.logout('refresh');
      expect(mockRepo.revokeRefreshFamilyByToken).toHaveBeenCalledWith(expect.any(String), 'logout');
    });
  });

  describe('forgotPassword', () => {
    const resetUser = () => ({
      id: 'u1',
      email: 'a@b.com',
      password_hash: 'p',
      name: 'A',
      role: 'user',
      plan_id: null,
      is_active: true,
      is_email_verified: true,
      email_verification_token: null,
      password_reset_token: null,
      password_reset_expires: null,
      last_login_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const RESET_ENV_KEYS = ['NODE_ENV', 'AUTH_EXPOSE_RESET_TOKEN', 'AUTH_EXPOSE_RESET_TOKEN_ON_EMAIL_FAIL'] as const;

    async function withResetEnv<T>(
      env: { isDev: boolean } & Partial<Record<(typeof RESET_ENV_KEYS)[number], string>>,
      fn: () => Promise<T>,
    ): Promise<T> {
      const { config } = await import('../../config');
      const prevDev = config.app.isDev;
      const prev = Object.fromEntries(RESET_ENV_KEYS.map((k) => [k, process.env[k]]));
      config.app.isDev = env.isDev;
      for (const k of RESET_ENV_KEYS) {
        if (env[k] === undefined) delete process.env[k];
        else process.env[k] = env[k];
      }
      try {
        return await fn();
      } finally {
        config.app.isDev = prevDev;
        for (const k of RESET_ENV_KEYS) {
          if (prev[k] === undefined) delete process.env[k];
          else process.env[k] = prev[k];
        }
      }
    }

    it('returns generic message when user missing', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);
      const result = await service.forgotPassword('none@x.com');
      expect(result.message).toContain('If this email exists');
      expect(result.resetToken).toBeUndefined();
    });

    it('looks up user with normalized email', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(null);
      await service.forgotPassword('  A@B.COM ');
      expect(mockRepo.findUserByEmail).toHaveBeenCalledWith('a@b.com');
    });

    it('sets reset token when user exists', async () => {
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'u1',
        email: 'a@b.com',
        password_hash: 'p',
        name: 'A',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.setPasswordResetToken.mockResolvedValue(undefined);
      notificationsMock.sendEmail.mockRejectedValueOnce(new Error('smtp_down'));
      const result = await withResetEnv(
        { isDev: false, NODE_ENV: 'test', AUTH_EXPOSE_RESET_TOKEN_ON_EMAIL_FAIL: 'true' },
        () => service.forgotPassword('a@b.com'),
      );
      expect(result.message).toContain('If this email exists');
      expect(result.resetToken).toBeDefined();
      expect(result.resetToken!.length).toBeGreaterThan(10);
      expect(mockRepo.setPasswordResetToken).toHaveBeenCalled();
    });

    it('does not expose the token on email failure unless explicitly opted in', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(resetUser());
      mockRepo.setPasswordResetToken.mockResolvedValue(undefined);
      notificationsMock.sendEmail.mockRejectedValueOnce(new Error('smtp_down'));
      const result = await withResetEnv({ isDev: false, NODE_ENV: 'test' }, () =>
        service.forgotPassword('a@b.com'),
      );
      expect(result.resetToken).toBeUndefined();
    });

    it('never exposes the token in production, even with expose flags set', async () => {
      mockRepo.findUserByEmail.mockResolvedValue(resetUser());
      mockRepo.setPasswordResetToken.mockResolvedValue(undefined);
      notificationsMock.sendEmail.mockRejectedValueOnce(new Error('smtp_down'));
      const result = await withResetEnv(
        {
          isDev: true,
          NODE_ENV: 'production',
          AUTH_EXPOSE_RESET_TOKEN: 'true',
          AUTH_EXPOSE_RESET_TOKEN_ON_EMAIL_FAIL: 'true',
        },
        () => service.forgotPassword('a@b.com'),
      );
      expect(result.resetToken).toBeUndefined();
      expect(mockRepo.setPasswordResetToken).toHaveBeenCalled();
    });

    it('withholds reset token when email sends successfully outside expose flags', async () => {
      const { config } = await import('../../config');
      mockRepo.findUserByEmail.mockResolvedValue({
        id: 'u1',
        email: 'a@b.com',
        password_hash: 'p',
        name: 'A',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.setPasswordResetToken.mockResolvedValue(undefined);
      notificationsMock.sendEmail.mockResolvedValueOnce(undefined);
      const prevDev = config.app.isDev;
      const prev = process.env.AUTH_EXPOSE_RESET_TOKEN;
      const prevFail = process.env.AUTH_EXPOSE_RESET_TOKEN_ON_EMAIL_FAIL;
      config.app.isDev = false;
      process.env.AUTH_EXPOSE_RESET_TOKEN = 'false';
      process.env.AUTH_EXPOSE_RESET_TOKEN_ON_EMAIL_FAIL = 'false';
      try {
        const result = await service.forgotPassword('a@b.com');
        expect(result.message).toContain('If this email exists');
        expect(result.resetToken).toBeUndefined();
        expect(mockRepo.setPasswordResetToken).toHaveBeenCalled();
      } finally {
        config.app.isDev = prevDev;
        if (prev === undefined) delete process.env.AUTH_EXPOSE_RESET_TOKEN;
        else process.env.AUTH_EXPOSE_RESET_TOKEN = prev;
        if (prevFail === undefined) delete process.env.AUTH_EXPOSE_RESET_TOKEN_ON_EMAIL_FAIL;
        else process.env.AUTH_EXPOSE_RESET_TOKEN_ON_EMAIL_FAIL = prevFail;
      }
    });
  });

  describe('resetPassword', () => {
    it('throws when token invalid', async () => {
      mockRepo.findUserByResetToken.mockResolvedValue(null);
      await expect(service.resetPassword('bad', 'New@123456')).rejects.toThrow(AuthenticationError);
    });

    it('updates password and revokes tokens', async () => {
      mockRepo.findUserByResetToken.mockResolvedValue({
        id: 'u1',
        email: 'a@b.com',
        password_hash: 'old',
        name: 'A',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mockRepo.updatePassword.mockResolvedValue(undefined);
      mockRepo.revokeAllUserTokens.mockResolvedValue(undefined);
      await service.resetPassword('good-token', 'New@123456');
      expect(mockRepo.updatePassword).toHaveBeenCalledWith('u1', expect.any(String));
      expect(mockRepo.revokeAllUserTokens).toHaveBeenCalledWith('u1');
    });
  });

  describe('changePassword', () => {
    it('throws NotFoundError when user missing', async () => {
      mockRepo.findUserById.mockResolvedValue(null);
      await expect(service.changePassword('id', 'a', 'b')).rejects.toThrow(NotFoundError);
    });

    it('throws ValidationError when current password wrong', async () => {
      mockRepo.findUserById.mockResolvedValue({
        id: 'u1',
        email: 'a@b.com',
        password_hash: 'stored',
        name: 'A',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);
      await expect(service.changePassword('u1', 'wrong', 'New@123456')).rejects.toThrow(ValidationError);
    });

    it('updates when current password matches', async () => {
      mockRepo.findUserById.mockResolvedValue({
        id: 'u1',
        email: 'a@b.com',
        password_hash: 'stored',
        name: 'A',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockRepo.updatePassword.mockResolvedValue(undefined);
      mockRepo.revokeAllUserTokens.mockResolvedValue(undefined);
      await service.changePassword('u1', 'Old@123456', 'New@123456');
      expect(mockRepo.updatePassword).toHaveBeenCalled();
    });

    it('rejects when new password equals current (plain text)', async () => {
      mockRepo.findUserById.mockResolvedValue({
        id: 'u1',
        email: 'a@b.com',
        password_hash: 'stored',
        name: 'A',
        role: 'user',
        plan_id: null,
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      await expect(service.changePassword('u1', 'Same@123456', 'Same@123456')).rejects.toThrow(
        /differ/i
      );
      expect(mockRepo.updatePassword).not.toHaveBeenCalled();
    });
  });

  describe('verifyEmail', () => {
    it('throws when token invalid', async () => {
      mockRepo.verifyEmail.mockResolvedValue(null);
      await expect(service.verifyEmail('t')).rejects.toThrow(AuthenticationError);
    });

    it('succeeds when repo returns user', async () => {
      mockRepo.verifyEmail.mockResolvedValue({ id: 'u1' } as any);
      await expect(service.verifyEmail('tok')).resolves.toBeUndefined();
    });
  });

  describe('getMe', () => {
    it('throws when user not found', async () => {
      mockRepo.findUserById.mockResolvedValue(null);
      await expect(service.getMe('id')).rejects.toThrow(NotFoundError);
    });

    it('returns profile', async () => {
      mockRepo.findUserById.mockResolvedValue({
        id: 'u1',
        email: 'a@b.com',
        password_hash: 'p',
        name: 'A',
        role: 'user',
        plan_id: null,
        plan_slug: 'starter',
        is_active: true,
        is_email_verified: true,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
      });
      const me = await service.getMe('u1');
      expect(me.email).toBe('a@b.com');
      expect(me.planSlug).toBe('starter');
      expect(me.twoFactorEnabled).toBe(false);
    });

    it('returns planSlug null when plan_slug is missing', async () => {
      mockRepo.findUserById.mockResolvedValue({
        id: 'u2',
        email: 'b@b.com',
        password_hash: 'p',
        name: 'B',
        role: 'user',
        plan_id: null,
        plan_slug: undefined,
        is_active: true,
        is_email_verified: false,
        email_verification_token: null,
        password_reset_token: null,
        password_reset_expires: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      const me = await service.getMe('u2');
      expect(me.planSlug).toBeNull();
    });
  });
});
