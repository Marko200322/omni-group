BEGIN;

-- Invoices are only ever inserted once the payment is confirmed (status 'paid'), but paid_at
-- was never written. Backfill it from the insert time so paid invoices carry their payment date.
UPDATE invoices
   SET paid_at = created_at
 WHERE status = 'paid'
   AND paid_at IS NULL;

COMMIT;
