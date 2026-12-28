import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession, isAdminRole } from '@/lib/auth-session';

async function adminSession() {
  const session = await getServerSession();
  if (!session || session.demo) {
    return { error: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 }) };
  }
  if (!isAdminRole(session.user.role)) {
    return { error: NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 }) };
  }
  return { session };
}

/** PayPal billing plans already created for the current PayPal mode. */
export async function GET() {
  const { session, error } = await adminSession();
  if (error) return error;
  const r = await fetchAtinaForBff<unknown[]>('/api/v1/payments/admin/paypal/plans', session, { method: 'GET' });
  if (!r.ok) return clientSafeBffError('paypal_plans_failed', r.message, r.status || 502);
  return NextResponse.json({ ok: true, data: r.data ?? [] });
}

/** Create the PayPal product and plan for every list price now (otherwise created on the first checkout). */
export async function POST() {
  const { session, error } = await adminSession();
  if (error) return error;
  const r = await fetchAtinaForBff<unknown>('/api/v1/payments/admin/paypal/plans/sync', session, {
    method: 'POST',
    body: JSON.stringify({}),
    timeoutMs: 60_000,
  });
  if (!r.ok) return clientSafeBffError('paypal_plans_sync_failed', r.message, r.status || 502);
  return NextResponse.json({ ok: true, data: r.data });
}
