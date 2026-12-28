import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';
import { CLIENT_SITE_SLUG_RE, customDomainBffError } from '@/lib/custom-domain-bff';

type Params = { params: Promise<{ slug: string }> };

/** Runs the DNS check for the site's domain; a pass makes the domain live (Caddy then issues HTTPS). */
export async function POST(_req: Request, { params }: Params) {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const { slug } = await params;
  if (!CLIENT_SITE_SLUG_RE.test(slug)) return customDomainBffError(404);
  const r = await fetchAtinaForBff<unknown>(
    `/api/v1/public-site/client-sites/${encodeURIComponent(slug)}/custom-domain/verify`,
    session,
    { method: 'POST', body: '{}' },
  );
  if (!r.ok) return customDomainBffError(r.status, r.message);
  return NextResponse.json({ ok: true, data: r.data });
}
