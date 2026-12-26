import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import { parseBuyerBillingInput, type BuyerBillingInput } from '@/lib/checkout-bff-input';
import { checkoutInputErrorCode, checkoutUpstreamError } from '@/lib/checkout-upstream-error';
import { parseSeoAuditBffInput, type SeoAuditCheckoutInput } from '@/lib/seo-audit-intake';

export async function POST(req: Request) {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  let body: {
    deliverableId?: string;
    industryCategory?: string;
    paymentProvider?: string;
    maintenanceTierId?: string;
    comboParts?: string[];
    buyerCompany?: unknown;
    buyerVatId?: unknown;
    buyerBillingAddress?: unknown;
    buyerCountry?: unknown;
    buyerRegion?: unknown;
    acceptB2bTerms?: unknown;
    seoSiteUrl?: unknown;
    seoCompetitorUrls?: unknown;
  } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }

  const deliverableId = typeof body.deliverableId === 'string' ? body.deliverableId.trim() : '';
  if (!/^[a-z0-9_-]+$/.test(deliverableId)) {
    return NextResponse.json({ ok: false, error: 'invalid_deliverable' }, { status: 400 });
  }

  const industryCategory =
    typeof body.industryCategory === 'string' && /^[a-z0-9_-]+$/.test(body.industryCategory)
      ? body.industryCategory
      : undefined;

  let buyer: BuyerBillingInput;
  try {
    buyer = parseBuyerBillingInput(body);
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: checkoutInputErrorCode(error, 'invalid_billing_details') },
      { status: 400 },
    );
  }

  let seoAudit: SeoAuditCheckoutInput;
  try {
    seoAudit = parseSeoAuditBffInput(body);
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: checkoutInputErrorCode(error, 'seo_site_url_invalid') },
      { status: 400 },
    );
  }

  const r = await fetchAtinaForBff<Record<string, unknown>>(
    '/api/v1/payments/manual/deliverable-checkout',
    session,
    {
      method: 'POST',
      body: JSON.stringify({
        deliverableId,
        paymentProvider: 'manual',
        ...(industryCategory ? { industryCategory } : {}),
        ...(typeof body.maintenanceTierId === 'string' ? { maintenanceTierId: body.maintenanceTierId } : {}),
        ...(Array.isArray(body.comboParts) && body.comboParts.length >= 2
          ? { comboParts: body.comboParts.filter((p) => typeof p === 'string') }
          : {}),
        ...buyer,
        ...seoAudit,
      }),
    },
  );

  if (!r.ok) {
    return checkoutUpstreamError('checkout_failed', r);
  }

  return NextResponse.json({ ok: true, data: r.data });
}
