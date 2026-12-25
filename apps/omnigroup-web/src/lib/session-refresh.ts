/**
 * Silent access-token refresh shared by Edge middleware and Node BFF routes. No Next.js imports so
 * it runs in both runtimes (and in plain-node tests).
 *
 * Atina rotates the refresh token on every use and treats a replay after its grace window as theft,
 * so concurrent refreshes of one token in this process must share one upstream call.
 */

/** Refresh this long before the access token expires, so a page render never starts with a dead token. */
export const REFRESH_AHEAD_SECONDS = 120;
const RESULT_CACHE_MS = 20_000;

export type RefreshableSession = {
  demo: boolean;
  accessToken?: string;
  refreshToken?: string;
  rememberMe?: boolean;
  exp: number;
  user?: { mfaEnrollmentRequired?: boolean };
};

export type RefreshOutcome<S extends RefreshableSession> =
  | { status: 'refreshed'; session: S }
  /** Another request rotated this token first; the browser gets the new cookie from that response. */
  | { status: 'superseded' }
  /** Refresh token revoked or expired: the session is over. */
  | { status: 'invalid' }
  /** Atina unreachable or 5xx: keep the current session and try again later. */
  | { status: 'unavailable' };

export type RefreshTransport = (refreshToken: string) => Promise<{
  status: number;
  accessToken?: string;
  refreshToken?: string;
  code?: string;
  /** Atina still requires this admin to enroll a second factor. */
  twoFactorEnrollmentRequired?: boolean;
}>;

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const REMEMBER_ME_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function decodeBase64Url(segment: string): string {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return atob(padded + '='.repeat(padLen));
}

function jwtTimes(token: string | undefined | null): { exp: number; iat: number | null } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(decodeBase64Url(parts[1])) as { exp?: unknown; iat?: unknown };
    if (typeof payload.exp !== 'number') return null;
    return { exp: payload.exp, iat: typeof payload.iat === 'number' ? payload.iat : null };
  } catch {
    return null;
  }
}

/** `exp` (seconds) from a JWT without verifying it; null when the token is not a readable JWT. */
export function jwtExpiry(token: string | undefined | null): number | null {
  return jwtTimes(token)?.exp ?? null;
}

export function accessTokenNeedsRefresh(
  session: RefreshableSession,
  nowMs = Date.now(),
  aheadSeconds = REFRESH_AHEAD_SECONDS,
): boolean {
  if (session.demo || !session.refreshToken) return false;
  if (!session.accessToken) return true;
  const times = jwtTimes(session.accessToken);
  if (!times) return false;
  // Short-lived tokens would otherwise be refreshed on every request.
  const ahead = times.iat != null ? Math.min(aheadSeconds, Math.floor((times.exp - times.iat) / 4)) : aheadSeconds;
  return times.exp * 1000 - nowMs <= ahead * 1000;
}

type Entry<S extends RefreshableSession> = {
  promise: Promise<RefreshOutcome<S>>;
  settledAt?: number;
};

const inflight = new Map<string, Entry<RefreshableSession>>();

function prune(nowMs: number): void {
  inflight.forEach((entry, key) => {
    if (entry.settledAt != null && nowMs - entry.settledAt > RESULT_CACHE_MS) inflight.delete(key);
  });
}

/**
 * Refresh once per refresh token: parallel callers share the call, and callers that arrive shortly
 * after (other tabs still holding the old cookie) get the same new tokens instead of a replay.
 */
export function refreshSessionOnce<S extends RefreshableSession>(
  session: S,
  transport: RefreshTransport,
  nowMs = Date.now(),
): Promise<RefreshOutcome<S>> {
  const token = session.refreshToken;
  if (session.demo || !token) return Promise.resolve({ status: 'invalid' });
  prune(nowMs);

  const existing = inflight.get(token) as Entry<S> | undefined;
  if (existing) {
    return existing.promise.then((outcome) =>
      outcome.status === 'refreshed' ? { status: 'refreshed', session: adoptRefresh(session, outcome.session) } : outcome,
    );
  }

  const entry: Entry<S> = {
    promise: (async (): Promise<RefreshOutcome<S>> => {
      let r: Awaited<ReturnType<RefreshTransport>>;
      try {
        r = await transport(token);
      } catch {
        return { status: 'unavailable' };
      }
      if (r.status >= 200 && r.status < 300 && r.accessToken && r.refreshToken) {
        const ttl = session.rememberMe ? REMEMBER_ME_SESSION_TTL_MS : SESSION_TTL_MS;
        const next: S = {
          ...session,
          accessToken: r.accessToken,
          refreshToken: r.refreshToken,
          exp: Math.max(session.exp, Date.now() + ttl),
        };
        if (session.user) next.user = withEnrollmentFlag(session.user, r.twoFactorEnrollmentRequired === true);
        return { status: 'refreshed', session: next };
      }
      if (r.status === 401 && r.code === 'REFRESH_TOKEN_SUPERSEDED') return { status: 'superseded' };
      if (r.status === 400 || r.status === 401 || r.status === 403) return { status: 'invalid' };
      return { status: 'unavailable' };
    })(),
  };
  entry.promise.then(
    (outcome) => {
      if (outcome.status === 'unavailable') inflight.delete(token);
      else entry.settledAt = Date.now();
    },
    () => inflight.delete(token),
  );
  inflight.set(token, entry as Entry<RefreshableSession>);
  return entry.promise;
}

/** Applies another caller's refresh result to this caller's session object. */
function adoptRefresh<S extends RefreshableSession>(session: S, refreshed: S): S {
  const next: S = { ...session, accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken, exp: refreshed.exp };
  if (session.user) next.user = withEnrollmentFlag(session.user, refreshed.user?.mfaEnrollmentRequired === true);
  return next;
}

function withEnrollmentFlag<U extends { mfaEnrollmentRequired?: boolean }>(user: U, required: boolean): U {
  const next = { ...user };
  if (required) next.mfaEnrollmentRequired = true;
  else delete next.mfaEnrollmentRequired;
  return next;
}

/** Test hook. */
export function resetRefreshCache(): void {
  inflight.clear();
}

/** Upstream call to Atina's refresh endpoint, shared by both runtimes. */
export function atinaRefreshTransport(
  apiBase: string,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 8000,
): RefreshTransport {
  return async (refreshToken) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${apiBase}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...extraHeaders },
        body: JSON.stringify({ refreshToken }),
        cache: 'no-store',
        signal: controller.signal,
      });
      let body: {
        data?: { accessToken?: string; refreshToken?: string; twoFactorEnrollmentRequired?: boolean };
        error?: { code?: string };
      } | null = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      return {
        status: res.status,
        accessToken: body?.data?.accessToken,
        refreshToken: body?.data?.refreshToken,
        code: body?.error?.code,
        twoFactorEnrollmentRequired: body?.data?.twoFactorEnrollmentRequired === true,
      };
    } finally {
      clearTimeout(timer);
    }
  };
}
