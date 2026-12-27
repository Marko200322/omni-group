import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import { checkoutUpstreamError } from '@/lib/checkout-upstream-error';
import { isPayPalSubscriptionId } from '@/lib/recurring-billing';

type Params = { params: Promise<{ subscriptionId: string }> };

/** Buyer returned from PayPal: Atina reads the subscription and records payments PayPal already took. */
export async function POST(_req: Request, props: Params) {
  const params = await props.params;
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const subscriptionId = params.subscriptionId?.trim();
  if (!isPayPalSubscriptionId(subscriptionId)) {
    return NextResponse.json({ ok: false, error: 'invalid_subscription' }, { status: 400 });
  }
  const r = await fetchAtinaForBff<unknown>(
    `/api/v1/payments/paypal/subscriptions/confirm/${encodeURIComponent(subscriptionId)}`,
    session,
    { method: 'POST' },
  );
  if (!r.ok) {
    return checkoutUpstreamError('paypal_subscription_failed', r);
  }
  return NextResponse.json({ ok: true, data: r.data });
}
