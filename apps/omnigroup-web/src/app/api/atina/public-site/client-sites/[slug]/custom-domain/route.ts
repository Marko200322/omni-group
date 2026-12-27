import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import { CLIENT_SITE_SLUG_RE, customDomainBffError } from '@/lib/custom-domain-bff';

type Params = { params: Promise<{ slug: string }> };

async function forward(method: 'GET' | 'PUT' | 'DELETE', slugParam: string, body?: string) {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  if (!CLIENT_SITE_SLUG_RE.test(slugParam)) return customDomainBffError(404);
  const r = await fetchAtinaForBff<unknown>(
    `/api/v1/public-site/client-sites/${encodeURIComponent(slugParam)}/custom-domain`,
    session,
    { method, ...(body !== undefined ? { body } : {}) },
  );
  if (!r.ok) return customDomainBffError(r.status, r.message);
  return NextResponse.json({ ok: true, data: r.data });
}

export async function GET(_req: Request, { params }: Params) {
  const { slug } = await params;
  return forward('GET', slug);
}

export async function PUT(req: Request, { params }: Params) {
  const { slug } = await params;
  const json = (await req.json().catch(() => null)) as { domain?: unknown } | null;
  const domain = typeof json?.domain === 'string' ? json.domain.trim().slice(0, 253) : '';
  if (!domain) return customDomainBffError(400);
  return forward('PUT', slug, JSON.stringify({ domain }));
}

export async function DELETE(_req: Request, { params }: Params) {
  const { slug } = await params;
  return forward('DELETE', slug, '{}');
}
