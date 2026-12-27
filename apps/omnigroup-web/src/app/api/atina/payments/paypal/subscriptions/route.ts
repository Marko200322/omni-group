import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import { checkoutInputErrorCode, checkoutUpstreamError } from '@/lib/checkout-upstream-error';
import { denyUnlessBillingManage } from '@/lib/checkout-permission';
import { parseLocalGrowthBffInput } from '@/lib/local-growth-intake';
import { parseRecurringSubscriptionInput } from '@/lib/recurring-billing';

/** Start automatic renewal: Atina prices the plan from its catalog and returns the PayPal approval link. */
export async function POST(req: Request) {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const forbidden = denyUnlessBillingManage(session);
  if (forbidden) return forbidden;

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }

  let input;
  try {
    input = { ...parseRecurringSubscriptionInput(body), ...parseLocalGrowthBffInput(body) };
  } catch (error) {
    return NextResponse.json({ ok: false, error: checkoutInputErrorCode(error, 'invalid_checkout') }, { status: 400 });
  }

  const r = await fetchAtinaForBff<{ subscriptionId?: string; approveUrl?: string }>('/api/v1/payments/paypal/subscriptions', session, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (!r.ok) {
    return checkoutUpstreamError('paypal_subscription_failed', r);
  }
  return NextResponse.json({ ok: true, data: r.data });
}
