import { NextResponse } from 'next/server';
import { clientSafeBffError } from './atina-bff-route-handlers';
import { b2bClientErrorCode } from './b2b-buyer';

/** Checkout BFF error: B2B buyer problems and sanctions refusals keep their code so the form can explain them. */
export function checkoutUpstreamError(
  fallbackCode: string,
  upstream: { status: number; message?: string; code?: string },
): NextResponse {
  const b2b = b2bClientErrorCode(upstream.code);
  if (b2b) {
    return NextResponse.json({ ok: false, error: b2b }, { status: upstream.status || 400 });
  }
  return clientSafeBffError(fallbackCode, upstream.message, upstream.status || 502);
}

/** Error code for a rejected checkout body (`parseBuyerBillingInput` throws codes such as `b2b_vat_id_invalid`). */
export function checkoutInputErrorCode(error: unknown, fallback: string): string {
  return error instanceof Error && /^[a-z0-9_]+$/.test(error.message) ? error.message : fallback;
}
