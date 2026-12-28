import 'server-only';

import { headers } from 'next/headers';
import { clientIpForwardHeadersFrom, clientUserAgentForwardHeadersFrom } from './client-ip';

/**
 * Headers that let Atina rate-limit per visitor instead of per web container. Atina only honours
 * them because the BFF connects from a private Docker address (`TRUST_PROXY` default). The visitor's
 * user agent goes along for acceptance audit trails.
 * Outside a request scope (build, cron) there is no visitor, so nothing is forwarded.
 */
export async function bffForwardHeaders(): Promise<Record<string, string>> {
  try {
    const incoming = await headers();
    return {
      ...clientIpForwardHeadersFrom(incoming.get('x-forwarded-for')),
      ...clientUserAgentForwardHeadersFrom(incoming.get('user-agent')),
    };
  } catch {
    return {};
  }
}
