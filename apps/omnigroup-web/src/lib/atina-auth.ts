import type { AuthSession } from './auth-session';
import { resolveAtinaApiBase } from './atina-api-base';
import { bffForwardHeaders } from './bff-forward-headers';

const DEFAULT_API_BASE = 'http://127.0.0.1:3000';
const DEFAULT_TIMEOUT_MS = 8000;

export type AtinaLoginUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  planSlug: string | null;
  isEmailVerified: boolean;
  organizationId?: string | null;
  orgRole?: string | null;
};

export type AtinaLoginResult = {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  user: AtinaLoginUser;
};

export type AtinaTwoFactorChallenge = {
  requiresTwoFactor: true;
  challengeToken: string;
};

export type AtinaLoginOutcome = AtinaLoginResult | AtinaTwoFactorChallenge;

export function isAtinaTwoFactorChallenge(
  result: AtinaLoginOutcome,
): result is AtinaTwoFactorChallenge {
  return 'requiresTwoFactor' in result && result.requiresTwoFactor === true;
}

type AtinaEnvelope<T> = {
  success?: boolean;
  data?: T;
  message?: string;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
  error?: { code?: string; message?: string };
};

export type AtinaFetchMeta = NonNullable<AtinaEnvelope<unknown>['meta']>;

function resolveApiBase(): string {
  return resolveAtinaApiBase(DEFAULT_API_BASE);
}

