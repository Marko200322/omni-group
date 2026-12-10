BEGIN;

-- 044 revokes UPDATE/DELETE on reinvestment_audit_logs from the app role (append-only), but
-- actor_user_id kept ON DELETE SET NULL. That FK action runs as the table owner (the app role),
-- so every DELETE FROM users failed with "permission denied for table reinvestment_audit_logs".
-- An append-only audit row keeps the actor id as recorded; drop the cascading FK.
ALTER TABLE reinvestment_audit_logs
  DROP CONSTRAINT IF EXISTS reinvestment_audit_logs_actor_user_id_fkey;

COMMIT;
