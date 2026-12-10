# Soft factory readiness — full 23 package run

**Generated:** 2026-10-25T01:25+02:00  
**API:** https://api.omnigrouptech.com  
**Flow:** IBAN checkout → mark-sent → confirm → fulfillment poll  
**Agents:** portfolio runner + 8 parallel probes (monitor, soft-readiness, ORD, live-sites, companion, API stability, jobs poll, web smoke)

## Verdict: **SOFT_PASS — system delivers**

| Gate | Result | Evidence |
|------|--------|----------|
| Checkout confirm all 23 | **23/23** fail=0 | `queue.json` · `run.log` |
| Fulfillment completed | **23/23** exit=0 | `SUMMARY.json` · terminal exit_code=0 |
| ORD uniqueness bound | **23/23** | reconstructed from job.json + packs (table below) |
| Companion / SERVICE+DOCS sample | **PASS** (7 families) | `COMPANION-CHECK.md` |
| Live `/sites/` with publicUrl | **6/6 HTTP 200** | job publicUrl recheck |
| Prior live sites corpus | **25/25 HTTP 200** | `_gtm-live-sites-20261025.md` |
| WEB marketing routes | **WEB_OK** | `_gtm-web-smoke-20261025.md` |
| API health | db/redis up | `_gtm-soft-readiness-20261025.md` |
| OMI anonymous recommend | **PASS** | soft-readiness |
| Stripe LIVE / firma | **BLOCKED_P2** | sandbox · `stripeLivemode=false` |

**Honest GTM label:** soft start (IBAN) is ready to take money and deliver. Card LIVE waits on Marko P2 (firma + Stripe LIVE). Do not claim GTM LIVE.

## ORD map (this run)

| Package | ORD |
|---------|-----|
| setup-quick__healthcare | ORD-6C95DC-0C9C |
| setup-full__finance | ORD-ABD4DB-80D3 |
| setup-custom__technology | ORD-6A93E1-20E7 |
| audit__legal | ORD-1E7FED-DAC4 |
| integration__construction | ORD-E4F37C-417E |
| workflow-design__manufacturing | ORD-50DD1C-6904 |
| support-priority__retail | ORD-7A321E-81CD |
| support-dedicated__hospitality | ORD-C46B4B-EABC |
| landing__real-estate | ORD-ECBA6A-8199 |
| website-business__education | ORD-3BB510-FEB1 |
| website-ecommerce__ecommerce | ORD-9B6B16-10D6 |
| white-label-setup__marketing | ORD-E704FA-BEBA |
| sales-enablement__professional | ORD-702BC9-FA80 |
| vertical-package__automotive | ORD-A36D87-16D7 |
| lead-gen-retainer__sales | ORD-D0290D-B94B |
| ai-support-retainer__customer_service | ORD-5A3828-8397 |
| custom-software__logistics | ORD-287367-D65F |
| bundle-portal-presence__fitness | ORD-38B297-F7AE |
| bundle-sales-launch__beauty | ORD-5BB41B-0455 |
| bundle-ops-clarity__agriculture | ORD-B6D611-DBA1 |
| seo-audit__media | ORD-BE8960-2CE9 |
| email-marketing__nonprofit | ORD-31A91E-D902 |
| reputation-management__home_services | ORD-F31BC8-21BD |

## Notes
- Some artifact **download** URLs flaked during poll (`download fail …`) but jobs still **completed** with artifacts on the server; agents re-fetched packs successfully.
- README.md ORD column may be incomplete vs this table (download flake during first pass) — use this VERDICT / job.json as source of truth.
- SUMMARY `siteHttp: ERR` on 6 site packages was poll-timeout flake; recheck **6/6 HTTP 200** → `SITE-RECHECK.md`.
- Rate-limit: none this run (SleepBetweenSec=6).
- Agent confirmations: [Monitor](e933fb00-f34d-4caa-a3eb-1e99ce7f3d02) · [ORD](b63cc478-b2b8-4bbd-9e08-8c35c7a78c9b) · [Jobs](d2258614-fdd7-4590-8247-6e6b4859b699) · [API](822374b6-9a46-4b91-9d99-ddbc0f9e922a) · [Companion](081dc4b0-d463-4bbe-96e4-7823a9a4ffa9) · [Sites](6cf2fe67-ba37-4051-951a-fc06b9f8dd18) · [Web](3b97aa0e-373c-42a1-8b02-cd497e3900d7) · [Readiness](a81d1616-39cd-4979-9b60-d1ff0a0a131c).
