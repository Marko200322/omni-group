import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import { renderPrintableInvoice, type InvoiceDetail } from '@/lib/printable-invoice';

function unwrapInvoice(payload: unknown): InvoiceDetail | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as { data?: InvoiceDetail };
  if (root.data && typeof root.data === 'object') return root.data;
  return payload as InvoiceDetail;
}

/** GET /api/atina/billing/invoices/:id — printable HTML invoice for clients. */
export async function GET(req: Request, ctx: { params: Promise<Promise<{ id: string }> | { id: string }> }) {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  const params = await Promise.resolve((await ctx.params));
  const id = String(params.id || '').trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: 'missing_id' }, { status: 400 });
  }

  const invRes = await fetchAtinaForBff<unknown>(`/api/v1/billing/invoices/${encodeURIComponent(id)}`, session);
  if (!invRes.ok) {
    return NextResponse.json(
      { ok: false, error: invRes.message ?? 'invoice_failed' },
      { status: invRes.status && invRes.status >= 400 ? invRes.status : 502 },
    );
  }

  const inv = unwrapInvoice(invRes.data);
  if (!inv) {
    return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404 });
  }

  const accept = req.headers.get('accept') ?? '';
  const wantsJson = accept.includes('application/json') && !accept.includes('text/html');
  if (wantsJson) {
    return NextResponse.json({ ok: true, data: inv });
  }

  return new NextResponse(renderPrintableInvoice(inv, session.user.email ?? ''), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  });
}
