import { NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/bff-admin-gate';
import { fetchAtinaForBff } from '@/lib/atina-bff';
import { clientSafeBffError } from '@/lib/atina-bff-route-handlers';

export async function GET() {
  const gate = await requireAdminSession();
  if ('error' in gate) return gate.error;

  const r = await fetchAtinaForBff<Record<string, unknown>>(
    '/api/v1/video-meetings/avatar/media-stack',
    gate.session,
  );
  if (!r.ok || !r.data) {
    return clientSafeBffError('media_stack_failed', r.message, r.status || 502);
  }
  return NextResponse.json({ ok: true, data: r.data });
}
