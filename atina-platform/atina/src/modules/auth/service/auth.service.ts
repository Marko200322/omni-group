import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { config } from '../../../config';
import { AuthRepository, type UserRecord } from '../repository/auth.repository';
import {
  AuthenticationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../utils/errors';
import { JwtPayload, adminNeedsSecondFactor } from '../../../api/middleware/auth.middleware';
import { isPlatformAdminRole } from '../lib/org-permissions';
import logger from '../../../utils/logger';
import type { AuthPostLoginBootstrap } from './auth-post-login-bootstrap';
import { NotificationsService } from '../../notifications/service/notifications.service';
import { readTwoFactorRecord, type TwoFactorRecord } from '../lib/two-factor-record';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  twoFactorChallengeSecret,
} from '../lib/totp-secret';
import {
  buildOtpAuthUrl,
  generateBackupCodes,
  generateTotpSecret,
  matchTotpStep,
  normalizeBackupCode,
} from '../lib/totp';
import { B2B_TERMS_VERSION, b2bBuyerError, normalizeCountryCode, normalizeRegionCode } from '../../payments/lib/b2b-buyer';
import { B2bBuyerError } from '../../payments/lib/b2b-buyer-error';
import { assertBuyerNotSanctioned } from '../../payments/service/buyer-sanctions.guard';
import { recordB2bTermsAcceptance } from '../../payments/repository/terms-acceptance.repository';
import type { ClientRequestMeta } from '../../../utils/client-request-meta';

export interface AuthServiceDeps {
  repo?: AuthRepository;
  postLoginBootstrap: AuthPostLoginBootstrap;
  notifications?: Pick<NotificationsService, 'sendEmail'>;
  recordTermsAcceptance?: typeof recordB2bTermsAcceptance;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  /** Refresh only: this admin's session has no second factor yet (see LoginResult.user). */
  twoFactorEnrollmentRequired?: boolean;
}

export interface LoginResult extends AuthTokens {
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
    planSlug: string | null;
    isEmailVerified: boolean;
    organizationId?: string | null;
    orgRole?: string | null;
    /** Admin signed in with a password only and must enroll 2FA before using anything else. */
    twoFactorEnrollmentRequired?: boolean;
  };
}

export type TwoFactorChallengeResult = {
  requiresTwoFactor: true;
  challengeToken: string;
};

export type LoginOutcome = LoginResult | TwoFactorChallengeResult;

export function isTwoFactorChallenge(result: LoginOutcome): result is TwoFactorChallengeResult {
  return 'requiresTwoFactor' in result && result.requiresTwoFactor === true;
}

export class AuthService {
  private repo: AuthRepository;
  private readonly postLoginBootstrap: AuthPostLoginBootstrap;
  private readonly notifications: Pick<NotificationsService, 'sendEmail'>;
  private readonly recordTermsAcceptance: typeof recordB2bTermsAcceptance;

  constructor(deps: AuthServiceDeps) {
    this.repo = deps.repo ?? new AuthRepository();
    this.postLoginBootstrap = deps.postLoginBootstrap;
    this.notifications = deps.notifications ?? new NotificationsService();
    this.recordTermsAcceptance = deps.recordTermsAcceptance ?? recordB2bTermsAcceptance;
  }

