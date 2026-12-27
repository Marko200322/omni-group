BEGIN;

-- PayPal catalog product + billing plan per price point (plan key, currency, amount, interval) and PayPal mode.
-- A catalog price change creates a new plan for new subscribers; existing subscribers keep the plan they approved.
CREATE TABLE IF NOT EXISTS paypal_billing_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  paypal_mode VARCHAR(10) NOT NULL CHECK (paypal_mode IN ('sandbox', 'live')),
  plan_key VARCHAR(80) NOT NULL,
  variant VARCHAR(80) NOT NULL,
  interval_unit VARCHAR(10) NOT NULL CHECK (interval_unit IN ('MONTH', 'YEAR')),
  currency VARCHAR(3) NOT NULL,
  amount DECIMAL(10,2) NOT NULL CHECK (amount > 0),
  paypal_product_id VARCHAR(64) NOT NULL,
  paypal_plan_id VARCHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (paypal_mode, plan_key, variant, interval_unit, currency, amount)
);

-- One row per automatic-renewal subscription. Each paid period is a normal `payments` row
-- (provider 'paypal', provider_payment_id = PayPal sale id, metadata.recurringSubscriptionId = this id).
CREATE TABLE IF NOT EXISTS recurring_subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_key VARCHAR(80) NOT NULL,
  variant VARCHAR(80) NOT NULL,
  provider VARCHAR(20) NOT NULL DEFAULT 'paypal' CHECK (provider IN ('paypal')),
  provider_subscription_id VARCHAR(64) UNIQUE,
  provider_plan_id VARCHAR(64),
  status VARCHAR(30) NOT NULL DEFAULT 'approval_pending'
    CHECK (status IN ('approval_pending', 'active', 'suspended', 'cancelled', 'expired', 'failed')),
  interval_unit VARCHAR(10) NOT NULL DEFAULT 'MONTH' CHECK (interval_unit IN ('MONTH', 'YEAR')),
  amount DECIMAL(10,2) NOT NULL,
  currency VARCHAR(3) NOT NULL,
  -- SaaS plans: the `subscriptions` row each paid period extends.
  local_subscription_id UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  next_billing_at TIMESTAMPTZ,
  last_payment_at TIMESTAMPTZ,
  paid_periods INTEGER NOT NULL DEFAULT 0,
  failed_payments INTEGER NOT NULL DEFAULT 0,
  last_payment_failed_at TIMESTAMPTZ,
  cancel_requested_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  suspended_at TIMESTAMPTZ,
  -- Set when the plan's lapse hook ran (paid period + grace days over); cleared on reactivation.
  lapsed_at TIMESTAMPTZ,
  status_reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recurring_subscriptions_user
  ON recurring_subscriptions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recurring_subscriptions_status
  ON recurring_subscriptions (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_recurring_subscriptions_lapse
  ON recurring_subscriptions (current_period_end)
  WHERE lapsed_at IS NULL AND status IN ('suspended', 'cancelled', 'expired');

COMMIT;
