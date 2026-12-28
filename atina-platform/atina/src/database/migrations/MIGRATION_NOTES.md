# Migration Notes

## 001 trigger guard

- `001_initial_schema.sql` now checks `pg_trigger` before creating each `update_*_updated_at` trigger.
- This prevents failures when upgrading an existing database that already has these triggers but is missing (or has drifted) `schema_migrations` entries.

## 008 guarded index rollout

New migration: `008_query_performance_guarded_indexes.sql`.

Added `IF NOT EXISTS` indexes for heavy query paths:

- `tasks`: `user_id + type + created_at DESC`, and `user_id + status + created_at DESC`
- `ecosystem_runs`: `ecosystem_system_id + status + created_at DESC`, and `run_type + created_at DESC`
- `audit_events`: `event_type + created_at DESC`, `entity_type + entity_id + event_type + created_at DESC`, `actor_user_id + event_type + created_at DESC`
- `audit_events` idempotency lookup: expression index on `(payload->>'idempotencyKey')` scoped to `event_type = 'admin_onboarding_bootstrap_retry_all'`

These are intentionally additive and idempotent, so they are safe on fresh and existing databases.

## 009 `users.name` for legacy schemas

Migration `011_system_alerts.sql` adds `system_alerts` table (Alert System module #23) with indexes on `user_id`, `status`, `severity`, `created_at`.

## 012 AI RAG chunks (Faza 6)

Migration `012_ai_rag_chunks.sql` adds `ai_rag_chunks` for module `ai-rag` (`POST /ingest`, `GET /search`). Keyword search via `ILIKE`; vector extension = backlog.

## 013 Kriptoman payment provider

Migration `013_payments_kriptoman_provider.sql` extends `payments.provider` CHECK to include `kriptoman`.

## Duplicate numbers 012 and 013 (kept on purpose)

`012_ai_rag_chunks` / `012_video_meetings` and `013_avatar_conversations` / `013_payments_kriptoman_provider`
share a number. This is harmless and the files are **not** renamed:

- `migrate.ts` sorts filenames as strings, so the order is fixed (`012_ai_rag_chunks` before `012_video_meetings`,
  `013_avatar_conversations` before `013_payments_kriptoman_provider`) and the pairs don't depend on each other.
- It records the full filename stem (for example `012_video_meetings`) in `schema_migrations`, not the number,
  so both files of a pair are tracked separately.
- Renaming would change that stem. Every existing database (dev, staging and any live one) would then see the
  renamed file as new and run it a second time. A fresh production database gains nothing from a rename.

`src/tests/unit/migration-numbering.test.ts` fails on any new shared prefix. Pick the next free number.

## 064 ecosystem estimated revenue

Migration `064_ecosystem_estimated_revenue.sql` adds `ecosystem_systems.estimated_revenue`. Ecosystem modules
used to add formula or config estimates to `revenue_generated`; they now write `estimated_revenue`, and the
migration moves existing values over and resets `revenue_generated` to 0. Real revenue comes from payments.

## 015 Autonomy Loop

Migration `015_autonomy_loop.sql` adds:

- `industry_verticals` — registry of 500+ verticals (seed via API)
- `autonomy_cycles` — closed-loop run audit
- `generated_artifacts` — module/page/workflow outputs
- `autonomy_deploy_jobs` — Git + CI deploy pipeline jobs

Migration `016_autonomy_budget.sql` adds:

- `autonomy_budget_state` — singleton balance (initial, spent, revenue)
- `autonomy_budget_ledger` — spend/revenue audit per autonomy action

Module: `autonomy-loop` at `/api/v1/autonomy-loop/*`. Checklist: [`docs/AUTONOMY-LOOP-v1-CHECKLIST.md`](../../../docs/AUTONOMY-LOOP-v1-CHECKLIST.md).

Migration `009_users_name_legacy_column.sql` adds `users.name` if missing (older DBs where `CREATE TABLE IF NOT EXISTS` skipped the full 001 shape), backfills from `email`, then sets `NOT NULL` + default — matches current app + integration seeds.

## 018 outbound messages

Migration `018_outbound_messages.sql` — outbound email queue (draft → queued → sent).

## 019 platform evolution

Migration `019_platform_evolution.sql` — `platform_evolution_tasks` queue for self-modification tasks (UI, tests, deploy prep). Checklist: [`docs/operations/CHECKLIST-100-PROCENTA.md`](../../../docs/operations/CHECKLIST-100-PROCENTA.md).

## 062 client site custom domains

Migration `062_client_site_custom_domains.sql` adds `client_public_sites.custom_domain_verified_at` and a unique index on
`LOWER(custom_domain)`. A domain is served only after the owner's DNS check passes (website-subscription package);
Caddy on-demand TLS asks `GET /api/v1/public-site/custom-domains/allowed?domain=` before issuing a certificate.

## 063 PayPal subscriptions

Migration `063_paypal_subscriptions.sql` (062 is the Website subscription custom domains migration) adds:

- `paypal_billing_plans` — one PayPal billing plan per price point (`paypal_mode`, plan key, variant, interval, currency, amount); a catalog price change creates a new plan for new subscribers.
- `recurring_subscriptions` — automatic renewals (`approval_pending` → `active` ↔ `suspended` → `cancelled` / `expired`), paid-through date, paid periods, failed payments, cancel and lapse timestamps, and the linked SaaS `subscriptions` row.

Each paid period is a normal `payments` row (`provider = 'paypal'`, `provider_payment_id` = PayPal sale id, unique) confirmed through `confirmPendingPayment`. Plans: `modules/payments/lib/recurring-plans.ts`.

## Rollback (060 and later)

Every migration from `060` on ships a down script in `down/<version>.down.sql` (the forward runner only reads
top-level `*.sql`, so it never applies them). `npm run migrate:down -- --to <version>` (or `--steps <n>`,
`--dry-run`) runs the down scripts of every applied migration newer than `<version>`, newest first, each in its own
transaction together with the removal of its `schema_migrations` row. It refuses before changing anything when one of
them has no down script; older migrations roll back only through a backup restore. Unit test
`tests/unit/migration-rollback.test.ts` fails when a new migration has no down script; the real-Postgres round trip is
`tests/integration/migration-rollback.integration.test.ts`. Production procedure: `docs/DEPLOY-NEW-SERVER.md` §13
(`scripts/vps-atina-migration-rollback.sh`).

- `060` down drops the PayPal webhook log and its two `payments` indexes.
- `061` down puts Launch/Growth back to the `041` prices (€79/€249, $89/$279); charged payments are unchanged.
- `062` down drops `custom_domain_verified_at` and the unique domain index; domains stay, DNS checks must be redone.
- `063` down (PayPal subscriptions) refuses while `recurring_subscriptions` has rows.
- `064` down moves `estimated_revenue` back into `revenue_generated` and drops the column.
