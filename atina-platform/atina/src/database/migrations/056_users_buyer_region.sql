BEGIN;

-- Sanctions screening: Ukrainian buyers name their region (ISO 3166-2, e.g. UA-46) so Crimea,
-- Sevastopol and the occupied oblasts can be refused (BLOCKED_BUYER_REGIONS).
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS buyer_region VARCHAR(6);

COMMIT;
