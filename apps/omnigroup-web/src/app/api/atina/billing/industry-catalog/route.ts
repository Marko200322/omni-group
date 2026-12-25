import { NextResponse } from 'next/server';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';
import { fetchAtinaPublicJson } from '@/lib/atina-bff';

export async function GET() {
  const r = await fetchAtinaPublicJson<unknown>('/api/v1/billing/industry-catalog', { method: 'GET' });
  if (!r.ok) {
    return clientSafeBffError('upstream_failed', undefined, r.status);
  }

  return NextResponse.json(
    { ok: true, data: r.data },
    {
      headers: {
        // Large JSON (~120KB); cache at CDN/Caddy and in Next to protect API under launch traffic.
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    },
  );
}
