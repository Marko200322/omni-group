import { NextResponse } from 'next/server';
import { atinaIsRefreshSessionActive } from '@/lib/atina-auth';
import { clearSessionCookie, getServerSession } from '@/lib/auth-session';

/**
 * Used by Edge middleware to confirm a sealed og_session was not logged out.
 * Demo sessions skip Atina; real sessions require an unrevoked refresh token.
 */
export async function GET() {
  const session = await getServerSession({ skipRevocationCheck: true });
  if (!session) {
    return NextResponse.json({ ok: false, active: false }, { status: 401 });
  }
  if (session.demo) {
    return NextResponse.json({ ok: true, active: true, demo: true });
  }
  if (!session.refreshToken) {
    await clearSessionCookie();
    return NextResponse.json({ ok: false, active: false, reason: 'missing_refresh' }, { status: 401 });
  }
  const active = await atinaIsRefreshSessionActive(session.refreshToken);
  if (!active) {
    await clearSessionCookie();
    return NextResponse.json({ ok: false, active: false, reason: 'revoked' }, { status: 401 });
  }
  return NextResponse.json({ ok: true, active: true });
}
