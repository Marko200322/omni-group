import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { atinaOAuthLogin, isAtinaTwoFactorChallenge } from '@/lib/atina-auth';
import { completeWebLogin } from '@/lib/complete-web-login';
import { safeInternalPath } from '@/lib/safe-internal-path';
import {
  OAUTH_2FA_COOKIE,
  OAUTH_NEXT_COOKIE,
  OAUTH_STATE_COOKIE,
  exchangeOAuthCode,
  getOAuthProvider,
  hashOAuthState,
  oauthCallbackUrl,
  publicSiteOrigin,
  type OAuthProviderId,
} from '@/lib/oauth-providers';

function isProvider(value: string): value is OAuthProviderId {
  return value === 'google' || value === 'github';
}

function loginErrorRedirect(origin: string, code: string, provider: string): NextResponse {
  const dest = new URL('/login', origin);
  dest.searchParams.set('oauth', code);
  dest.searchParams.set('provider', provider);
  const res = NextResponse.redirect(dest);
  clearOAuthCookies(res);
  return res;
}

function clearOAuthCookies(res: NextResponse): void {
  const secure = process.env.NODE_ENV === 'production';
  res.cookies.set(OAUTH_STATE_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 0 });
  res.cookies.set(OAUTH_NEXT_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 0 });
}

function setTwoFactorChallengeCookie(res: NextResponse, challengeToken: string): void {
  const secure = process.env.NODE_ENV === 'production';
  res.cookies.set(OAUTH_2FA_COOKIE, challengeToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: 300,
  });
}

export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider: raw } = await ctx.params;
  const origin = publicSiteOrigin(req.url);
  if (!isProvider(raw)) {
    return loginErrorRedirect(origin, 'unknown_provider', raw);
  }

  const url = new URL(req.url);
  const errParam = url.searchParams.get('error');
  if (errParam) {
    return loginErrorRedirect(origin, 'provider_denied', raw);
  }

  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  if (!code || !state) {
    return loginErrorRedirect(origin, 'missing_code', raw);
  }

  const jar = await cookies();
  const expectedHash = jar.get(OAUTH_STATE_COOKIE)?.value || '';
  if (!expectedHash || hashOAuthState(state) !== expectedHash) {
    return loginErrorRedirect(origin, 'invalid_state', raw);
  }

  const provider = getOAuthProvider(raw);
  if (!provider) {
    return loginErrorRedirect(origin, 'not_configured', raw);
  }

  const redirectUri = oauthCallbackUrl(origin, raw);
  let identity;
  try {
    identity = await exchangeOAuthCode(provider, code, redirectUri);
  } catch {
    return loginErrorRedirect(origin, 'exchange_failed', raw);
  }

  if (!identity.emailVerified && raw === 'google') {
    return loginErrorRedirect(origin, 'email_unverified', raw);
  }

  let loginResult;
  try {
    loginResult = await atinaOAuthLogin(identity);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('oauth_bridge_not_configured')) {
      return loginErrorRedirect(origin, 'bridge_not_configured', raw);
    }
    return loginErrorRedirect(origin, 'login_failed', raw);
  }

  if (isAtinaTwoFactorChallenge(loginResult)) {
    const dest = new URL('/login', origin);
    dest.searchParams.set('oauth', '2fa_required');
    const next = safeInternalPath(jar.get(OAUTH_NEXT_COOKIE)?.value);
    if (next) dest.searchParams.set('next', next);
    const res = NextResponse.redirect(dest);
    clearOAuthCookies(res);
    setTwoFactorChallengeCookie(res, loginResult.challengeToken);
    return res;
  }

  try {
    const { redirectTo } = await completeWebLogin(loginResult, false);
    const next = safeInternalPath(jar.get(OAUTH_NEXT_COOKIE)?.value);
    const res = NextResponse.redirect(new URL(next || redirectTo, origin));
    clearOAuthCookies(res);
    return res;
  } catch {
    return loginErrorRedirect(origin, 'session_error', raw);
  }
}
