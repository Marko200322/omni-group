import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession, isAdminRole } from '@/lib/auth-session';
import type { AdminRecurringSubscription } from '@/lib/recurring-billing';

const STATUSES = new Set(['approval_pending', 'active', 'suspended', 'cancelled', 'expired', 'failed']);

export async function GET(req: Request) {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  if (!isAdminRole(session.user.role)) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  const url = new URL(req.url);
  const params = new URLSearchParams({
    page: url.searchParams.get('page') ?? '1',
    limit: url.searchParams.get('limit') ?? '20',
  });
  const status = url.searchParams.get('status') ?? '';
  if (STATUSES.has(status)) params.set('status', status);
  const r = await fetchAtinaForBff<AdminRecurringSubscription[]>(`/api/v1/payments/admin/subscriptions?${params.toString()}`, session, {
    method: 'GET',
  });
  if (!r.ok) {
    return clientSafeBffError('subscriptions_failed', r.message, r.status || 502);
  }
  return NextResponse.json({ ok: true, data: r.data ?? [], meta: r.meta ?? null });
}
