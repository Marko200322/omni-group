BEGIN;

-- B2B-only sales: the buyer's company country, VAT/tax id and B2B terms acceptance live on the
-- account so checkout (and later invoices) can reuse them. users.company already holds the name.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS buyer_country VARCHAR(2),
  ADD COLUMN IF NOT EXISTS buyer_vat_id VARCHAR(64),
  ADD COLUMN IF NOT EXISTS b2b_terms_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS b2b_terms_version VARCHAR(32);

COMMIT;