  async register(data: {
    name: string;
    email: string;
    password: string;
    company?: string;
    country?: string;
    region?: string;
    vatId?: string;
    acceptB2bTerms?: boolean;
    timezone?: string;
  }, options: {
    /** Public sign-up is B2B only; operator invites (admin) create the account before the buyer profile exists. */
    requireB2bBuyer?: boolean;
    /** Visitor IP / user agent, stored with the B2B terms acceptance. */
    client?: ClientRequestMeta;
  } = {}): Promise<LoginResult> {
    const requireB2bBuyer = options.requireB2bBuyer !== false;
    if (requireB2bBuyer) {
      const buyerProblem = b2bBuyerError({
        company: data.company,
        country: data.country,
        region: data.region,
        vatId: data.vatId,
        termsAccepted: data.acceptB2bTerms === true,
      });
      if (buyerProblem) throw new B2bBuyerError(buyerProblem);
    }
    const country = normalizeCountryCode(data.country);
    const region = normalizeRegionCode(country, data.region);

    const emailNorm = data.email.toLowerCase().trim();
    if (requireB2bBuyer) {
      await assertBuyerNotSanctioned({ country, region, source: 'registration', email: emailNorm });
    }
    const existing = await this.repo.findUserByEmail(emailNorm);
    if (existing) {
      throw new ConflictError('Email address is already registered');
    }

    const passwordHash = await bcrypt.hash(data.password, 12);
    const planId = await this.repo.getStarterPlanId();

    const user = await this.repo.createUser({
      email: emailNorm,
      passwordHash,
      name: data.name.trim(),
      company: data.company?.trim() || undefined,
      timezone: data.timezone,
      planId,
      ...(requireB2bBuyer && country
        ? {
            buyer: {
              country,
              ...(region ? { region } : {}),
              vatId: data.vatId?.trim() || undefined,
              termsVersion: B2B_TERMS_VERSION,
            },
          }
        : {}),
    });

    logger.info('New user registered', { userId: user.id, email: user.email, buyerCountry: country, buyerRegion: region });

    if (requireB2bBuyer && country) {
      try {
        await this.recordTermsAcceptance({
          userId: user.id,
          source: 'registration',
          client: options.client,
          company: data.company,
          country,
        });
      } catch (error) {
        // The account already exists and users.b2b_terms_* holds the acceptance; checkout records again.
        logger.error('B2B terms acceptance record failed after register', {
          userId: user.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    await this.attachWorkspace(user);
    const tokens = this.generateTokens(this.toJwtPayload(user));

    await this.repo.saveRefreshToken({
      userId: user.id,
      tokenHash: this.hashToken(tokens.refreshToken),
      expiresAt: this.refreshExpiry(false),
      ip: '',
      userAgent: '',
    });

    if (user.email_verification_token) {
      const verifyUrl =
        `${config.app.url.replace(/\/$/, '')}/api/v1/auth/verify-email/` +
        encodeURIComponent(user.email_verification_token);
      try {
        await this.notifications.sendEmail(
          user.email,
          'Verify your Omni Group email',
          `<p>Welcome to Omni Group Tech.</p><p><a href="${verifyUrl}">Verify your email address</a></p>`,
          `Verify your email address: ${verifyUrl}`,
        );
      } catch (error) {
        logger.warn('Verification email failed after register', {
          userId: user.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    // Best-effort onboarding: create default workflow templates for new tenants.
    try {
      const report = await this.postLoginBootstrap.bootstrapTemplates(user.id, false);
      await this.logBootstrapAudit(user.id, 'auth_register_bootstrap', report);
    } catch (error) {
      logger.warn('Workflow template bootstrap failed after register', {
        userId: user.id,
        error: error instanceof Error ? error.message : 'unknown',
      });
      await this.logBootstrapAudit(user.id, 'auth_register_bootstrap_failed', {
        error: error instanceof Error ? error.message : 'unknown',
      });
    }

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        planSlug: 'starter',
        isEmailVerified: false,
        organizationId: user.active_organization_id ?? null,
        orgRole: user.org_role ?? 'owner',
      },
    };
  }

  async login(
    email: string,
    password: string,
    ip = '',
    userAgent = '',
    rememberMe = false
  ): Promise<LoginOutcome> {
    const user = await this.repo.findUserByEmail(email.toLowerCase().trim());

    if (!user || !user.is_active) {
      throw new AuthenticationError('Invalid email or password');
    }

    const passwordOk = await bcrypt.compare(password, user.password_hash);
    if (!passwordOk) {
      throw new AuthenticationError('Invalid email or password');
    }

    const twoFactor = readTwoFactorRecord(user.metadata);
    if (twoFactor.enabled && twoFactor.secretEnc) {
      const challengeToken = jwt.sign(
        { userId: user.id, rememberMe, typ: '2fa' },
        twoFactorChallengeSecret(),
        { expiresIn: '5m' },
      );
      logger.info('Two-factor challenge issued', { userId: user.id });
      return { requiresTwoFactor: true, challengeToken };
    }

    return this.issueLoginSession(user, ip, userAgent, rememberMe);
  }

  async completeTwoFactorLogin(
    challengeToken: string,
    code: string,
    ip = '',
    userAgent = '',
  ): Promise<LoginResult> {
    const payload = this.readTwoFactorChallenge(challengeToken);
    const user = await this.repo.findUserById(payload.userId);
    if (!user || !user.is_active) {
      throw new AuthenticationError('Invalid or expired two-factor challenge');
    }

    const twoFactor = readTwoFactorRecord(user.metadata);
    if (!twoFactor.enabled || !twoFactor.secretEnc) {
      throw new AuthenticationError('Invalid or expired two-factor challenge');
    }

    const consumed = await this.consumeTwoFactorCode(twoFactor, code);
    if (!consumed) {
      throw new AuthenticationError('Invalid authentication code');
    }
    await this.repo.setTwoFactorRecord(user.id, consumed);

    return this.issueLoginSession(user, ip, userAgent, payload.rememberMe, true);
  }

  async getTwoFactorStatus(userId: string): Promise<{ enabled: boolean; pending: boolean }> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User');
    const twoFactor = readTwoFactorRecord(user.metadata);
    return {
      enabled: twoFactor.enabled === true,
      pending: Boolean(twoFactor.pendingSecretEnc) && !twoFactor.enabled,
    };
  }

  async startTwoFactorSetup(userId: string): Promise<{ secret: string; otpauthUrl: string }> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User');
    const current = readTwoFactorRecord(user.metadata);
    if (current.enabled) {
      throw new ValidationError('Two-factor authentication is already enabled');
    }

    const secret = generateTotpSecret();
    await this.repo.setTwoFactorRecord(userId, {
      enabled: false,
      pendingSecretEnc: encryptTotpSecret(secret),
      backupHashes: [],
    });

    return {
      secret,
      otpauthUrl: buildOtpAuthUrl({ email: user.email, secret }),
    };
  }

  /**
   * Enables 2FA and starts a fresh second-factor session: every older (password-only) session of
   * this user is revoked, and the caller gets new tokens to replace its own.
   */
  async confirmTwoFactorSetup(
    userId: string,
    code: string,
    ip = '',
    userAgent = '',
  ): Promise<{ enabled: true; backupCodes: string[] } & LoginResult> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User');
    const current = readTwoFactorRecord(user.metadata);
    if (current.enabled) {
      throw new ValidationError('Two-factor authentication is already enabled');
    }
    if (!current.pendingSecretEnc) {
      throw new ValidationError('Start two-factor setup before confirming');
    }

    let secret: string;
    try {
      secret = decryptTotpSecret(current.pendingSecretEnc);
    } catch {
      throw new ValidationError('Start two-factor setup before confirming');
    }
    const step = matchTotpStep(secret, code);
    if (step === null) {
      throw new ValidationError('Invalid authentication code');
    }

    const backupCodes = generateBackupCodes();
    const backupHashes = await Promise.all(backupCodes.map((item) => bcrypt.hash(normalizeBackupCode(item), 12)));
    await this.repo.setTwoFactorRecord(userId, {
      enabled: true,
      secretEnc: encryptTotpSecret(secret),
      backupHashes,
      confirmedAt: new Date().toISOString(),
      lastTotpStep: step,
    });
    await this.repo.revokeAllUserTokens(userId);
    logger.info('Two-factor authentication enabled', { userId });
    const session = await this.issueSessionTokens(user, ip, userAgent, false, true);
    return { enabled: true, backupCodes, ...session };
  }

  async disableTwoFactor(userId: string, password: string, code: string): Promise<void> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User');

    const passwordOk = await bcrypt.compare(password, user.password_hash);
    if (!passwordOk) {
      throw new ValidationError('Current password is incorrect');
    }

    const current = readTwoFactorRecord(user.metadata);
    if (!current.enabled || !current.secretEnc) {
      throw new ValidationError('Two-factor authentication is not enabled');
    }
    if (config.security.adminRequireTwoFactor && isPlatformAdminRole(user.role)) {
      throw new ValidationError('Administrator accounts must keep two-factor authentication enabled');
    }

    const consumed = await this.consumeTwoFactorCode(current, code);
    if (!consumed) {
      throw new ValidationError('Invalid authentication code');
    }

    await this.repo.setTwoFactorRecord(userId, { enabled: false });
    logger.info('Two-factor authentication disabled', { userId });
  }

  async refreshTokens(refreshToken: string, ip = '', userAgent = ''): Promise<AuthTokens> {
    const invalid = () => new AuthenticationError('Invalid or expired refresh token');
    if (!refreshToken?.trim()) throw invalid();
    const tokenHash = this.hashToken(refreshToken);
    const claim = await this.repo.claimRefreshTokenForRotation(
      tokenHash,
      config.jwt.refreshReuseGraceSeconds,
    );

    if (claim.kind === 'superseded') {
      throw new AuthenticationError('Refresh token was already rotated', 'REFRESH_TOKEN_SUPERSEDED');
    }
    if (claim.kind === 'reused') {
      const familyId = claim.record.family_id ?? claim.record.id;
      const revoked = await this.repo.revokeRefreshFamily(familyId, 'reuse_detected');
      logger.warn('Refresh token reuse detected; session revoked', {
        userId: claim.record.user_id,
        familyId,
        revoked,
      });
      try {
        await this.repo.insertSecurityAudit(claim.record.user_id, 'auth_refresh_token_reuse', 'warning', {
          familyId,
          revokedTokens: revoked,
          ip,
          userAgent: userAgent.slice(0, 200),
        });
      } catch (error) {
        logger.warn('Failed to write refresh reuse audit', {
          error: error instanceof Error ? error.message : 'unknown',
        });
      }
      throw invalid();
    }
    if (claim.kind !== 'claimed') throw invalid();

    const record = claim.record;
    const user = await this.repo.findUserById(record.user_id);
    if (!user || !user.is_active) {
      // Same message as missing token to avoid leaking account state via refresh flow.
      throw invalid();
    }

    await this.attachWorkspace(user);
    const rememberMe = record.remember_me === true;
    const mfa = record.mfa_verified === true;
    const payload = this.toJwtPayload(user, mfa);
    const tokens = this.generateTokens(payload, rememberMe);

    await this.repo.saveRefreshToken({
      userId: user.id,
      tokenHash: this.hashToken(tokens.refreshToken),
      expiresAt: this.refreshExpiry(rememberMe),
      ip,
      userAgent,
      familyId: record.family_id ?? record.id,
      rememberMe,
      mfaVerified: mfa,
    });

    return adminNeedsSecondFactor(payload) ? { ...tokens, twoFactorEnrollmentRequired: true } : tokens;
  }

  async logout(refreshToken: string): Promise<void> {
    const tokenHash = this.hashToken(refreshToken);
    await this.repo.revokeRefreshFamilyByToken(tokenHash, 'logout');
  }

  /**
   * True when the refresh token is still usable: unrevoked and unexpired, or rotated within the
   * grace window while its session lives on (a parallel request may still carry the old cookie).
   */
  async isRefreshSessionActive(refreshToken: string): Promise<boolean> {
    if (!refreshToken?.trim()) return false;
    return this.repo.isRefreshTokenUsable(
      this.hashToken(refreshToken),
      config.jwt.refreshReuseGraceSeconds,
    );
  }

  private refreshExpiry(rememberMe: boolean): Date {
    const days = rememberMe ? 90 : 30;
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }

  async forgotPassword(email: string): Promise<{ message: string; resetToken?: string }> {
    const emailNorm = email.toLowerCase().trim();
    const user = await this.repo.findUserByEmail(emailNorm);
    const generic = 'If this email exists, a reset link was sent';
    if (!user) {
      return { message: generic };
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await this.repo.setPasswordResetToken(user.id, token, expiresAt);
    logger.info('Password reset requested', { userId: user.id });

    const resetUrl = `${config.app.webUrl.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}`;
    let emailSent = false;
    try {
      await this.notifications.sendEmail(
        user.email,
        'Reset your Omni Group password',
        `<p>You requested a password reset.</p><p><a href="${resetUrl}">Reset password</a></p><p>This link expires in 1 hour. If you did not request this, ignore this email.</p>`,
        `Reset your password: ${resetUrl}`,
      );
      emailSent = true;
    } catch (err) {
      logger.warn('Password reset email failed', {
        userId: user.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    // The token is returned to whoever submitted the email (and the web shows it), so exposing it
    // lets anyone reset any account. Never allowed in production, whatever the flags say.
    const isProduction = (process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
    const exposeFlag = (process.env.AUTH_EXPOSE_RESET_TOKEN || '').trim().toLowerCase();
    const exposeOnFail = (process.env.AUTH_EXPOSE_RESET_TOKEN_ON_EMAIL_FAIL || '').trim().toLowerCase();
    if (isProduction && (exposeFlag === 'true' || exposeFlag === '1')) {
      logger.warn('AUTH_EXPOSE_RESET_TOKEN is ignored in production');
    }
    const expose =
      !isProduction &&
      (config.app.isDev ||
        exposeFlag === 'true' ||
        exposeFlag === '1' ||
        (!emailSent && (exposeOnFail === 'true' || exposeOnFail === '1')));

    return {
      message: generic,
      ...(expose ? { resetToken: token } : {}),
    };
  }

  /**
   * Server-to-server OAuth upsert after the web BFF verified Google/GitHub.
   * Requires X-Omni-OAuth-Bridge secret on the route.
   */
  async loginWithOAuth(input: {
    provider: 'google' | 'github';
    providerUserId: string;
    email: string;
    name?: string;
    emailVerified?: boolean;
    ip?: string;
  }): Promise<LoginOutcome> {
    const provider = input.provider;
    const providerUserId = String(input.providerUserId || '').trim();
    const emailNorm = String(input.email || '').toLowerCase().trim();
    if (!providerUserId || !emailNorm || !emailNorm.includes('@')) {
      throw new ValidationError('Valid OAuth provider user and email are required');
    }

    let user = await this.repo.findUserByOAuthProvider(provider, providerUserId);
    if (!user) {
      user = await this.repo.findUserByEmail(emailNorm);
      if (user) {
        await this.repo.linkOAuthProvider(user.id, provider, providerUserId, input.emailVerified !== false);
        user = (await this.repo.findUserById(user.id))!;
      } else {
        const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
        const planId = await this.repo.getStarterPlanId();
        user = await this.repo.createUser({
          email: emailNorm,
          passwordHash,
          name: (input.name || emailNorm.split('@')[0] || 'User').trim().slice(0, 120),
          planId,
        });
        await this.repo.linkOAuthProvider(user.id, provider, providerUserId, true);
        await this.repo.markEmailVerified(user.id);
        user = (await this.repo.findUserById(user.id))!;
      }
    }

    if (!user.is_active) throw new AuthenticationError('Account is deactivated');

    const twoFactor = readTwoFactorRecord(user.metadata);
    if (twoFactor.enabled && twoFactor.secretEnc) {
      const challengeToken = jwt.sign(
        { userId: user.id, rememberMe: false, typ: '2fa' },
        twoFactorChallengeSecret(),
        { expiresIn: '5m' },
      );
      logger.info('Two-factor challenge issued after OAuth', { userId: user.id });
      return { requiresTwoFactor: true, challengeToken };
    }

    return this.issueLoginSession(user, input.ip || '', 'oauth', false);
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const user = await this.repo.findUserByResetToken(token);
    if (!user) {
      throw new AuthenticationError('Invalid or expired reset token');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.repo.updatePassword(user.id, passwordHash);
    await this.repo.revokeAllUserTokens(user.id);

    logger.info('Password reset completed', { userId: user.id });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User');

    const isValid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isValid) throw new ValidationError('Current password is incorrect');

    if (currentPassword === newPassword) {
      throw new ValidationError('New password must differ from current password');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.repo.updatePassword(userId, passwordHash);
    await this.repo.revokeAllUserTokens(userId);
  }

  async verifyEmail(token: string): Promise<void> {
    const user = await this.repo.verifyEmail(token);
    if (!user) throw new AuthenticationError('Invalid verification token');
    logger.info('Email verified', { userId: user.id });
  }

  async getMe(userId: string) {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User');
    const twoFactor = readTwoFactorRecord(user.metadata);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      planSlug: user.plan_slug || null,
      isEmailVerified: user.is_email_verified,
      lastLoginAt: user.last_login_at,
      createdAt: user.created_at,
      twoFactorEnabled: twoFactor.enabled === true,
      twoFactorRequired: config.security.adminRequireTwoFactor && isPlatformAdminRole(user.role),
      buyerProfile: {
        company: user.company ?? null,
        country: user.buyer_country ?? null,
        region: user.buyer_region ?? null,
        vatId: user.buyer_vat_id ?? null,
        b2bTermsAccepted: Boolean(user.b2b_terms_accepted_at),
      },
    };
  }

  private async issueSessionTokens(
    user: UserRecord,
    ip: string,
    userAgent: string,
    rememberMe: boolean,
    mfa: boolean,
  ): Promise<LoginResult> {
    await this.attachWorkspace(user);
    const payload = this.toJwtPayload(user, mfa);
    const tokens = this.generateTokens(payload, rememberMe);

    await this.repo.saveRefreshToken({
      userId: user.id,
      tokenHash: this.hashToken(tokens.refreshToken),
      expiresAt: this.refreshExpiry(rememberMe),
      ip,
      userAgent,
      rememberMe,
      mfaVerified: mfa,
    });

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        planSlug: user.plan_slug || null,
        isEmailVerified: user.is_email_verified,
        organizationId: user.active_organization_id ?? null,
        orgRole: user.org_role ?? 'owner',
        ...(adminNeedsSecondFactor(payload) ? { twoFactorEnrollmentRequired: true } : {}),
      },
    };
  }

  private async issueLoginSession(
    user: UserRecord,
    ip: string,
    userAgent: string,
    rememberMe: boolean,
    mfa = false,
  ): Promise<LoginResult> {
    const isFirstLogin = !user.last_login_at;
    await this.repo.updateLastLogin(user.id, ip);

    const session = await this.issueSessionTokens(user, ip, userAgent, rememberMe, mfa);

    if (isFirstLogin) {
      try {
        const report = await this.postLoginBootstrap.bootstrapTemplates(user.id, false);
        await this.logBootstrapAudit(user.id, 'auth_first_login_bootstrap', report);
      } catch (error) {
        logger.warn('Workflow template bootstrap failed after first login', {
          userId: user.id,
          error: error instanceof Error ? error.message : 'unknown',
        });
        await this.logBootstrapAudit(user.id, 'auth_first_login_bootstrap_failed', {
          error: error instanceof Error ? error.message : 'unknown',
        });
      }
    }

    logger.info('User logged in', { userId: user.id, mfa });

    return session;
  }

  private readTwoFactorChallenge(challengeToken: string): { userId: string; rememberMe: boolean } {
    try {
      const payload = jwt.verify(challengeToken, twoFactorChallengeSecret()) as {
        userId?: unknown;
        rememberMe?: unknown;
        typ?: unknown;
      };
      if (payload?.typ !== '2fa' || typeof payload.userId !== 'string' || !payload.userId) {
        throw new AuthenticationError('Invalid or expired two-factor challenge');
      }
      return { userId: payload.userId, rememberMe: payload.rememberMe === true };
    } catch (error) {
      if (error instanceof AuthenticationError) throw error;
      throw new AuthenticationError('Invalid or expired two-factor challenge');
    }
  }

  /** Returns the record to persist (used backup code removed, TOTP step advanced), or null. */
  private async consumeTwoFactorCode(
    record: TwoFactorRecord,
    code: string,
  ): Promise<TwoFactorRecord | null> {
    if (record.secretEnc) {
      let step: number | null;
      try {
        step = matchTotpStep(decryptTotpSecret(record.secretEnc), code);
      } catch {
        return null;
      }
      if (step !== null) {
        if (record.lastTotpStep !== undefined && step <= record.lastTotpStep) return null;
        return { ...record, lastTotpStep: step };
      }
    }

    const normalized = normalizeBackupCode(code);
    if (!normalized || !record.backupHashes?.length) return null;

    const remaining: string[] = [];
    let matched = false;
    for (const hash of record.backupHashes) {
      if (!matched && (await bcrypt.compare(normalized, hash))) {
        matched = true;
        continue;
      }
      remaining.push(hash);
    }
    if (!matched) return null;
    return { ...record, backupHashes: remaining };
  }

  private async attachWorkspace(user: UserRecord): Promise<void> {
    if (typeof this.repo.ensureOrganization !== 'function') return;
    try {
      const workspace = await this.repo.ensureOrganization(user.id, user.name);
      user.active_organization_id = workspace.id;
      user.org_role = user.org_role ?? workspace.role;
    } catch {
      /* organizations table may be missing in older fixtures */
    }
  }

  private toJwtPayload(user: UserRecord, mfa = false): JwtPayload {
    return {
      ...(mfa ? { mfa: true } : {}),
      userId: user.id,
      email: user.email,
      role: user.role,
      planSlug: user.plan_slug,
      organizationId: user.active_organization_id ?? undefined,
      orgRole: user.org_role ?? undefined,
    };
  }

  private generateTokens(payload: JwtPayload, rememberMe = false): AuthTokens {
    const accessToken = jwt.sign(payload, config.jwt.secret, {
      expiresIn: config.jwt.expiresIn as jwt.SignOptions['expiresIn'],
    });

    // jwtid keeps refresh tokens unique when the same user signs in twice within one second
    // (register → login, double submit); refresh_tokens.token_hash is UNIQUE.
    const refreshToken = jwt.sign(
      { userId: payload.userId },
      config.jwt.refreshSecret,
      {
        expiresIn: rememberMe ? '90d' : (config.jwt.refreshExpiresIn as jwt.SignOptions['expiresIn']),
        jwtid: crypto.randomUUID(),
      }
    );

    return { accessToken, refreshToken, expiresIn: config.jwt.expiresIn };
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private async logBootstrapAudit(userId: string, eventType: string, payload: Record<string, unknown>) {
    try {
      await this.repo.insertBootstrapAudit(userId, eventType, JSON.stringify(payload));
    } catch (error) {
      logger.warn('Failed to write bootstrap audit', {
        userId,
        eventType,
        error: error instanceof Error ? error.message : 'unknown',
      });
    }
  }
}
