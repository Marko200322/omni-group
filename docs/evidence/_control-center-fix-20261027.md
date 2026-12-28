# Control center + monitoring fix — 2026-10-27

**Scope:** Admin dashboard / monitoring / market analytics honesty (not Stripe LIVE / firma).

## Fixed

| Issue | Fix |
|-------|-----|
| Bruto prihod (DB) €0 vs allocation €112k | `buildLiveMarketKpi` uses allocation `grossEur` / `recordedRevenue`; separate SaaS tile |
| Overview only SaaS €0 confusion | New **Factory revenue** StatCard from `recordedRevenue` |
| Active users “30d rolling” lie | Relabeled “Currently active accounts” |
| Open alerts = catalog errors | Alerts only from workflow template alerts |
| Empty revenue spark looked like data | Honest empty state copy |
| SIM auto-run looked live | No auto-run; SIM banner + SIM labels on MiniStat |
| Catalog tile green “live” | Badge `katalog` |
| Analytics overview API no UI | `AdminAnalyticsOverviewPanel` on `/admin/billing` |
| Monitoring stale / no scheduler UI | BFF `scheduler/status` + `tick`; panel strip; `ensureCatalogServices` on every `runProbes` |
| Marketing silent tab/engine failures | Surface error objects |
| Autonomy fake 50/25/20 denominators | Show — when API offline |
| Compose env silent on monitoring | `MONITORING_*` on `atina-api` in `docker-compose.prod.yml` |

## Intentionally still OFF (not bugs)

- Marketing ads sync (`MARKETING_ADS_LIVE_SYNC=false`) → WARNING when probes run
- Stripe LIVE / firma / Instantly send / Apollo harvest — Marko / §A2

## Deploy

`.\scripts\deploy-soft.ps1` after this change; verify `/admin/monitoring` shows scheduler running and billing KPI bruto matches allocation.
