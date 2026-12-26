import { query } from '../../../database/connection';
import { B2B_TERMS_SHA256, B2B_TERMS_VERSION } from '../lib/b2b-buyer';
import type { ClientRequestMeta } from '../../../utils/client-request-meta';

export type TermsAcceptanceSource = 'registration' | 'checkout';

/** Records that `userId` accepted the current B2B terms (migration 058). Returns the record id. */
export async function recordB2bTermsAcceptance(input: {
  userId: string;
  source: TermsAcceptanceSource;
  client?: ClientRequestMeta;
  company?: string | null;
  country?: string | null;
}): Promise<string> {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO b2b_terms_acceptances
       (user_id, terms_version, terms_sha256, ip, user_agent, source, buyer_company, buyer_country)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      input.userId,
      B2B_TERMS_VERSION,
      B2B_TERMS_SHA256,
      input.client?.ip ?? null,
      input.client?.userAgent ?? null,
      input.source,
      input.company?.trim() || null,
      input.country ?? null,
    ],
  );
  return rows[0].id;
}
