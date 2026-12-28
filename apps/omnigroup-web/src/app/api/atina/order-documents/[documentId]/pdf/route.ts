import { NextResponse } from 'next/server';
import { getServerSession } from '@/lib/auth-session';
import { resolveAtinaApiBase } from '@/lib/atina-api-base';

type Params = { params: Promise<{ documentId: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VARIANTS = new Set(['issued', 'signed', 'audit']);

/** GET /api/atina/order-documents/:id/pdf?variant=issued|signed|audit */
export async function GET(req: Request, { params }: Params) {
  const session = await getServerSession();
  if (!session || session.demo || !session.accessToken) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const { documentId } = await params;
  const variant = new URL(req.url).searchParams.get('variant') ?? 'issued';
  if (!UUID.test(documentId) || !VARIANTS.has(variant)) {
    return NextResponse.json({ ok: false, error: 'invalid_document' }, { status: 400 });
  }
  const url = `${resolveAtinaApiBase()}/api/v1/payments/documents/${documentId}/pdf?variant=${variant}`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      cache: 'no-store',
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: 'document_download_failed' }, { status: res.status || 502 });
    }
    const disposition = res.headers.get('content-disposition') ?? '';
    const name = /filename="([A-Za-z0-9._-]+)"/.exec(disposition)?.[1] ?? 'document.pdf';
    return new NextResponse(await res.arrayBuffer(), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: 'network_error' }, { status: 502 });
  }
}
