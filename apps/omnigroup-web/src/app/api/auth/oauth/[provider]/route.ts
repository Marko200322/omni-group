import { NextResponse } from 'next/server';
import { safeInternalPath } from '@/lib/safe-internal-path';
import {
  OAUTH_NEXT_COOKIE,
  OAUTH_STATE_COOKIE,
  getOAuthProvider,
  hashOAuthState,
  newOAuthState,
  oauthCallbackUrl,
  publicSiteOrigin,
  type OAuthProviderId,
} from '@/lib/oauth-providers';

function isProvider(value: string): value is OAuthProviderId {
  return value === 'google' || value === 'github';
}

export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider: raw } = await ctx.params;
  if (!isProvider(raw)) {
    return NextResponse.json({ ok: false, error: 'unknown_provider' }, { status: 404 });
  }
  const provider = getOAuthProvider(raw);
  if (!provider) {
    return NextResponse.redirect(new URL(`/login?oauth=not_configured&provider=${raw}`, publicSiteOrigin(req.url)));
  }

  const url = new URL(req.url);
  const next = safeInternalPath(url.searchParams.get('next'));
  const origin = publicSiteOrigin(req.url);
  const state = newOAuthState();
  const redirectUri = oauthCallbackUrl(origin, raw);

  const authorize = new URL(provider.authorizeUrl);
  authorize.searchParams.set('client_id', provider.clientId);
  authorize.searchParams.set('redirect_uri', redirectUri);
  authorize.searchParams.set('response_type', 'code');
  authorize.searchParams.set('scope', provider.scopes.join(' '));
  authorize.searchParams.set('state', state);
  if (raw === 'google') {
    authorize.searchParams.set('access_type', 'online');
    authorize.searchParams.set('prompt', 'select_account');
  }

  const res = NextResponse.redirect(authorize.toString());
  const secure = process.env.NODE_ENV === 'production';
  res.cookies.set(OAUTH_STATE_COOKIE, hashOAuthState(state), {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: 600,
  });
  if (next) {
    res.cookies.set(OAUTH_NEXT_COOKIE, next, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: 600,
    });
  } else {
    res.cookies.set(OAUTH_NEXT_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 0 });
  }
  return res;
}
