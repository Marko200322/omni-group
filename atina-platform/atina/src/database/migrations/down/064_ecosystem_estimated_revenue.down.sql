-- Reverts 064_ecosystem_estimated_revenue.
-- Estimates move back into revenue_generated so the rollback loses no data; code older than 064 writes them there.
UPDATE ecosystem_systems
SET revenue_generated = revenue_generated + estimated_revenue
WHERE estimated_revenue <> 0;

COMMENT ON COLUMN ecosystem_systems.revenue_generated IS NULL;
ALTER TABLE ecosystem_systems DROP COLUMN IF EXISTS estimated_revenue;
