BEGIN;

-- Append-only evidence of each B2B terms acceptance: which exact text (version + SHA-256 of the
-- archived source), when, from where. users.b2b_terms_* keeps only the latest acceptance.
CREATE TABLE IF NOT EXISTS b2b_terms_acceptances (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  terms_version VARCHAR(32) NOT NULL,
  terms_sha256 CHAR(64) NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ip VARCHAR(64),
  user_agent VARCHAR(512),
  source VARCHAR(32) NOT NULL,
  buyer_company VARCHAR(255),
  buyer_country VARCHAR(2)
);

CREATE INDEX IF NOT EXISTS idx_b2b_terms_acceptances_user ON b2b_terms_acceptances (user_id, accepted_at DESC);

COMMIT;
