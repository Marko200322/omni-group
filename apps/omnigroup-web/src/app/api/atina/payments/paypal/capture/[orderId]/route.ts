import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import { checkoutUpstreamError } from '@/lib/checkout-upstream-error';

type Params = { params: Promise<{ orderId: string }> };

export async function POST(_req: Request, props: Params) {
  const params = await props.params;
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  const orderId = params.orderId?.trim();
  if (!orderId || !/^[A-Za-z0-9_-]{2,120}$/.test(orderId)) {
    return NextResponse.json({ ok: false, error: 'invalid_order' }, { status: 400 });
  }

  const r = await fetchAtinaForBff<unknown>(`/api/v1/payments/paypal/capture/${encodeURIComponent(orderId)}`, session, {
    method: 'POST',
  });

  if (!r.ok) {
    return checkoutUpstreamError('paypal_capture_failed', r);
  }

  return NextResponse.json({ ok: true, data: r.data });
}
