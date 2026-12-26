import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';

type Params = { params: Promise<{ documentId: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** POST /api/atina/order-documents/:id/accept — click acceptance; Atina records time, IP, user agent and the PDF hash. */
export async function POST(_req: Request, { params }: Params) {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const { documentId } = await params;
  if (!UUID.test(documentId)) {
    return NextResponse.json({ ok: false, error: 'invalid_document' }, { status: 400 });
  }
  const r = await fetchAtinaForBff<Record<string, unknown>>(
    `/api/v1/payments/documents/${documentId}/accept`,
    session,
    { method: 'POST', body: JSON.stringify({}) },
  );
  if (!r.ok) {
    const status = [401, 403, 404, 409].includes(r.status) ? r.status : 502;
    return NextResponse.json({ ok: false, error: r.message ?? 'accept_failed', code: r.code }, { status });
  }
  return NextResponse.json({ ok: true, data: r.data });
}
