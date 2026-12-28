import { createHash, randomBytes } from 'crypto';

export type OAuthProviderId = 'google' | 'github';

export type OAuthProviderConfig = {
  id: OAuthProviderId;
  label: string;
  clientId: string;
  clientSecret: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
};

export const OAUTH_STATE_COOKIE = 'og_oauth_state';
export const OAUTH_NEXT_COOKIE = 'og_oauth_next';
/** Short-lived client-readable challenge after OAuth when 2FA is enabled. */
export const OAUTH_2FA_COOKIE = 'og_oauth_2fa';

function trim(value: string | undefined): string {
  return (value || '').trim();
}

export function getOAuthProvider(id: OAuthProviderId): OAuthProviderConfig | null {
  if (id === 'google') {
    const clientId = trim(process.env.GOOGLE_OAUTH_CLIENT_ID);
    const clientSecret = trim(process.env.GOOGLE_OAUTH_CLIENT_SECRET);
    if (!clientId || !clientSecret) return null;
    return {
      id: 'google',
      label: 'Google',
      clientId,
      clientSecret,
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scopes: ['openid', 'email', 'profile'],
    };
  }
  const clientId = trim(process.env.GITHUB_OAUTH_CLIENT_ID);
  const clientSecret = trim(process.env.GITHUB_OAUTH_CLIENT_SECRET);
  if (!clientId || !clientSecret) return null;
  return {
    id: 'github',
    label: 'GitHub',
    clientId,
    clientSecret,
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scopes: ['read:user', 'user:email'],
  };
}

export function listConfiguredOAuthProviders(): Array<{ id: OAuthProviderId; label: string }> {
  const out: Array<{ id: OAuthProviderId; label: string }> = [];
  for (const id of ['google', 'github'] as const) {
    const cfg = getOAuthProvider(id);
    if (cfg) out.push({ id: cfg.id, label: cfg.label });
  }
  return out;
}

export function publicSiteOrigin(reqUrl: string): string {
  const configured = trim(process.env.NEXT_PUBLIC_SITE_URL).replace(/\/$/, '');
  if (configured) return configured;
  const u = new URL(reqUrl);
  return `${u.protocol}//${u.host}`;
}

export function oauthCallbackUrl(origin: string, provider: OAuthProviderId): string {
  return `${origin.replace(/\/$/, '')}/api/auth/oauth/${provider}/callback`;
}

export function newOAuthState(): string {
  return randomBytes(24).toString('hex');
}

export function hashOAuthState(state: string): string {
  return createHash('sha256').update(state).digest('hex');
}

export type OAuthIdentity = {
  provider: OAuthProviderId;
  providerUserId: string;
  email: string;
  name?: string;
  emailVerified: boolean;
};

export async function exchangeOAuthCode(
  provider: OAuthProviderConfig,
  code: string,
  redirectUri: string,
): Promise<OAuthIdentity> {
  if (provider.id === 'google') {
    return exchangeGoogle(provider, code, redirectUri);
  }
  return exchangeGitHub(provider, code, redirectUri);
}

async function exchangeGoogle(
  provider: OAuthProviderConfig,
  code: string,
  redirectUri: string,
): Promise<OAuthIdentity> {
  const body = new URLSearchParams({
    code,
    client_id: provider.clientId,
    client_secret: provider.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  const tokenRes = await fetch(provider.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
    cache: 'no-store',
  });
  const tokenJson = (await tokenRes.json()) as { access_token?: string; error?: string };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error || 'google_token_exchange_failed');
  }
  const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}`, Accept: 'application/json' },
    cache: 'no-store',
  });
  const info = (await infoRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean | string;
    name?: string;
  };
  if (!infoRes.ok || !info.sub || !info.email) {
    throw new Error('google_userinfo_failed');
  }
  return {
    provider: 'google',
    providerUserId: String(info.sub),
    email: String(info.email).toLowerCase().trim(),
    name: info.name?.trim() || undefined,
    emailVerified: info.email_verified === true || info.email_verified === 'true',
  };
}

async function exchangeGitHub(
  provider: OAuthProviderConfig,
  code: string,
  redirectUri: string,
): Promise<OAuthIdentity> {
  const body = new URLSearchParams({
    code,
    client_id: provider.clientId,
    client_secret: provider.clientSecret,
    redirect_uri: redirectUri,
  });
  const tokenRes = await fetch(provider.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
    cache: 'no-store',
  });
  const tokenJson = (await tokenRes.json()) as { access_token?: string; error?: string };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error || 'github_token_exchange_failed');
  }
  const userRes = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${tokenJson.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'OmniGroupTech',
    },
    cache: 'no-store',
  });
  const user = (await userRes.json()) as { id?: number; login?: string; name?: string; email?: string | null };
  if (!userRes.ok || user.id == null) {
    throw new Error('github_user_failed');
  }

  let email = (user.email || '').trim().toLowerCase();
  let emailVerified = Boolean(email);
  if (!email) {
    const emailsRes = await fetch('https://api.github.com/user/emails', {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'OmniGroupTech',
      },
      cache: 'no-store',
    });
    const emails = (await emailsRes.json()) as Array<{
      email?: string;
      primary?: boolean;
      verified?: boolean;
    }>;
    if (!emailsRes.ok || !Array.isArray(emails)) {
      throw new Error('github_email_failed');
    }
    const primary =
      emails.find((e) => e.primary && e.verified && e.email) ||
      emails.find((e) => e.verified && e.email) ||
      emails.find((e) => e.email);
    email = (primary?.email || '').trim().toLowerCase();
    emailVerified = primary?.verified === true;
  }
  if (!email || !email.includes('@')) {
    throw new Error('github_email_missing');
  }

  return {
    provider: 'github',
    providerUserId: String(user.id),
    email,
    name: (user.name || user.login || undefined)?.trim(),
    emailVerified,
  };
}
