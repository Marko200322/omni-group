import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  SESSION_COOKIE,
  openSession,
  isAdminRole,
  sealSession,
  sessionCookieOptions,
  type AuthSession,
} from '@/lib/auth-session';
import { CSRF_COOKIE, CSRF_EXEMPT_PATHS, csrfValid, newCsrfToken } from '@/lib/bff-csrf';
import { checkRateLimit, clientIpFromRequest } from '@/lib/bff-rate-limit';
import { resolveAtinaApiBase } from '@/lib/atina-api-base';
import { clientIpForwardHeadersFrom } from '@/lib/client-ip';
import { accessTokenNeedsRefresh, atinaRefreshTransport, refreshSessionOnce } from '@/lib/session-refresh';

const PROTECTED_PREFIXES = ['/dashboard', '/admin', '/dev', '/two-factor-setup'];
const TWO_FACTOR_SETUP_PATH = '/two-factor-setup';
const AUTH_RATE_LIMIT_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/login/2fa',
  '/api/auth/register',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
]);
const CONTACT_RATE_LIMIT_PATH = '/api/contact';

function sameOrigin(req: NextRequest): boolean {
  const host = req.headers.get('host');
  if (!host) return process.env.NODE_ENV !== 'production';
  const origin = req.headers.get('origin');
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  const referer = req.headers.get('referer');
  if (referer) {
    try {
      return new URL(referer).host === host;
    } catch {
      return false;
    }
  }
  return process.env.NODE_ENV !== 'production';
}

/** Auth routes manage the session themselves; refreshing in front of them would race logout/login. */
function skipsSilentRefresh(pathname: string): boolean {
  return pathname.startsWith('/api/auth/') && !pathname.startsWith('/api/auth/2fa');
}

function replaceCookie(header: string | null, name: string, value: string): string {
  const parts = (header ?? '')
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p && !p.startsWith(`${name}=`));
  parts.push(`${name}=${value}`);
  return parts.join('; ');
}

type SilentRefresh = {
  session: AuthSession | null;
  /** New sealed cookie value when the tokens were rotated during this request. */
  sealed?: string;
  /** Atina rejected the refresh token: the session is over. */
  ended?: boolean;
};

async function silentRefresh(req: NextRequest, pathname: string): Promise<SilentRefresh> {
  const session = await openSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session || session.demo || skipsSilentRefresh(pathname) || !accessTokenNeedsRefresh(session)) {
    return { session };
  }
  const outcome = await refreshSessionOnce(
    session,
    atinaRefreshTransport(resolveAtinaApiBase(), clientIpForwardHeadersFrom(req.headers.get('x-forwarded-for'))),
  );
  if (outcome.status === 'refreshed') {
    return { session: outcome.session, sealed: await sealSession(outcome.session) };
  }
  if (outcome.status === 'invalid') return { session: null, ended: true };
  return { session };
}

function forwardSession(req: NextRequest, refresh: SilentRefresh): NextResponse {
  if (!refresh.sealed) return NextResponse.next();
  const headers = new Headers(req.headers);
  headers.set('cookie', replaceCookie(req.headers.get('cookie'), SESSION_COOKIE, refresh.sealed));
  return NextResponse.next({ request: { headers } });
}

function withSessionCookie(res: NextResponse, refresh: SilentRefresh): NextResponse {
  if (refresh.sealed && refresh.session) {
    res.cookies.set(SESSION_COOKIE, refresh.sealed, sessionCookieOptions(refresh.session));
  } else if (refresh.ended) {
    res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0, sameSite: 'lax' });
  }
  return res;
}

