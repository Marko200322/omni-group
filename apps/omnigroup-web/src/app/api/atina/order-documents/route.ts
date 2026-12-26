import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';

/** GET /api/atina/order-documents — proformas and order contracts (order form, services/partner agreement). */
export async function GET() {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const r = await fetchAtinaForBff<{ documents: unknown[] }>('/api/v1/payments/documents', session);
  if (!r.ok) {
    return NextResponse.json({ ok: false, error: r.message ?? 'order_documents_failed' }, { status: r.status === 401 ? 401 : 502 });
  }
  return NextResponse.json({ ok: true, data: r.data });
}
