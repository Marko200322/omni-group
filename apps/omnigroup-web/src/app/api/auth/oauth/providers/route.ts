import { NextResponse } from 'next/server';
import { listConfiguredOAuthProviders } from '@/lib/oauth-providers';

export async function GET() {
  return NextResponse.json({
    ok: true,
    providers: listConfiguredOAuthProviders(),
  });
}
