import { createHash } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../../config';
import { AuthenticationError, AuthorizationError } from '../../utils/errors';
import { headerFirst } from '../../utils/http-headers';
import { query } from '../../database/connection';
import {
  hasOrgPermission,
  isPlatformAdminRole,
  type OrgPermission,
} from '../../modules/auth/lib/org-permissions';

export interface JwtPayload {
  userId: string;
  email: string;
  role: string;
  planSlug?: string;
  organizationId?: string;
  orgRole?: string;
  authType?: 'jwt' | 'api_key';
  apiKeyPermissions?: string[];
  /** Set when the login that issued this token passed a second factor. */
  mfa?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = headerFirst(req.headers.authorization);
  const apiKey = headerFirst(req.headers['x-api-key']);

  if (apiKey) {
    // Handle API key authentication
    authenticateApiKey(apiKey, req, next);
    return;
  }

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AuthenticationError('No authentication token provided');
  }

  const token = authHeader.split(' ')[1];

  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, config.jwt.secret) as JwtPayload;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new AuthenticationError('Token has expired');
    }
    throw new AuthenticationError('Invalid authentication token');
  }
  if (adminNeedsSecondFactor(payload) && !isTwoFactorEnrollmentPath(req)) {
    throw new AuthorizationError(
      'Administrator accounts must sign in with two-factor authentication',
      'MFA_REQUIRED',
    );
  }
  req.user = { ...payload, authType: 'jwt' };
  next();
}

/** Admin password-only sessions may only reach what they need to enroll a second factor. */
const TWO_FACTOR_ENROLLMENT_PATH = /\/auth\/(me|2fa\/(status|setup|confirm))\/?$/;

function isTwoFactorEnrollmentPath(req: Request): boolean {
  const path = String(req.originalUrl || req.url || '').split('?')[0];
  return TWO_FACTOR_ENROLLMENT_PATH.test(path);
}

export function adminNeedsSecondFactor(payload: Pick<JwtPayload, 'role' | 'mfa'>): boolean {
  return config.security.adminRequireTwoFactor && isPlatformAdminRole(payload.role) && payload.mfa !== true;
}

async function authenticateApiKey(
  rawKey: string,
  req: Request,
  next: NextFunction
): Promise<void> {
  try {
    const keyHash = createHash('sha256').update(rawKey).digest('hex');

    const { rows } = await query<{
      user_id: string;
      permissions: string[];
      is_active: boolean;
      expires_at: Date | null;
      email: string;
      role: string;
      active_organization_id: string | null;
    }>(
      `SELECT ak.user_id, ak.permissions, ak.is_active, ak.expires_at,
              u.email, u.role, u.active_organization_id
       FROM api_keys ak
       JOIN users u ON ak.user_id = u.id
       WHERE ak.key_hash = $1`,
      [keyHash]
    );

    if (!rows.length || !rows[0].is_active) {
      throw new AuthenticationError('Invalid or inactive API key');
    }

    const key = rows[0];
    if (key.expires_at && new Date(key.expires_at) < new Date()) {
      throw new AuthenticationError('API key has expired');
    }

    const permissions = Array.isArray(key.permissions) && key.permissions.length
      ? key.permissions
      : ['read'];
    const readRequest = ['GET', 'HEAD', 'OPTIONS'].includes(req.method || 'GET');
    const permitted = permissions.includes('admin')
      || (readRequest
        ? permissions.includes('read') || permissions.includes('write')
        : permissions.includes('write'));
    if (!permitted) {
      throw new AuthorizationError(
        readRequest ? 'API key requires read permission' : 'API key requires write permission'
      );
    }

    // Update last used
    await query('UPDATE api_keys SET last_used_at = NOW() WHERE key_hash = $1', [keyHash]);

    // Least privilege: use real org membership role — never invent owner.
    let orgRole = 'member';
    const organizationId = key.active_organization_id ?? undefined;
    if (organizationId) {
      const membership = await query<{ role: string }>(
        `SELECT role FROM organization_memberships
         WHERE organization_id = $1 AND user_id = $2 AND status = 'active'
         LIMIT 1`,
        [organizationId, key.user_id],
      );
      if (membership.rows[0]?.role) {
        orgRole = membership.rows[0].role;
      }
    }
    // Key-level "admin" may elevate orgRole only when membership is already admin/owner.
    if (permissions.includes('admin') && (orgRole === 'owner' || orgRole === 'admin')) {
      /* keep membership role */
    } else if (permissions.includes('admin') && !isPlatformAdminRole(key.role)) {
      // Service keys with admin scope but no membership → operator, not owner.
      orgRole = orgRole === 'member' ? 'operator' : orgRole;
    }

    req.user = {
      userId: key.user_id,
      email: key.email,
      role: key.role,
      organizationId,
      orgRole,
      authType: 'api_key',
      apiKeyPermissions: permissions,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw new AuthenticationError();
    if (!roles.includes(req.user.role)) {
      throw new AuthorizationError('Insufficient permissions');
    }
    next();
  };
}

/** Admin gate — same platform roles as web `isAdminRole` (admin|superadmin|owner|operator). */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) throw new AuthenticationError();
  if (!isPlatformAdminRole(req.user.role)) {
    throw new AuthorizationError('Insufficient permissions');
  }
  next();
}

export function requirePermission(...permissions: OrgPermission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw new AuthenticationError();
    const allowed = permissions.every((permission) =>
      hasOrgPermission({
        permission,
        orgRole: req.user!.orgRole,
        platformRole: req.user!.role,
      }),
    );
    if (!allowed) {
      throw new AuthorizationError('Insufficient workspace permissions');
    }
    next();
  };
}
