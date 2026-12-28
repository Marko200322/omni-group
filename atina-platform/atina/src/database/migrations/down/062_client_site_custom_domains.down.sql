-- Reverts 062_client_site_custom_domains.
-- Domains stay stored (lower-cased); their DNS verification is dropped, so clients re-run "Check DNS" after a re-apply.
DROP INDEX IF EXISTS uq_client_public_sites_custom_domain;
ALTER TABLE client_public_sites DROP COLUMN IF EXISTS custom_domain_verified_at;