function attachCsrfCookie(res: NextResponse, req: NextRequest): NextResponse {
  if (!req.cookies.get(CSRF_COOKIE)?.value) {
    res.cookies.set(CSRF_COOKIE, newCsrfToken(), {
      path: '/',
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      httpOnly: false,
    });
  }
  return res;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname === '/api/atina/billing/quote' || pathname === '/api/atina/billing/quotes') {
    const ip = clientIpFromRequest(req);
    const max = Math.max(30, Number(process.env.BFF_QUOTE_RATE_LIMIT_MAX || 60) || 60);
    const rl = checkRateLimit(`quote:${ip}`, max, 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: 'rate_limited', retryAfterSec: rl.retryAfterSec },
        { status: 429 },
      );
    }
  }

  if (pathname.startsWith('/api/') && req.method !== 'GET' && req.method !== 'HEAD') {
    if (AUTH_RATE_LIMIT_PATHS.has(pathname)) {
      const ip = clientIpFromRequest(req);
      const max = Math.max(20, Number(process.env.BFF_AUTH_RATE_LIMIT_MAX || 20) || 20);
      const rl = checkRateLimit(`auth:${pathname}:${ip}`, max, 15 * 60 * 1000);
      if (!rl.allowed) {
        return NextResponse.json(
          { ok: false, error: 'rate_limited', retryAfterSec: rl.retryAfterSec },
          { status: 429 },
        );
      }
    }

    if (pathname === CONTACT_RATE_LIMIT_PATH) {
      const ip = clientIpFromRequest(req);
      const max = Math.max(5, Number(process.env.BFF_CONTACT_RATE_LIMIT_MAX || 5) || 5);
      const rl = checkRateLimit(`contact:${ip}`, max, 60 * 60 * 1000);
      if (!rl.allowed) {
        return NextResponse.json(
          { ok: false, error: 'rate_limited', retryAfterSec: rl.retryAfterSec },
          { status: 429 },
        );
      }
    }

    if (!CSRF_EXEMPT_PATHS.has(pathname)) {
      const cookie = req.cookies.get(CSRF_COOKIE)?.value;
      const header = req.headers.get('x-csrf-token');
      if (!csrfValid(cookie, header) && !sameOrigin(req)) {
        return NextResponse.json({ ok: false, error: 'csrf_invalid' }, { status: 403 });
      }
    }
  }

  const isProtected = PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  const refresh =
    isProtected || pathname.startsWith('/api/') ? await silentRefresh(req, pathname) : { session: null };
  const finish = (res: NextResponse) => attachCsrfCookie(withSessionCookie(res, refresh), req);

  if (!isProtected) {
    return finish(forwardSession(req, refresh));
  }

  const toLogin = () => {
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('next', pathname + req.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  };

  const session = refresh.session;
  if (!session) {
    return finish(toLogin());
  }

  // After logout Atina revokes the refresh token; reject stolen sealed cookies.
  if (!session.demo) {
    try {
      const cookieHeader = refresh.sealed
        ? replaceCookie(req.headers.get('cookie'), SESSION_COOKIE, refresh.sealed)
        : req.headers.get('cookie') || '';
      const activeRes = await fetch(new URL('/api/auth/session-active', req.url), {
        method: 'GET',
        headers: { cookie: cookieHeader },
        cache: 'no-store',
      });
      if (!activeRes.ok) {
        return attachCsrfCookie(withSessionCookie(toLogin(), { session: null, ended: true }), req);
      }
    } catch {
      // Soft availability if the probe fails — sealed cookie still required above.
    }
  }

  if (pathname.startsWith('/admin') || pathname.startsWith('/dev')) {
    if (session.demo && process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_AUTH !== 'true') {
      return finish(toLogin());
    }
    if (!isAdminRole(session.user.role)) {
      const dashUrl = req.nextUrl.clone();
      dashUrl.pathname = '/dashboard';
      dashUrl.search = '';
      return finish(NextResponse.redirect(dashUrl));
    }
    if (session.user.mfaEnrollmentRequired) {
      const setupUrl = req.nextUrl.clone();
      setupUrl.pathname = TWO_FACTOR_SETUP_PATH;
      setupUrl.search = '';
      return finish(NextResponse.redirect(setupUrl));
    }
  }

  return finish(forwardSession(req, refresh));
}

export const config = {
  matcher: [
    '/dashboard',
    '/dashboard/:path*',
    '/admin',
    '/admin/:path*',
    '/dev',
    '/dev/:path*',
    '/two-factor-setup',
    '/api/:path*',
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
  ],
};
