import { NextResponse } from 'next/server';
import { resolveAtinaApiBase } from '@/lib/atina-api-base';
import { bffForwardHeaders } from '@/lib/bff-forward-headers';

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(_req: Request, context: RouteContext) {
  const { slug } = await context.params;
  const apiBase = resolveAtinaApiBase();
  try {
    const res = await fetch(`${apiBase}/api/v1/public-site/client-sites/${encodeURIComponent(slug)}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', ...(await bffForwardHeaders()) },
      signal: AbortSignal.timeout(8000),
    });
    const json = await res.json();
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: 'upstream_failed' }, { status: res.status || 502 });
    }
    return NextResponse.json(
      { ok: true, data: json.data ?? json },
      { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } },
    );
  } catch {
    return NextResponse.json({ ok: false, error: 'network_error' }, { status: 502 });
  }
}
