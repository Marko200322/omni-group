import { query } from '../../../database/connection';
import crypto from 'crypto';

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: string;
  plan_id: string | null;
  is_active: boolean;
  is_email_verified: boolean;
  email_verification_token: string | null;
  password_reset_token: string | null;
  password_reset_expires: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
  plan_slug?: string;
  active_organization_id?: string | null;
  org_role?: string | null;
  metadata?: unknown;
  company?: string | null;
  buyer_country?: string | null;
  buyer_region?: string | null;
  buyer_vat_id?: string | null;
  b2b_terms_accepted_at?: Date | null;
}

export interface RefreshTokenRecord {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date;
  is_revoked: boolean;
  family_id?: string;
  remember_me?: boolean;
  revoked_at?: Date | null;
  revoked_reason?: string | null;
  mfa_verified?: boolean;
}

export type RefreshRotationClaim =
  | { kind: 'claimed'; record: RefreshTokenRecord }
  /** Rotated moments ago (another tab or a parallel request won the race). */
  | { kind: 'superseded'; record: RefreshTokenRecord }
  /** Rotated long ago, or revoked: whoever holds it should not. */
  | { kind: 'reused'; record: RefreshTokenRecord }
  | { kind: 'invalid' };

function isMissingOrgSchema(error: unknown): boolean {
  const err = error as { code?: string; message?: string };
  return (
    err.code === '42P01' ||
    err.code === '42703' ||
    /organization_memberships|organizations|active_organization_id/i.test(err.message ?? '')
  );
}

const USER_WITH_ORG_SQL = `SELECT u.*, p.slug AS plan_slug, m.role AS org_role
       FROM users u
       LEFT JOIN plans p ON u.plan_id = p.id
       LEFT JOIN organization_memberships m
         ON m.user_id = u.id
        AND m.organization_id = u.active_organization_id
        AND m.status = 'active'`;

const USER_WITHOUT_ORG_SQL = `SELECT u.*, p.slug AS plan_slug, NULL::text AS org_role
       FROM users u
       LEFT JOIN plans p ON u.plan_id = p.id`;

export class AuthRepository {
  private async findUser(whereSql: string, param: string): Promise<UserRecord | null> {
    try {
      const { rows } = await query<UserRecord>(`${USER_WITH_ORG_SQL} ${whereSql}`, [param]);
      return rows[0] || null;
    } catch (error) {
      if (!isMissingOrgSchema(error)) throw error;
      const { rows } = await query<UserRecord>(`${USER_WITHOUT_ORG_SQL} ${whereSql}`, [param]);
      return rows[0] || null;
    }
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    return this.findUser('WHERE u.email = $1', email);
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    return this.findUser('WHERE u.id = $1', id);
  }

