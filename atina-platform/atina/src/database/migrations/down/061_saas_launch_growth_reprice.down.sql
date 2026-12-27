-- Reverts 061_saas_launch_growth_reprice: Launch/Growth back to the 041 price book.
-- Payments and invoices already issued keep the amount they were charged.
UPDATE plan_prices pp
SET amount = price.amount,
    stripe_price_id = CASE WHEN pp.amount = price.amount THEN pp.stripe_price_id ELSE NULL END,
    updated_at = NOW()
FROM plans p
JOIN (
  VALUES
    ('starter', 'EUR', 'monthly', 79.00),
    ('starter', 'EUR', 'yearly', 790.00),
    ('starter', 'USD', 'monthly', 89.00),
    ('starter', 'USD', 'yearly', 890.00),
    ('pro', 'EUR', 'monthly', 249.00),
    ('pro', 'EUR', 'yearly', 2490.00),
    ('pro', 'USD', 'monthly', 279.00),
    ('pro', 'USD', 'yearly', 2790.00)
) AS price(plan_slug, currency, billing_cycle, amount)
  ON p.slug = price.plan_slug
WHERE pp.plan_id = p.id
  AND pp.currency = price.currency
  AND pp.billing_cycle = price.billing_cycle;

UPDATE plans SET
  price_monthly = CASE slug
    WHEN 'starter' THEN 79.00
    WHEN 'pro' THEN 249.00
    ELSE price_monthly
  END,
  price_yearly = CASE slug
    WHEN 'starter' THEN 790.00
    WHEN 'pro' THEN 2490.00
    ELSE price_yearly
  END,
  updated_at = NOW()
WHERE slug IN ('starter', 'pro');
