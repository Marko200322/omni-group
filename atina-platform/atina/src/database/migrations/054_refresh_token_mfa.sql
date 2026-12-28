BEGIN;

-- Whether the login that started this refresh family passed a second factor. Refreshed access
-- tokens inherit it, so admins (who must use 2FA) keep access without re-entering a code.
ALTER TABLE refresh_tokens
  ADD COLUMN IF NOT EXISTS mfa_verified BOOLEAN NOT NULL DEFAULT false;

COMMIT;
