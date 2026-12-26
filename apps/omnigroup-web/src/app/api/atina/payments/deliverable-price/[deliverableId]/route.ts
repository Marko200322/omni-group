import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaPublicJson } from '@/lib/atina-bff';
import type { DeliverablePriceQuote } from '@/lib/deliverable-intro-promo-public';

type Params = { params: Promise<{ deliverableId: string }> };

const COMBO_PARTS_RE = /^[a-z0-9_-]+(,[a-z0-9_-]+){1,4}$/;
const SLUG_RE = /^[a-z0-9_-]{2,64}$/;
const COUNTRY_RE = /^[A-Z]{2}$/;

export async function GET(req: Request, { params }: Params) {
  const { deliverableId } = await params;
  const id = deliverableId?.trim() ?? '';
  if (!SLUG_RE.test(id)) {
    return clientSafeBffError('invalid_deliverable', undefined, 400);
  }
  const search = new URL(req.url).searchParams;
  const comboParts = search.get('comboParts')?.trim() ?? '';
  const industryCategory = search.get('industryCategory')?.trim() ?? '';
  const buyerCountry = search.get('buyerCountry')?.trim().toUpperCase() ?? '';
  if (
    (comboParts && !COMBO_PARTS_RE.test(comboParts)) ||
    (industryCategory && !SLUG_RE.test(industryCategory)) ||
    (buyerCountry && !COUNTRY_RE.test(buyerCountry))
  ) {
    return clientSafeBffError('invalid_deliverable', undefined, 400);
  }
  const qs = new URLSearchParams();
  if (comboParts) qs.set('comboParts', comboParts);
  if (industryCategory) qs.set('industryCategory', industryCategory);
  if (buyerCountry) qs.set('buyerCountry', buyerCountry);
  const query = qs.toString();
  const r = await fetchAtinaPublicJson<DeliverablePriceQuote>(
    `/api/v1/payments/deliverable-price/${encodeURIComponent(id)}${query ? `?${query}` : ''}`,
    { method: 'GET' },
  );
  if (!r.ok || !r.data) {
    return clientSafeBffError('deliverable_price_failed', undefined, r.status || 502);
  }
  return NextResponse.json({ ok: true, data: r.data });
}
