BEGIN;

-- PayPal webhook deliveries already handled (PayPal retries and may deliver an event more than once).
CREATE TABLE IF NOT EXISTS paypal_webhook_events (
  event_id VARCHAR(255) PRIMARY KEY,
  event_type VARCHAR(120) NOT NULL,
  resource_id VARCHAR(128),
  status VARCHAR(20) NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'completed', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 1,
  last_error TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_paypal_webhook_events_status_updated
  ON paypal_webhook_events (status, updated_at DESC);

-- One local payment per PayPal order; capture lookups for refund/reversal webhooks.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_paypal_order
  ON payments (provider_payment_id) WHERE provider = 'paypal' AND provider_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_paypal_capture
  ON payments (provider_charge_id) WHERE provider = 'paypal' AND provider_charge_id IS NOT NULL;

COMMIT;
