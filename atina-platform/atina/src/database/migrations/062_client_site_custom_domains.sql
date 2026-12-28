-- Custom domains for client sites (website-subscription package).
-- custom_domain existed since 022 but was never written; a domain is served only after its DNS check
-- (custom_domain_verified_at) and Caddy on-demand TLS asks /public-site/custom-domains/allowed first.
BEGIN;

ALTER TABLE client_public_sites
  ADD COLUMN IF NOT EXISTS custom_domain_verified_at TIMESTAMPTZ;

UPDATE client_public_sites
SET custom_domain = LOWER(TRIM(custom_domain))
WHERE custom_domain IS NOT NULL AND custom_domain <> LOWER(TRIM(custom_domain));

CREATE UNIQUE INDEX IF NOT EXISTS uq_client_public_sites_custom_domain
  ON client_public_sites (LOWER(custom_domain))
  WHERE custom_domain IS NOT NULL;

COMMIT;
