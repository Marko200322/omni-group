# STATUS-KANON — jedna lista za ceo projekat

**Datum:** 2026-12-10 (PR #27 merge-ovan, CI 6/6 zeleno, lokalni E2E 23/23; **produkcija ugašena** — novi server čeka)  
**Pravilo vlasnika:** lansiranje = ručna **IBAN** uplata; firma (RS) podaci u env + PayPal/Wise = **P2**. Stripe izbačen (ne onboarduje RS firme). Sve ostalo ispod.

**Realnost 2026-12-10:**
- Produkcija: **nema**. `164.68.127.15` je namerno ugašen; novi server nije zakupljen (preporuka Contabo VPS 8 / 24 GB — [`OMNI-FACTORY.md`](./OMNI-FACTORY.md) §E). F-01…F-05 se ponovo dokazuju.
- Kod: `feat/phase10-outreach-send-enabled` (PR #27 merge-ovan 2026-12-10). CI 6/6 zeleno, lokalni E2E 23/23 paketa. `main` zastareo.
- Migracije: `049`–`050` **nisu** puštene na prod (prod baza ne postoji dok nema servera) — idu kroz prvi deploy.
- Novac: prva prava uplata **nije** stigla (M0 gate otvoren). Budžet **€600/mes** ([`PLAN-FINANSIRANJA.md`](./PLAN-FINANSIRANJA.md)).
- Nemačka: outreach izgrađen (2026-06), **nikad izvršen**; cold send ostaje OFF.
- Env za lansiranje: [`LAUNCH-ENV-CHECKLIST.md`](./LAUNCH-ENV-CHECKLIST.md).

**Održavanje:** posle svake sesije ažuriraj ovaj fajl + `node scripts/test-ultimatrix.mjs` + `.\scripts\audit-empty-keys.ps1` + `.\scripts\audit-prod-autonomous.ps1`.  
**Agent rule:** `.cursor/rules/ultimatrix-evidence.mdc` — nema PASS bez `docs/evidence/ultimatrix-LATEST.txt` + sha256.

**Komercijalna istina (2026-10-09, istorijski — pre gašenja servera):** Ultimatrix **PASS** · GTM **CONDITIONAL** (Stripe **TEST**) · Intro **−18%** first 50 → full list · M6 “more for less” prices live ([`GROK47-PRICING-APPLIED-20261009.md`](./evidence/GROK47-PRICING-APPLIED-20261009.md)) · SERVICE + DOCS on `/pricing` · **23** base paketa × 50 industrija = **1150** SKU.  
Dokaz: [`evidence/ultimatrix-FULL-20261020.txt`](./evidence/ultimatrix-FULL-20261020.txt) · [`evidence/ultimatrix-LATEST.txt`](./evidence/ultimatrix-LATEST.txt) · [`evidence/DONE-EXCEPT-MARKO-P2-20261009.md`](./evidence/DONE-EXCEPT-MARKO-P2-20261009.md) · [`evidence/_thousand-quality-rerun2-20261020.txt`](./evidence/_thousand-quality-rerun2-20261020.txt).

**Indeks (ne dupliraj stavke drugde):**

| Dokument | Uloga |
|----------|--------|
| **[`OMNI-FACTORY.md`](./OMNI-FACTORY.md)** | Fabrika: §A zatvoreno / §B šta fali / soft start — **čitaj pre ponovnog audita** |
| **Ovaj fajl** | Jedina lista stavki P0–P3 + LIVE |
| [`generated/EMPTY-KEYS.md`](./generated/EMPTY-KEYS.md) | Auto: prazni vs popunjeni ključevi |
| [`ADMIN-JEDNA-LISTA.md`](./ADMIN-JEDNA-LISTA.md) | Kratki admin pregled → link ovde |
| [`REPO-STATUS-NOW.md`](./REPO-STATUS-NOW.md) | Snapshot LIVE slojeva |
| [`evidence/PROJECT-GAP-AUDIT-20261007.md`](./evidence/PROJECT-GAP-AUDIT-20261007.md) | Brutal gap audit (fulfillment PASS / GTM CONDITIONAL) |
| [`OMNI-PHASE-1-8-STATUS.md`](./OMNI-PHASE-1-8-STATUS.md) | Problem Hunter tehnički backlog |
| [`FAZA-4-BACKLOG-ISSUES.md`](./FAZA-4-BACKLOG-ISSUES.md) | F4 product backlog |
| [`FAZA-6-BACKLOG.md`](./FAZA-6-BACKLOG.md) | K8s / Faza 6 epic |

**Status vrednosti:** `DONE` · `READY` · `TI` · `BLOCKED` · `DEFERRED` · `CANCELLED` · `N/A`

---

## LIVE — potvrđeno (ne diraj)

| ID | Šta | Dokaz |
|----|-----|-------|
| LIVE-01 | Site + API · M6 · full | **OFF (2026-12-10)** — `164.68.127.15` namerno ugašen; novi server + DNS = OMNI-FACTORY F-01/F-02 |
| LIVE-02 | Fulfillment **1150/1150 HARD PASS** (23 pkg × 50 industries, all `checklistScore=100`) | [`evidence/_thousand-quality-rerun2-20261020.txt`](./evidence/_thousand-quality-rerun2-20261020.txt) · CSV `fulfillment-matrix-prod-20x50-HARD-20261006.csv` · verdict [`FULL-REPO-PASS-VERDICT-20261007.md`](./evidence/FULL-REPO-PASS-VERDICT-20261007.md) |
| LIVE-03 | Stripe **TEST** + prices + webhook (**ne LIVE**) | istorijski; Stripe izbačen iz plana (RS) — vidi P2-02 |
| LIVE-04 | Instantly + Resend + Hunter + OpenRouter + Apify | SET |
| LIVE-05 | Apollo · NeverBounce · ZeroBounce · Snov · D-ID · HeyGen · Cartesia | SET |
| LIVE-06 | SMTP enabled · invoice PDF path | Resend attach + SMTP fallback |
| LIVE-07 | Zoom **join URL** (support/sales/marketing) | KLJUCEVI sekcija 10 |
| LIVE-08 | GitHub `main` protection · VPS backup | DONE |
| LIVE-09 | Rollback owner | [`ROLLBACK-OWNER.md`](./ROLLBACK-OWNER.md) · Marko Kosic |
| LIVE-10 | Email DNS: Resend DKIM + SPF na `send.` | SET |
| LIVE-11 | n8n outreach stub + guardrails | PASS, **nije live send** |
| LIVE-12 | Legal stranice u kodu | terms/privacy/refund/impressum/cookies |
| LIVE-13 | Redizajn UI | **CANCELLED** — vidi P3-C01 |
| LIVE-14 | Public catalog SSOT | `/pricing` `/products` `/services` checkout — `getPublicListPriceEur` · 23/23 MATCH 2026-10-20 (catalog grew to 23) |
| LIVE-15 | Prod schema 038–042 | stripe idempotency · outbound DLQ · orgs · dual currency · RBAC |
| LIVE-16 | Lead machine: analysis pack → gate → hot-only hunt | shipped + SafeDeploy; live harvest **OFF** dok `LEAD_LIVE_HARVEST_ON_KICKOFF` (Marko) — [`lead-machine-analysis-hunt-smoke-20261007.md`](./evidence/lead-machine-analysis-hunt-smoke-20261007.md) |
| LIVE-17 | Gap audit + full-repo verdict | [`PROJECT-GAP-AUDIT-20261007.md`](./evidence/PROJECT-GAP-AUDIT-20261007.md) — fulfillment PASS · GTM CONDITIONAL |
| LIVE-18 | **Ultimatrix** monorepo gate (hashed PASS) | `node scripts/test-ultimatrix.mjs` → [`evidence/ultimatrix-FULL-20261020.txt`](./evidence/ultimatrix-FULL-20261020.txt) · [`evidence/ultimatrix-LATEST.txt`](./evidence/ultimatrix-LATEST.txt) · agent proof [`evidence/ULTIMATRIX-AGENT-PROOF-20261009.md`](./evidence/ULTIMATRIX-AGENT-PROOF-20261009.md) · rule `.cursor/rules/ultimatrix-evidence.mdc` |
| LIVE-19 | Intro −15% /50 + commercial companion + support AI solver on VPS | promo API active 50/50 · `COMPANION_OK` / `SUPPORT_AI_OK` / `INTRO_OK` · [`DONE-EXCEPT-MARKO-P2-20261009.md`](./evidence/DONE-EXCEPT-MARKO-P2-20261009.md) |
| LIVE-20 | Public package honesty **SERVICE + DOCS** (not PDF-pack theater) | SafeDeploy **EXIT 0** [`_tmp-safedeploy-honesty-labels-20261009.txt`](./evidence/_tmp-safedeploy-honesty-labels-20261009.txt) · live `/pricing` has `audit engagement`, zero `consulting PDF pack` |

---

## P0 — Pre „sve spremno“ (ti: DNS / UI / E2E)

| ID | Stavka | Status | Owner | Blokira | Runbook / skripta |
|----|--------|--------|-------|---------|-------------------|
| P0-01 | **DMARC** TXT u Spaceship | DONE | Agent | cold outbound | Spaceship API 2026-09-20 · `_dmarc` TXT verified |
| P0-02 | Resend Domains → **Verify** (send-only) | DONE | Agent | email deliverability | API: receiving disabled; DKIM+SPF DNS OK; sending enabled |
| P0-03 | Instantly warmup + env flag | DONE | Agent | cold outbound | `warmupComplete=true` na prod; Instantly nalog **expired** (402) — upgrade plan pre stvarnog cold send-a |
| P0-04 | **Slack** webhook — kontakt form | DONE | Agent | notify | SET + deploy 2026-09-20 · webhook test OK |
| P0-05 | **Slack** webhook — ops (uplate/fulfillment) | DONE | Agent | notify | SET + deploy 2026-09-20 · webhook test OK |
| P0-06 | **Mystery shopper** + 1 Confirm → PDF u inboxu | DONE | Agent | invoice E2E dokaz | 2026-10-09: `e2e-billing-prod` PASS fulfillment+3 artifacts ([`_tmp-mystery-shopper-e2e-20261009.txt`](./evidence/_tmp-mystery-shopper-e2e-20261009.txt)); stari Gmail IMAP `INV-202609-0879.pdf` |
| P0-07 | **Legal counsel** sign-off | TI | Ti | formalni go-live | stranice već u kodu |

**P0 progress:** 6 / 7 DONE (preostaje P0-07 legal)

---

## P1 — Deploy queue (agent zatvorio)

| ID | Stavka | Status | Owner | Blokira | Napomena |
|----|--------|--------|-------|---------|----------|
| P1-01 | Paketi × industrije (`package-industry-problems`) | DONE | JA | — | commit `c9f32d9` |
| P1-02 | Maintenance tier-i + Stripe checkout linija | DONE | JA | — | testovi prolaze |
| P1-03 | BFF `package-context` + `DeliverableQuotePanel` | DONE | JA | — | prod 2026-09-17 |
| P1-04 | `InvoiceHistoryPanel` + BFF `/billing/invoices` | DONE | JA | — | prod 2026-09-17 |
| P1-05 | **Problem Hunter** modul (API MVP) | DONE | JA | — | `/api/v1/problem-hunter/*` |
| P1-06 | Migracija **`037`–`042`** na prod VPS | DONE | JA | — | 037 applied 2026-09-17; 038–042 applied 2026-09-24 |
| P1-07 | **Git commit + push** svih P1 izmena | DONE | JA | — | `c9f32d9` → origin |
| P1-08 | **Deploy** na prod | DONE | JA | — | SafeDeploy + migrate rebuild (stari server) |
| P1-09 | Launch fixes PR #27 (security, fulfillment, migracija `050`, E2E 23/23) | DONE | JA | — | merge 2026-12-10 · CI 6/6 |
| P1-10 | Novi server: deploy + migracije kroz **`050`** + checklist §4 smoke | BLOCKED | JA + Ti | lansiranje | čeka server (F-01) i DNS (F-02) · runbook [`DEPLOY-NEW-SERVER.md`](./DEPLOY-NEW-SERVER.md) |

**P1 progress:** 9 / 10 DONE (P1-10 čeka server)

**Dashboard:** https://omnigrouptech.com/dev/status (admin login)

---

## P2 — NA KRAJU (posle P0 + P1)

| ID | Stavka | Status | Owner | Napomena |
|----|--------|--------|-------|----------|
| P2-01 | Firma (registrovana u RS) — `COMPANY_LEGAL_NAME`, `COMPANY_TAX_ID`, `COMPANY_ADDRESS` (+ `NEXT_PUBLIC_*`) | TI | Ti | bez toga fakture su `payment_receipt`; vidi [`LAUNCH-ENV-CHECKLIST.md`](./LAUNCH-ENV-CHECKLIST.md) |
| P2-02 | Stripe **LIVE** + kartica smoke | CANCELLED | — | Stripe ne onboarduje RS firme |
| P2-03 | PayPal Business | TI | Ti | prvi online kanal posle IBAN-a; ključevi prazni |
| P2-04 | Wise Business | TI | Ti | EUR prijem / SEPA; ključevi prazni |
| P2-05 | Kriptoman API | DEFERRED | Ti | ključevi prazni |
| P2-06 | `FINANCE_URL` aggregator | N/A | — | namerno prazan |

**Redosled P2:** P2-01 → P2-03/P2-04 → P2-05 (opciono)  
**Marko tool:** `.\scripts\marko-p2-finish.ps1` → exit 0 → `.\scripts\deploy-from-local-secrets.ps1 -SafeDeploy`  
**Zaštita:** SafeDeploy **blokira** `sk_live_` bez firme + `pk_live_` + `whsec_`.

---

## P3 — Opciono / kasnije

### P3-A · Enrich / outbound (ključevi)

| ID | Stavka | Status | Kada |
|----|--------|--------|------|
| P3-A01 | `LUSHA_API_KEY` | READY | env wired — paste key in deploy.config |
| P3-A02 | `TAVILY_API_KEY` | READY | env wired — paste key in deploy.config |
| P3-A03 | `ZOOMINFO_API_KEY` | READY | env wired — paste key in deploy.config |
| P3-A04 | Cold outbound send **ON** | BLOCKED | Instantly nalog **expired (402)** — upgrade plan; send stays OFF |
| P3-A05 | Live **n8n** workflow import | READY | `.\scripts\import-n8n-workflow.ps1` validates JSON; live import needs `N8N_*` |
| P3-A06 | Ads budžet €200–300 | TI | marketing odluka |

### P3-B · Integracije (M4/M5+ external AI stack)

Clay · Salesforge · Intercom · Sierra · Make · n8n API · Ramp · Vic.ai · Jasper · Predis · Devin · Replit Agent · CrewAI · LangChain — **READY** u `deploy-config-env.ps1` (fail-closed dok je ključ prazan). Puna lista EMPTY: [`generated/EMPTY-KEYS.md`](./generated/EMPTY-KEYS.md).

### P3-C · Video / avatar advanced

| ID | Stavka | Status |
|----|--------|--------|
| P3-C01 | Zoom OAuth API (`ZOOM_ACCOUNT_ID`…) | READY — join linkovi rade; OAuth čeka ključeve |
| P3-C02 | Live call avatar (Recall, HeyGen Live, Deepgram…) | READY — stub ON; live chain čeka ključeve |

### P3-D · Infra / ops

| ID | Stavka | Status |
|----|--------|--------|
| P3-D01 | Staging VPS | TI — treba drugi server |
| P3-D02 | Uptime monitoring | DONE — keep-warm */5 + Slack + `/status` + `/api/health/live` |
| P3-D03 | Plausible analytics | READY — `plausibleDomain` u deploy.config; prazno = nema script |
| P3-D04 | GitHub CI **required checks** na `main` | BLOCKED — nema `gh auth` na ovoj mašini; protection rule već postoji |
| P3-D05 | DMARC `p=quarantine` (posle monitor faze) | TI — DNS |
| P3-D06 | Nest TypeORM prod | **N/A** — Nest nije u live Docker |

### P3-E · Product backlog (detalji u linked docovima)

| ID | Stavka | Status | Doc |
|----|--------|--------|-----|
| P3-E01 | Problem Hunter cross-source dedup (Faza 7) | DONE | company+category + text prefix · 2026-09-17 |
| P3-E02 | F4-6 AI / email / upload proširenja | DEFERRED | [`FAZA-4-BACKLOG-ISSUES.md`](./FAZA-4-BACKLOG-ISSUES.md) |
| P3-E03 | Faza 6 K8s / observability / vector DB / GPU | DEFERRED | [`FAZA-6-BACKLOG.md`](./FAZA-6-BACKLOG.md) |
| P3-E04 | Nivo 3 vision / PDF aligned review | DEFERRED | [`NIVO-3-MASTER-CHECKLIST.md`](../NIVO-3-MASTER-CHECKLIST.md) |
| P3-E05 | YouTube/Celery pipeline prod ključevi | DEFERRED | [`tools/youtube-pipeline/RUNBOOK.md`](../tools/youtube-pipeline/RUNBOOK.md) |
| P3-E06 | Ručno odobrenje cena (ako ≠ M6 anchor) | DONE | `GET /api/v1/billing/catalog-quality` |

### P3-F · Repo higijena

| ID | Stavka | Status |
|----|--------|--------|
| P3-F01 | Obriši `scripts/_tmp_nb_profile*` (temp) | DONE | 2026-09-17 |
| P3-F02 | Disk C: ≥5 GB za pun [`verify-monorepo.ps1`](../scripts/verify-monorepo.ps1) (job **`python`** / **`Python (Doslednost dok + pytest)`** — [`GIT-BRANCH-PROTECTION.md`](./GIT-BRANCH-PROTECTION.md); **`apps/omnigroup-web`** osim **`-SkipOmnigroupWeb`**; posle servisa **`npm run smoke:all`**) | DEFERRED — lokalno |
| P3-F03 | CEO checklist zastareli `[ ]` → uskladiti | DONE | kanon banner u CHECKLIST-CEO · 2026-09-17 |

### P3-G · Otkazano

| ID | Stavka | Status | Napomena |
|----|--------|--------|----------|
| P3-G01 | **Redizajn UI** (GPT slike, preview) | **CANCELLED** | folder obrisan 2026-09-17 |

---

## Safety locks

| Lock | Vrednost |
|------|----------|
| Stripe mode | N/A — Stripe izbačen (P2-02 CANCELLED); `PAYMENTS_MODE=manual` na lansiranju |
| Cold outbound send | Novi server: `OUTREACH_SEND_ENABLED=false` (ne paliti). Stari prod je imao `sendEnabled=true` (2026-10-09), ali bez dokaza o poslatim mejlovima; Instantly 402. |
| `factoryPhaseAuto` | **false** |
| `AUTONOMY_AUTO_DEPLOY` | **false** |
| `PHASE` | **v2** (ne K8s) |
| Lead rollout | **F3** (F5 ne forsirati) |
| `LEAD_LIVE_HARVEST_ON_KICKOFF` | **OFF** na prod — analysis shipuje; live hot harvest čeka Marko flag |

---

## Brzi redosled rada

```
Novi server (F-01) → DNS (F-02) → deploy + migracije do 050 (F-03) → mystery shopper (F-04) → Ultimatrix (F-05)
→ prva prava IBAN uplata (M0) → PayPal/Wise (P2-03/04)
Lead harvest / outreach / DE cold mejl: OFF dok nema prve uplate i pravnog mišljenja
```

**Engineering audit:** Phases 1–9 → `docs/engineering/master-audit.md` (fix faza tek posle odobrenja).  
**Gap audit:** [`evidence/PROJECT-GAP-AUDIT-20261007.md`](./evidence/PROJECT-GAP-AUDIT-20261007.md).

---

## Napomena: CHECKLIST-CEO-SISTEM.md

Istorijski checkboxi mogu biti zastareli. **Kanonski status = ovaj fajl.**

| CEO stavka | Kanonski status |
|------------|-----------------|
| Rollback owner | **DONE** → LIVE-09 |
| Fulfillment matrix | **DONE** → LIVE-02 (1150/1150 HARD, ne 850) |
| Stripe/PayPal/Wise live | **P2** (Stripe još TEST) |
| Lead live harvest | Marko flag `LEAD_LIVE_HARVEST_ON_KICKOFF` |
| GitHub prv push / Resend lokal / agregatori | verovatno **DONE** na prod — proveri pre `[x]` |
| Staging deploy | **P3-D01** |

---

*Poslednja izmena: 2026-12-10 — produkcija ugašena (novi server čeka); PR #27 merge-ovan, CI 6/6, E2E 23/23; migracija 050 čeka prod; budžet €600; Stripe izbačen.*
