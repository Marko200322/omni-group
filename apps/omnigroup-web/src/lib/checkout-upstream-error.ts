import { NextResponse } from 'next/server';
import { clientSafeBffError } from './atina-bff-route-handlers';
import { b2bClientErrorCode } from './b2b-buyer';

const INDUSTRY_ERROR_CODES = new Set(['INDUSTRY_REQUIRED', 'INDUSTRY_UNKNOWN']);
/** PayPal refusals the buyer can act on (pay by bank transfer, choose another card, retry later). */
export const PAYPAL_ERROR_CODES = new Set([
  'PAYPAL_BUYER_COUNTRY_NOT_ALLOWED',
  'PAYPAL_INSTRUMENT_DECLINED',
  'PAYPAL_UNAVAILABLE',
  'PAYPAL_SUBSCRIPTIONS_DISABLED',
  'SUBSCRIPTION_ALREADY_ACTIVE',
]);

/** Checkout BFF error: B2B buyer problems, sanctions refusals, missing industry and PayPal refusals keep their code so the form can explain them. */
export function checkoutUpstreamError(
  fallbackCode: string,
  upstream: { status: number; message?: string; code?: string },
): NextResponse {
  const b2b = b2bClientErrorCode(upstream.code);
  if (b2b) {
    return NextResponse.json({ ok: false, error: b2b }, { status: upstream.status || 400 });
  }
  if (upstream.code && (INDUSTRY_ERROR_CODES.has(upstream.code) || PAYPAL_ERROR_CODES.has(upstream.code))) {
    return NextResponse.json(
      { ok: false, error: upstream.code.toLowerCase(), detail: upstream.message },
      { status: upstream.status || 400 },
    );
  }
  return clientSafeBffError(fallbackCode, upstream.message, upstream.status || 502);
}

/** Error code for a rejected checkout body (`parseBuyerBillingInput` throws codes such as `b2b_vat_id_invalid`). */
export function checkoutInputErrorCode(error: unknown, fallback: string): string {
  return error instanceof Error && /^[a-z0-9_]+$/.test(error.message) ? error.message : fallback;
}
