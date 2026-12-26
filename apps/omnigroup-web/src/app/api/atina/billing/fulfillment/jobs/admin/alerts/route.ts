import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession, isAdminRole } from '@/lib/auth-session';

export async function GET() {
  const session = await getServerSession();
  if (!session || session.demo || !isAdminRole(session.user.role)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const r = await fetchAtinaForBff<{ failed: number; stuck: number; pendingReview: number; needsAttention: number }>(
    '/api/v1/billing/fulfillment/jobs/admin/alerts',
    session,
  );
  if (!r.ok) {
    return clientSafeBffError('fulfillment_admin_alerts_failed', r.message, r.status || 502);
  }
  return NextResponse.json({ ok: true, data: r.data });
}
