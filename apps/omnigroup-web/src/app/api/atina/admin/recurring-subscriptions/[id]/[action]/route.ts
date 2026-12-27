import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession, isAdminRole } from '@/lib/auth-session';
import { isUuid } from '@/lib/recurring-billing';

type Params = { params: Promise<{ id: string; action: string }> };

/** Admin: `sync` (re-read from PayPal, record missed payments) or `cancel` (stop renewal). */
export async function POST(_req: Request, props: Params) {
  const params = await props.params;
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  if (!isAdminRole(session.user.role)) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  if (!isUuid(params.id) || (params.action !== 'sync' && params.action !== 'cancel')) {
    return NextResponse.json({ ok: false, error: 'invalid_request' }, { status: 400 });
  }
  const r = await fetchAtinaForBff<unknown>(
    `/api/v1/payments/admin/subscriptions/${encodeURIComponent(params.id)}/${params.action}`,
    session,
    { method: 'POST', body: JSON.stringify({}) },
  );
  if (!r.ok) {
    return clientSafeBffError(`subscription_${params.action}_failed`, r.message, r.status || 502);
  }
  return NextResponse.json({ ok: true, data: r.data });
}
