import { NextResponse } from 'next/server';
import { resolveAtinaApiBase } from '@/lib/atina-api-base';

const HEALTH_CACHE_MS = 5000;
let healthCache: { at: number; status: number; body: Record<string, unknown> } | null = null;

export async function GET() {
  if (healthCache && Date.now() - healthCache.at < HEALTH_CACHE_MS) {
    return NextResponse.json(healthCache.body, { status: healthCache.status });
  }

  const atinaBase = resolveAtinaApiBase();
  let atina: { ok: boolean; status?: number; error?: string; url: string } = {
    ok: false,
    url: `${atinaBase}/health`,
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`${atinaBase}/health`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);
    atina = { ok: res.ok, status: res.status, url: `${atinaBase}/health` };
  } catch (err) {
    atina.error = err instanceof Error ? err.message : 'unreachable';
  }

  const status = atina.ok ? 200 : 503;
  const body = {
    ok: atina.ok,
    app: 'omnigroup-web',
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? null,
    atina: { ok: atina.ok, status: atina.status },
    ts: new Date().toISOString(),
  };
  healthCache = { at: Date.now(), status, body };
  return NextResponse.json(body, { status });
}

