# Factory 10-agent audit — 2026-10-19

**Soft home:** `http://164.68.127.15:8080` / `:3000`  
**Overall:** **SOFT_PASS** — IBAN soft start + factory can sell; not GTM LIVE (DNS/HTTPS + P2 Marko).

## Live probes (parent)

| Probe | Result |
|-------|--------|
| `:8080/api/health` | 200, atina ok |
| `:3000/health` | 200, db/redis up |
| `Host: omnigrouptech.com` → `/api/health` | 200 (nginx) |
| Mystery shopper staging | `fulfillment=completed` artifacts=3 |
| Ultimatrix `ultimatrix-FULL-20261019.*` | 3× PASS exit=0, `ok=true failed=0` |

## Agent scorecard

| # | Module | Verdict | Soft-start sells? |
|---|--------|---------|-------------------|
| 1 | Fulfillment / packages | SOFT_PASS | YES |
| 2 | Billing / invoice / payments | SOFT_PASS | YES (IBAN) |
| 3 | CRM / notifications / tasks | SOFT_PASS | YES (F-13 UX only) |
| 4 | Support AI | SOFT_PASS | YES (F-10 RAG weak) |
| 5 | Lead / outreach / marketing | SOFT_PASS | YES without live harvest |
| 6 | Web catalog / honesty | SOFT_PASS | YES |
| 7 | Dashboards / analytics | SOFT_PASS | YES (F-17 no block) |
| 8 | Slack / Telegram / email | SOFT_PASS | YES (TG notify OFF) |
| 9 | Portal / client delivery | SOFT_PASS | YES (website-only thinner) |
| 10 | Ultimatrix + live | SOFT_PASS | Soft-home ready |

**FAIL count:** 0 · **BLOCKED:** 0 · **SOFT_PASS:** 10/10

## End-to-end factory path (proven)

1. Catalog/pricing honest (SERVICE+DOCS, intro promo live)  
2. Manual IBAN checkout → mark-sent → admin confirm  
3. Invoice as `payment_receipt` (no firma → by design)  
4. Fulfillment dispatch → handlers → artifacts (staging: 3)  
5. Client notify path: email/Slack; Telegram admin optional OFF  
6. Portal/docs for setup/consulting SKUs; website-only = thinner (F-14)

## Intentionally OFF (not bugs)

- Stripe LIVE, formal eFaktura — §C Marko P2  
- Live lead harvest, cold outreach send, ads sync  
- `adminTelegramNotify=false` (F-12)

## Open (non-blocking soft start)

| ID | Note |
|----|------|
| F-02 | DNS A → soft home + certbot |
| F-05 | Ultimatrix after public HTTPS |
| F-10 | Support FAQ → `ai_rag_chunks` |
| F-11 | fulfillment-map QA false FAIL |
| F-13 | `/dashboard/crm` missing |
| F-14…F-17 | portal/analytics nits |
| F-19/F-20 | harvest/Instantly — don’t enable on €200 |

## Verdict sentence

**Sistem može da radi soft start:** klijent plati IBAN → fabrika startuje → isporuka artifacta. Kompletna fabrika po modulima = SOFT_PASS; javni domen + kartice = Marko (DNS + P2).
