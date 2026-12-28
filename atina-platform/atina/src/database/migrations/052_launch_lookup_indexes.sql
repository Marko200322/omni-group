BEGIN;

-- Hot payment lookups: webhook session id, PayPal order id, Wise/Kriptoman refs.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_provider_payment_id
  ON payments (provider, provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_provider_charge_id
  ON payments (provider, provider_charge_id)
  WHERE provider_charge_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_payment_id
  ON invoices (payment_id)
  WHERE payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_stripe_invoice_id
  ON invoices (stripe_invoice_id)
  WHERE stripe_invoice_id IS NOT NULL;

-- Daily outbound cap: status='sent' AND sent_at >= start of day.
CREATE INDEX IF NOT EXISTS idx_outbound_messages_sent_at
  ON outbound_messages (sent_at DESC)
  WHERE status = 'sent';

-- Claim path filters queued rows whose retry delay has elapsed.
CREATE INDEX IF NOT EXISTS idx_outbound_messages_sending
  ON outbound_messages (updated_at)
  WHERE status = 'sending';

COMMIT;
