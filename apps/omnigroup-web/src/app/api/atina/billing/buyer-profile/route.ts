import { NextResponse } from 'next/server';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { getServerSession } from '@/lib/auth-session';

type BuyerProfile = {
  company: string | null;
  country: string | null;
  region: string | null;
  vatId: string | null;
  b2bTermsAccepted: boolean;
};

/** Stored B2B buyer details (from registration or the last checkout) to prefill checkout forms. */
export async function GET() {
  const session = await getServerSession();
  if (!session || session.demo) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const r = await fetchAtinaForBff<{ buyerProfile?: Partial<BuyerProfile> }>('/api/v1/auth/me', session, {
    method: 'GET',
  });
  if (!r.ok || !r.data) {
    return NextResponse.json({ ok: false, error: 'load_failed' }, { status: r.status || 502 });
  }
  const p = r.data.buyerProfile ?? {};
  const data: BuyerProfile = {
    company: typeof p.company === 'string' ? p.company : null,
    country: typeof p.country === 'string' ? p.country : null,
    region: typeof p.region === 'string' ? p.region : null,
    vatId: typeof p.vatId === 'string' ? p.vatId : null,
    b2bTermsAccepted: p.b2bTermsAccepted === true,
  };
  return NextResponse.json({ ok: true, data });
}
