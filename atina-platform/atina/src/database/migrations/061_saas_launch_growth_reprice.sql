-- Launch/Growth repriced to market level before the Feb 2027 launch (Scale unchanged).
-- Must match SAAS_PRICE_BOOK in modules/billing/lib/saas-price-book.ts.
BEGIN;

INSERT INTO plan_prices (plan_id, currency, billing_cycle, amount)
SELECT p.id, price.currency, price.billing_cycle, price.amount
FROM plans p
JOIN (
  VALUES
    ('starter', 'EUR', 'monthly', 39.00),
    ('starter', 'EUR', 'yearly', 390.00),
    ('starter', 'USD', 'monthly', 45.00),
    ('starter', 'USD', 'yearly', 450.00),
    ('pro', 'EUR', 'monthly', 149.00),
    ('pro', 'EUR', 'yearly', 1490.00),
    ('pro', 'USD', 'monthly', 169.00),
    ('pro', 'USD', 'yearly', 1690.00)
) AS price(plan_slug, currency, billing_cycle, amount)
  ON p.slug = price.plan_slug
ON CONFLICT (plan_id, currency, billing_cycle)
DO UPDATE SET
  amount = EXCLUDED.amount,
  -- A Stripe price object is immutable; a stale id would charge the old amount.
  stripe_price_id = CASE WHEN plan_prices.amount = EXCLUDED.amount THEN plan_prices.stripe_price_id ELSE NULL END,
  is_active = true,
  updated_at = NOW();

UPDATE plans SET
  price_monthly = CASE slug
    WHEN 'starter' THEN 39.00
    WHEN 'pro' THEN 149.00
    ELSE price_monthly
  END,
  price_yearly = CASE slug
    WHEN 'starter' THEN 390.00
    WHEN 'pro' THEN 1490.00
    ELSE price_yearly
  END,
  updated_at = NOW()
WHERE slug IN ('starter', 'pro');

COMMIT;
