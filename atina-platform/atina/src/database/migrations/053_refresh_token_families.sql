BEGIN;

-- Refresh-token rotation with reuse detection: every login starts a family, each refresh
-- revokes the presented token (reason 'rotated') and issues the next one in the same family.
-- Presenting a rotated token again after the grace window revokes the whole family.
ALTER TABLE refresh_tokens
  ADD COLUMN IF NOT EXISTS family_id UUID,
  ADD COLUMN IF NOT EXISTS remember_me BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_reason VARCHAR(32);

UPDATE refresh_tokens SET family_id = id WHERE family_id IS NULL;

ALTER TABLE refresh_tokens ALTER COLUMN family_id SET DEFAULT uuid_generate_v4();
ALTER TABLE refresh_tokens ALTER COLUMN family_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family_id ON refresh_tokens (family_id);

COMMIT;
