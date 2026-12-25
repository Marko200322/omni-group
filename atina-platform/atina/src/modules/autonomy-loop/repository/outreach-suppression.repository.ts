import { query } from '../../../database/connection';

export type SuppressionReason = 'unsubscribe' | 'objection' | 'bounce' | 'complaint' | 'manual';

export type OutreachSuppressionRow = {
  id: string;
  email: string | null;
  domain: string | null;
  reason: SuppressionReason;
  source: string;
  note: string | null;
  created_at: Date;
};

export class OutreachSuppressionRepository {
  /** Matches an exact address, or a domain-wide block on the domain or any parent domain. */
  findMatch(email: string) {
    const e = email.trim().toLowerCase();
    const domain = e.slice(e.lastIndexOf('@') + 1);
    return query<OutreachSuppressionRow>(
      `SELECT * FROM outreach_suppressions
       WHERE (email IS NOT NULL AND LOWER(email) = $1)
          OR (email IS NULL AND (LOWER(domain) = $2 OR RIGHT($2, LENGTH(domain) + 1) = '.' || LOWER(domain)))
       LIMIT 1`,
      [e, domain],
    );
  }

  /** One round-trip for a draft batch. Caller matches email or parent domain. */
  findMatches(emails: string[]) {
    const normalized = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
    if (normalized.length === 0) {
      return Promise.resolve({ rows: [] as OutreachSuppressionRow[], rowCount: 0 });
    }
    const domains = [...new Set(normalized.map((email) => email.slice(email.lastIndexOf('@') + 1)))];
    return query<OutreachSuppressionRow>(
      `SELECT * FROM outreach_suppressions
       WHERE (email IS NOT NULL AND LOWER(email) = ANY($1::text[]))
          OR (
            email IS NULL
            AND EXISTS (
              SELECT 1 FROM unnest($2::text[]) AS d(domain)
              WHERE LOWER(outreach_suppressions.domain) = d.domain
                 OR RIGHT(d.domain, LENGTH(outreach_suppressions.domain) + 1) = '.' || LOWER(outreach_suppressions.domain)
            )
          )`,
      [normalized, domains],
    );
  }

  addEmail(email: string, reason: SuppressionReason, source: string, note?: string | null) {
    const e = email.trim().toLowerCase();
    return query<OutreachSuppressionRow>(
      `INSERT INTO outreach_suppressions (email, domain, reason, source, note)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (LOWER(email)) WHERE email IS NOT NULL DO NOTHING
       RETURNING *`,
      [e, e.slice(e.lastIndexOf('@') + 1), reason, source, note ?? null],
    );
  }

  addDomain(domain: string, reason: SuppressionReason, source: string, note?: string | null) {
    return query<OutreachSuppressionRow>(
      `INSERT INTO outreach_suppressions (email, domain, reason, source, note)
       VALUES (NULL, $1, $2, $3, $4)
       ON CONFLICT (LOWER(domain)) WHERE email IS NULL DO NOTHING
       RETURNING *`,
      [domain.trim().toLowerCase().replace(/^www\./, ''), reason, source, note ?? null],
    );
  }

  list(limit = 200) {
    return query<OutreachSuppressionRow>(
      `SELECT * FROM outreach_suppressions ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
  }
}
