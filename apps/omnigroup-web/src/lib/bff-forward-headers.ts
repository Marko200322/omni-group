import 'server-only';

import { headers } from 'next/headers';
import { clientIpForwardHeadersFrom } from './client-ip';

/**
 * Headers that let Atina rate-limit per visitor instead of per web container. Atina only honours
 * them because the BFF connects from a private Docker address (`TRUST_PROXY` default).
 * Outside a request scope (build, cron) there is no visitor, so nothing is forwarded.
 */
export async function bffForwardHeaders(): Promise<Record<string, string>> {
  try {
    return clientIpForwardHeadersFrom((await headers()).get('x-forwarded-for'));
  } catch {
    return {};
  }
}
