import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import { parseBuyerBillingInput, type BuyerBillingInput } from '@/lib/checkout-bff-input';
import { checkoutInputErrorCode, checkoutUpstreamError } from '@/lib/checkout-upstream-error';
import { parseSeoAuditBffInput, type SeoAuditCheckoutInput } from '@/lib/seo-audit-intake';
import {
  parseAccessibilityAuditBffInput,
  type AccessibilityAuditCheckoutInput,
} from '@/lib/accessibility-audit-intake';
import { parseLocalGrowthBffInput, type LocalGrowthCheckoutInput } from '@/lib/local-growth-intake';

/** Validated package-checkout body forwarded to Atina (same for IBAN, Stripe and PayPal). */
export type DeliverableCheckoutPayload = {
  deliverableId: string;
  industryCategory?: string;
  maintenanceTierId?: string;
  comboParts?: string[];
} & BuyerBillingInput &
  SeoAuditCheckoutInput &
  AccessibilityAuditCheckoutInput &
  LocalGrowthCheckoutInput;

/** Returns the Atina payload, or a 400 response naming the field the form must fix. */
export function parseDeliverableCheckoutBody(body: Record<string, unknown>): DeliverableCheckoutPayload | NextResponse {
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

  let accessibilityAudit: AccessibilityAuditCheckoutInput;
  try {
    accessibilityAudit = parseAccessibilityAuditBffInput(body);
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: checkoutInputErrorCode(error, 'accessibility_site_url_invalid') },
      { status: 400 },
    );
  }

  let localGrowth: LocalGrowthCheckoutInput;
  try {
    localGrowth = parseLocalGrowthBffInput(body);
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: checkoutInputErrorCode(error, 'local_growth_intake_invalid') },
      { status: 400 },
    );
  }

  return {
    deliverableId,
    ...(industryCategory ? { industryCategory } : {}),
    ...(typeof body.maintenanceTierId === 'string' ? { maintenanceTierId: body.maintenanceTierId } : {}),
    ...(Array.isArray(body.comboParts) && body.comboParts.length >= 2
      ? { comboParts: body.comboParts.filter((p): p is string => typeof p === 'string') }
      : {}),
    ...buyer,
    ...seoAudit,
    ...accessibilityAudit,
    ...localGrowth,
  };
}

/** Session check, body validation and the Atina call shared by the package-checkout BFF routes. */
export async function proxyDeliverableCheckout(
  req: Request,
  options: { atinaPath: string; errorCode: string; extra?: Record<string, unknown> },
): Promise<NextResponse> {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }

  const payload = parseDeliverableCheckoutBody(body);
  if (payload instanceof NextResponse) return payload;

  const r = await fetchAtinaForBff<Record<string, unknown>>(options.atinaPath, session, {
    method: 'POST',
    body: JSON.stringify({ ...payload, ...(options.extra ?? {}) }),
  });

  if (!r.ok) {
    return checkoutUpstreamError(options.errorCode, r);
  }

  return NextResponse.json({ ok: true, data: r.data });
}
