import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import { denyUnlessBillingManage } from '@/lib/checkout-permission';
import { isUuid } from '@/lib/recurring-billing';

type Params = { params: Promise<{ id: string }> };

/** Stops automatic renewal; the paid period stays active. */
export async function POST(_req: Request, props: Params) {
  const params = await props.params;
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const forbidden = denyUnlessBillingManage(session);
  if (forbidden) return forbidden;
  if (!isUuid(params.id)) {
    return NextResponse.json({ ok: false, error: 'invalid_subscription' }, { status: 400 });
  }
  const r = await fetchAtinaForBff<unknown>(`/api/v1/payments/subscriptions/${encodeURIComponent(params.id)}/cancel`, session, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  if (!r.ok) {
    return clientSafeBffError('subscription_cancel_failed', r.message, r.status || 502);
  }
  return NextResponse.json({ ok: true, data: r.data });
}
