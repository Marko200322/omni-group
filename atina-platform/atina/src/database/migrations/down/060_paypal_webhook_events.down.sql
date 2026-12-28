-- Reverts 060_paypal_webhook_events.
-- The webhook log only deduplicates PayPal deliveries; payments and invoices are untouched.
DROP INDEX IF EXISTS idx_payments_paypal_capture;
DROP INDEX IF EXISTS uq_payments_paypal_order;
DROP INDEX IF EXISTS idx_paypal_webhook_events_status_updated;
DROP TABLE IF EXISTS paypal_webhook_events;
