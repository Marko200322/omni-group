import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { requireAdminSession } from '@/lib/bff-admin-gate';

type Params = { params: Promise<{ id: string }> };

export async function POST(_req: Request, props: Params) {
  const params = await props.params;
  const gate = await requireAdminSession();
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const r = await fetchAtinaForBff<unknown>(
    `/api/v1/product-factory/projects/${encodeURIComponent(params.id)}/build`,
    session,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
  );
  if (!r.ok) {
    return clientSafeBffError('product_factory_build_failed', r.message, r.status || 502);
  }
  return NextResponse.json({ ok: true, data: r.data });
}
