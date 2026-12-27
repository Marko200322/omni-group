-- Ecosystem modules (client-hunter, craftor, omnigame, titanix, workflow-chain simulated steps, ...) used to add
-- formula/config estimates to ecosystem_systems.revenue_generated. No writer ever recorded real money there,
-- so existing values move to estimated_revenue and revenue_generated is reset. Real revenue lives in payments.
BEGIN;

ALTER TABLE ecosystem_systems
  ADD COLUMN IF NOT EXISTS estimated_revenue DECIMAL(12,2) NOT NULL DEFAULT 0;

UPDATE ecosystem_systems
SET estimated_revenue = estimated_revenue + revenue_generated,
    revenue_generated = 0
WHERE revenue_generated <> 0;

COMMENT ON COLUMN ecosystem_systems.estimated_revenue IS
  'Simulated or projected module revenue. Never real money; real revenue is in payments/invoices.';
COMMENT ON COLUMN ecosystem_systems.revenue_generated IS
  'Reserved for real attributed revenue. Modules must not write estimates here.';

COMMIT;
