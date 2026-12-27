import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import type { RecurringSubscription } from '@/lib/recurring-billing';

export async function GET() {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const r = await fetchAtinaForBff<{ enabled: boolean; subscriptions: RecurringSubscription[] }>(
    '/api/v1/payments/subscriptions',
    session,
    { method: 'GET' },
  );
  if (!r.ok) {
    return clientSafeBffError('subscriptions_failed', r.message, r.status || 502);
  }
  return NextResponse.json({ ok: true, data: r.data ?? { enabled: false, subscriptions: [] } });
}