async function fetchAtina<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<{ ok: boolean; status: number; data: T | null; meta?: AtinaFetchMeta; message?: string }> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${resolveApiBase()}${path}`, {
      ...rest,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...bffForwardHeaders(),
        ...(rest.headers ?? {}),
      },
      cache: 'no-store',
    });
    let body: AtinaEnvelope<T> | null = null;
    try {
      body = (await res.json()) as AtinaEnvelope<T>;
    } catch {
      body = null;
    }
    const data = body?.data ?? null;
    const message = body?.error?.message ?? body?.message;
    return {
      ok: res.ok && body?.success !== false,
      status: res.status,
      data,
      meta: body?.meta,
      message,
    };
  } catch (err) {
    const aborted =
      err instanceof Error &&
      (err.name === 'AbortError' || /aborted|timeout/i.test(err.message));
    return {
      ok: false,
      status: aborted ? 503 : 502,
      data: null,
      message: aborted ? 'atina_unreachable' : 'network_error',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function atinaRegister(input: {
  name: string;
  email: string;
  password: string;
  company?: string;
  timezone?: string;
}): Promise<AtinaLoginResult> {
  const r = await fetchAtina<AtinaLoginResult>('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      password: input.password,
      company: input.company?.trim() || undefined,
      timezone: input.timezone?.trim() || 'UTC',
    }),
  });
  if (!r.ok || !r.data?.accessToken || !r.data.refreshToken || !r.data.user) {
    throw new Error(r.message ?? `register_failed_${r.status}`);
  }
  return r.data;
}

export async function atinaLogin(input: {
  email: string;
  password: string;
  rememberMe?: boolean;
}): Promise<AtinaLoginOutcome> {
  const r = await fetchAtina<AtinaLoginResult & Partial<AtinaTwoFactorChallenge>>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      password: input.password,
      rememberMe: input.rememberMe ?? false,
    }),
  });
  if (r.ok && r.data?.requiresTwoFactor && typeof r.data.challengeToken === 'string') {
    return { requiresTwoFactor: true, challengeToken: r.data.challengeToken };
  }
  if (!r.ok || !r.data?.accessToken || !r.data.refreshToken || !r.data.user) {
    throw new Error(r.message ?? `login_failed_${r.status}`);
  }
  return r.data;
}

export async function atinaCompleteTwoFactorLogin(input: {
  challengeToken: string;
  code: string;
}): Promise<AtinaLoginResult> {
  const r = await fetchAtina<AtinaLoginResult>('/api/v1/auth/login/2fa', {
    method: 'POST',
    body: JSON.stringify({
      challengeToken: input.challengeToken,
      code: input.code,
    }),
  });
  if (!r.ok || !r.data?.accessToken || !r.data.refreshToken || !r.data.user) {
    throw new Error(r.message ?? `login_2fa_failed_${r.status}`);
  }
  return r.data;
}

export async function atinaLogout(refreshToken: string | undefined): Promise<void> {
  if (!refreshToken) return;
  await fetchAtina<null>('/api/v1/auth/logout', {
    method: 'POST',
    body: JSON.stringify({ refreshToken }),
  });
}

/**
 * True when Atina still has an unrevoked refresh token (false after logout).
 * Fail-open on transport/404 so rolling deploys do not lock out all sessions
 * before the new endpoint is live; only an explicit `{ active: false }` revokes.
 */
export async function atinaIsRefreshSessionActive(refreshToken: string | undefined): Promise<boolean> {
  if (!refreshToken) return false;
  try {
    const r = await fetchAtina<{ active?: boolean }>('/api/v1/auth/session-active', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
    if (!r.ok || r.data == null || typeof r.data.active !== 'boolean') {
      return true;
    }
    return r.data.active === true;
  } catch {
    return true;
  }
}

export async function atinaRefreshTokens(
  refreshToken: string,
): Promise<{ accessToken: string; refreshToken: string } | null> {
  const r = await fetchAtina<{ accessToken: string; refreshToken: string; expiresIn?: string }>(
    '/api/v1/auth/refresh',
    {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    },
  );
  if (!r.ok || !r.data?.accessToken || !r.data.refreshToken) return null;
  return { accessToken: r.data.accessToken, refreshToken: r.data.refreshToken };
}

export async function atinaOAuthLogin(input: {
  provider: 'google' | 'github';
  providerUserId: string;
  email: string;
  name?: string;
  emailVerified?: boolean;
}): Promise<AtinaLoginOutcome> {
  const bridge =
    (process.env.OAUTH_BRIDGE_SECRET || process.env.ATINA_JWT_SECRET || process.env.JWT_SECRET || '').trim();
  if (!bridge) {
    throw new Error('oauth_bridge_not_configured');
  }
  const r = await fetchAtina<AtinaLoginResult & Partial<AtinaTwoFactorChallenge>>('/api/v1/auth/oauth/login', {
    method: 'POST',
    headers: { 'X-Omni-OAuth-Bridge': bridge },
    body: JSON.stringify({
      provider: input.provider,
      providerUserId: input.providerUserId,
      email: input.email.trim().toLowerCase(),
      name: input.name?.trim() || undefined,
      emailVerified: input.emailVerified !== false,
    }),
  });
  if (r.ok && r.data?.requiresTwoFactor && typeof r.data.challengeToken === 'string') {
    return { requiresTwoFactor: true, challengeToken: r.data.challengeToken };
  }
  if (!r.ok || !r.data?.accessToken || !r.data.refreshToken || !r.data.user) {
    throw new Error(r.message ?? `oauth_login_failed_${r.status}`);
  }
  return r.data;
}

export async function atinaForgotPassword(email: string): Promise<{ message: string; devToken?: string }> {
  const r = await fetchAtina<{ message?: string; _devToken?: string }>('/api/v1/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
  if (!r.ok) {
    throw new Error(r.message ?? `forgot_password_failed_${r.status}`);
  }
  return {
    message: r.data?.message ?? 'If this email exists, a reset link was sent',
    devToken: r.data?._devToken,
  };
}

export async function atinaResetPassword(token: string, password: string): Promise<void> {
  const r = await fetchAtina<null>('/api/v1/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, password }),
  });
  if (!r.ok) {
    throw new Error(r.message ?? `reset_password_failed_${r.status}`);
  }
}

export async function fetchAtinaAuthenticated<T>(
  path: string,
  session: AuthSession,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<{ ok: boolean; status: number; data: T | null; meta?: AtinaFetchMeta; message?: string }> {
  if (session.demo) {
    // Demo sessions are sandboxed and must never reach live backend endpoints.
    return { ok: false, status: 403, data: null, message: 'demo_session' };
  }
  if (!session.accessToken) {
    return { ok: false, status: 401, data: null, message: 'no_access_token' };
  }
  return fetchAtina<T>(path, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${session.accessToken}`,
    },
  });
}
