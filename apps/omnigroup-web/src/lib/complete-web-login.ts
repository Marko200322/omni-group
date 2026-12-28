import { buildAuthSession, isAdminRole, setSessionCookie, type AuthSession } from '@/lib/auth-session';
import type { AtinaLoginResult } from '@/lib/atina-auth';

export const TWO_FACTOR_SETUP_PATH = '/two-factor-setup';

export async function completeWebLogin(
  result: AtinaLoginResult,
  rememberMe?: boolean,
): Promise<{ session: AuthSession; redirectTo: string }> {
  const session = buildAuthSession({
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    rememberMe,
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      role: result.user.role,
      organizationId: result.user.organizationId,
      orgRole: result.user.orgRole,
      ...(result.user.twoFactorEnrollmentRequired ? { mfaEnrollmentRequired: true } : {}),
    },
  });
  await setSessionCookie(session);
  const home = isAdminRole(session.user.role) ? '/admin' : '/dashboard';
  return {
    session,
    redirectTo: session.user.mfaEnrollmentRequired ? TWO_FACTOR_SETUP_PATH : home,
  };
}
