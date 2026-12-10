import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaPublicJson } from '@/lib/atina-bff';
import type { DeliverablePriceQuote } from '@/lib/deliverable-intro-promo-public';

type Params = { params: Promise<{ deliverableId: string }> };

export async function GET(_req: Request, { params }: Params) {
  const { deliverableId } = await params;
  const id = deliverableId?.trim() ?? '';
  if (!/^[a-z0-9_-]{2,64}$/.test(id)) {
    return clientSafeBffError('invalid_deliverable', undefined, 400);
  }
  const r = await fetchAtinaPublicJson<DeliverablePriceQuote>(
    `/api/v1/payments/deliverable-price/${encodeURIComponent(id)}`,
    { method: 'GET' },
  );
  if (!r.ok || !r.data) {
    return clientSafeBffError('deliverable_price_failed', undefined, r.status || 502);
  }
  return NextResponse.json({ ok: true, data: r.data });
}
