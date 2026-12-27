-- Reverts 063_paypal_subscriptions.
-- Refuses while subscriptions exist: PayPal keeps charging them, and dropping the table would lose the link
-- between each PayPal subscription and its customer. Cancel them in PayPal first or restore from backup.
DO $$
BEGIN
  IF to_regclass('public.recurring_subscriptions') IS NOT NULL
     AND EXISTS (SELECT 1 FROM recurring_subscriptions) THEN
    RAISE EXCEPTION 'recurring_subscriptions is not empty; cancel the subscriptions in PayPal or restore from backup instead';
  END IF;
END $$;

DROP TABLE IF EXISTS recurring_subscriptions;
DROP TABLE IF EXISTS paypal_billing_plans;
