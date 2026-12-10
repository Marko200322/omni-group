BEGIN;

-- Cold-outbound compliance: suppression list (unsubscribe / objection / bounce / manual block)
-- checked before every send, plus per-message lawful basis + source URL (provenance log).

CREATE TABLE IF NOT EXISTS outreach_suppressions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255),
  domain VARCHAR(255),
  reason VARCHAR(40) NOT NULL
    CHECK (reason IN ('unsubscribe', 'objection', 'bounce', 'complaint', 'manual')),
  source VARCHAR(80) NOT NULL DEFAULT 'manual',
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (email IS NOT NULL OR domain IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_outreach_suppressions_email
  ON outreach_suppressions (LOWER(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_outreach_suppressions_domain
  ON outreach_suppressions (LOWER(domain)) WHERE email IS NULL;

ALTER TABLE outbound_messages
  ADD COLUMN IF NOT EXISTS lawful_basis VARCHAR(40),
  ADD COLUMN IF NOT EXISTS source_url TEXT;

CREATE INDEX IF NOT EXISTS idx_outbound_messages_sent_domain
  ON outbound_messages (LOWER(SPLIT_PART(lead_email, '@', 2)), sent_at)
  WHERE status = 'sent';

COMMIT;