  async createUser(data: {
    email: string;
    passwordHash: string;
    name: string;
    company?: string;
    timezone?: string;
    planId: string | null;
    buyer?: { country: string; region?: string; vatId?: string; termsVersion: string };
  }): Promise<UserRecord> {
    const verificationToken = crypto.randomBytes(32).toString('hex');
    if (data.buyer) {
      const { rows } = await query<UserRecord>(
        `INSERT INTO users (email, password_hash, name, company, timezone, plan_id, email_verification_token,
                            buyer_country, buyer_vat_id, b2b_terms_accepted_at, b2b_terms_version, buyer_region)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, $11)
         RETURNING *`,
        [
          data.email,
          data.passwordHash,
          data.name,
          data.company || null,
          data.timezone || 'UTC',
          data.planId,
          verificationToken,
          data.buyer.country,
          data.buyer.vatId || null,
          data.buyer.termsVersion,
          data.buyer.region || null,
        ]
      );
      return rows[0];
    }
    const { rows } = await query<UserRecord>(
      `INSERT INTO users (email, password_hash, name, company, timezone, plan_id, email_verification_token)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [data.email, data.passwordHash, data.name, data.company || null, data.timezone || 'UTC', data.planId, verificationToken]
    );
    return rows[0];
  }

  async updateLastLogin(userId: string, ip: string): Promise<void> {
    await query(
      'UPDATE users SET last_login_at = NOW(), last_login_ip = $2 WHERE id = $1',
      [userId, ip]
    );
  }

  async saveRefreshToken(data: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    ip: string;
    userAgent: string;
    familyId?: string;
    rememberMe?: boolean;
    mfaVerified?: boolean;
  }): Promise<void> {
    if (data.familyId) {
      await query(
        `INSERT INTO refresh_tokens
           (user_id, token_hash, expires_at, ip_address, user_agent, family_id, remember_me, mfa_verified)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          data.userId,
          data.tokenHash,
          data.expiresAt,
          data.ip,
          data.userAgent,
          data.familyId,
          data.rememberMe === true,
          data.mfaVerified === true,
        ]
      );
      return;
    }
    await query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, ip_address, user_agent, remember_me, mfa_verified)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        data.userId,
        data.tokenHash,
        data.expiresAt,
        data.ip,
        data.userAgent,
        data.rememberMe === true,
        data.mfaVerified === true,
      ]
    );
  }

  async findRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const { rows } = await query<RefreshTokenRecord>(
      `SELECT * FROM refresh_tokens
       WHERE token_hash = $1 AND is_revoked = false AND expires_at > NOW()`,
      [tokenHash]
    );
    return rows[0] || null;
  }

  /**
   * Atomically revokes the presented token so two concurrent refreshes cannot both rotate it.
   * The loser is told whether the token was rotated within the grace window (benign race)
   * or earlier (reuse).
   */
  async claimRefreshTokenForRotation(tokenHash: string, graceSeconds: number): Promise<RefreshRotationClaim> {
    const claimed = await query<RefreshTokenRecord>(
      `UPDATE refresh_tokens
       SET is_revoked = true, revoked_at = NOW(), revoked_reason = 'rotated'
       WHERE token_hash = $1 AND is_revoked = false AND expires_at > NOW()
       RETURNING *`,
      [tokenHash]
    );
    if (claimed.rows[0]) return { kind: 'claimed', record: claimed.rows[0] };

    const { rows } = await query<RefreshTokenRecord & { within_grace: boolean }>(
      `SELECT *,
              (revoked_reason = 'rotated'
               AND revoked_at > NOW() - make_interval(secs => $2::int)) AS within_grace
       FROM refresh_tokens
       WHERE token_hash = $1`,
      [tokenHash, Math.max(0, Math.floor(graceSeconds))]
    );
    const row = rows[0];
    if (!row) return { kind: 'invalid' };
    if (!row.is_revoked) return { kind: 'invalid' }; // present but expired
    if (row.within_grace) return { kind: 'superseded', record: row };
    if (row.revoked_reason === 'rotated') return { kind: 'reused', record: row };
    return { kind: 'invalid' };
  }

  /** Active, or rotated within the grace window (a parallel request still holds the old cookie). */
  async isRefreshTokenUsable(tokenHash: string, graceSeconds: number): Promise<boolean> {
    const { rows } = await query<{ ok: boolean }>(
      `SELECT true AS ok FROM refresh_tokens
       WHERE token_hash = $1
         AND expires_at > NOW()
         AND (
           is_revoked = false
           OR (revoked_reason = 'rotated' AND revoked_at > NOW() - make_interval(secs => $2::int)
               AND EXISTS (
                 SELECT 1 FROM refresh_tokens f
                 WHERE f.family_id = refresh_tokens.family_id AND f.is_revoked = false
               ))
         )
       LIMIT 1`,
      [tokenHash, Math.max(0, Math.floor(graceSeconds))]
    );
    return Boolean(rows[0]?.ok);
  }

  async revokeRefreshFamily(familyId: string, reason: string): Promise<number> {
    const result = await query(
      `UPDATE refresh_tokens
       SET is_revoked = true, revoked_at = COALESCE(revoked_at, NOW()), revoked_reason = COALESCE(revoked_reason, $2)
       WHERE family_id = $1 AND is_revoked = false`,
      [familyId, reason]
    );
    return result.rowCount ?? 0;
  }

  async revokeRefreshToken(tokenHash: string): Promise<void> {
    await query(
      `UPDATE refresh_tokens
       SET is_revoked = true, revoked_at = COALESCE(revoked_at, NOW()), revoked_reason = COALESCE(revoked_reason, 'logout')
       WHERE token_hash = $1`,
      [tokenHash]
    );
  }

  /** Logout ends the whole session (every rotation of this login), not just the latest token. */
  async revokeRefreshFamilyByToken(tokenHash: string, reason: string): Promise<void> {
    await query(
      `UPDATE refresh_tokens
       SET is_revoked = true, revoked_at = COALESCE(revoked_at, NOW()), revoked_reason = COALESCE(revoked_reason, $2)
       WHERE family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)
         AND is_revoked = false`,
      [tokenHash, reason]
    );
  }

  async revokeAllUserTokens(userId: string): Promise<void> {
    await query(
      `UPDATE refresh_tokens
       SET is_revoked = true, revoked_at = COALESCE(revoked_at, NOW()), revoked_reason = COALESCE(revoked_reason, 'password_change')
       WHERE user_id = $1 AND is_revoked = false`,
      [userId]
    );
  }

  async insertSecurityAudit(
    userId: string,
    eventType: string,
    severity: 'info' | 'warning' | 'critical',
    payload: Record<string, unknown>,
  ): Promise<void> {
    await query(
      `INSERT INTO audit_events
       (actor_user_id, event_type, entity_type, entity_id, severity, payload)
       VALUES ($1::uuid, $2, 'user', $1::text, $3, $4)`,
      [userId, eventType, severity, JSON.stringify(payload)]
    );
  }

  async setPasswordResetToken(userId: string, token: string, expiresAt: Date): Promise<void> {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await query(
      'UPDATE users SET password_reset_token = $2, password_reset_expires = $3 WHERE id = $1',
      [userId, tokenHash, expiresAt]
    );
  }

  async findUserByResetToken(token: string): Promise<UserRecord | null> {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const { rows } = await query<UserRecord>(
      `SELECT * FROM users
       WHERE password_reset_token = $1 AND password_reset_expires > NOW()`,
      [tokenHash]
    );
    return rows[0] || null;
  }

  async setTwoFactorRecord(userId: string, record: Record<string, unknown>): Promise<void> {
    await query(
      `UPDATE users
       SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{twoFactor}', $2::jsonb, true),
           updated_at = NOW()
       WHERE id = $1`,
      [userId, JSON.stringify(record)],
    );
  }

  /**
   * One "Portal ready" welcome per client, however many fulfillment runs grant entitlements. The marker is set
   * in the same UPDATE that checks it, so concurrent runs cannot both win. `null` = already claimed earlier;
   * `alreadyNotified` = a welcome from before the marker existed is still in the inbox.
   */
  async claimPortalWelcomeNotification(userId: string): Promise<{ alreadyNotified: boolean } | null> {
    const { rows } = await query<{ already_notified: boolean }>(
      `UPDATE users
       SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{portalWelcomeNotifiedAt}', to_jsonb(NOW()), true)
       WHERE id = $1 AND NOT (COALESCE(metadata, '{}'::jsonb) ? 'portalWelcomeNotifiedAt')
       RETURNING EXISTS (
         SELECT 1 FROM notifications WHERE user_id = $1 AND type = 'portal_setup'
       ) AS already_notified`,
      [userId],
    );
    return rows[0] ? { alreadyNotified: rows[0].already_notified } : null;
  }

  async releasePortalWelcomeNotification(userId: string): Promise<void> {
    await query(`UPDATE users SET metadata = metadata - 'portalWelcomeNotifiedAt' WHERE id = $1`, [userId]);
  }

  async findUserByOAuthProvider(provider: string, providerUserId: string): Promise<UserRecord | null> {
    const { rows } = await query<UserRecord>(
      `SELECT u.*, p.slug AS plan_slug
       FROM users u
       LEFT JOIN plans p ON u.plan_id = p.id
       WHERE u.metadata -> 'oauth' -> $1 ->> 'id' = $2
       LIMIT 1`,
      [provider, providerUserId],
    );
    return rows[0] || null;
  }

  async linkOAuthProvider(
    userId: string,
    provider: string,
    providerUserId: string,
    markEmailVerified: boolean,
  ): Promise<void> {
    await query(
      `UPDATE users
       SET metadata = jsonb_set(
             COALESCE(metadata, '{}'::jsonb),
             ARRAY['oauth', $2],
             $3::jsonb,
             true
           ),
           is_email_verified = CASE WHEN $4 THEN true ELSE is_email_verified END,
           updated_at = NOW()
       WHERE id = $1`,
      [userId, provider, JSON.stringify({ id: providerUserId, linkedAt: new Date().toISOString() }), markEmailVerified],
    );
  }

  async markEmailVerified(userId: string): Promise<void> {
    await query(
      `UPDATE users
       SET is_email_verified = true, email_verification_token = NULL, updated_at = NOW()
       WHERE id = $1`,
      [userId],
    );
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await query(
      `UPDATE users
       SET password_hash = $2, password_reset_token = NULL, password_reset_expires = NULL
       WHERE id = $1`,
      [userId, passwordHash]
    );
  }

  async verifyEmail(token: string): Promise<UserRecord | null> {
    const { rows } = await query<UserRecord>(
      `UPDATE users
       SET is_email_verified = true, email_verification_token = NULL
       WHERE email_verification_token = $1
       RETURNING *`,
      [token]
    );
    return rows[0] || null;
  }

  async getStarterPlanId(): Promise<string | null> {
    const { rows } = await query<{ id: string }>(
      'SELECT id FROM plans WHERE slug = $1',
      ['starter']
    );
    return rows[0]?.id || null;
  }

  insertBootstrapAudit(userId: string, eventType: string, payloadJson: string) {
    return query(
      `INSERT INTO audit_events
       (actor_user_id, event_type, entity_type, entity_id, severity, payload)
       VALUES ($1::uuid, $2, 'user', $1::text, 'info', $3)`,
      [userId, eventType, payloadJson]
    );
  }

  async ensureOrganization(userId: string, name: string): Promise<{ id: string; role: string }> {
    const existing = await query<{ id: string; role: string }>(
      `SELECT o.id, COALESCE(m.role, 'owner') AS role
       FROM users u
       LEFT JOIN organizations o ON o.id = u.active_organization_id
       LEFT JOIN organization_memberships m
         ON m.organization_id = o.id AND m.user_id = u.id AND m.status = 'active'
       WHERE u.id = $1`,
      [userId],
    );
    if (existing.rows[0]?.id) {
      return { id: existing.rows[0].id, role: existing.rows[0].role };
    }

    const slug = `workspace-${userId.replace(/-/g, '')}`;
    const created = await query<{ id: string }>(
      `INSERT INTO organizations (name, slug, owner_user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [name.trim() || 'Workspace', slug, userId],
    );
    const organizationId = created.rows[0].id;
    await query(
      `INSERT INTO organization_memberships (organization_id, user_id, role, status, joined_at)
       VALUES ($1, $2, 'owner', 'active', NOW())
       ON CONFLICT (organization_id, user_id) DO NOTHING`,
      [organizationId, userId],
    );
    await query('UPDATE users SET active_organization_id = $1 WHERE id = $2', [organizationId, userId]);
    return { id: organizationId, role: 'owner' };
  }
}
