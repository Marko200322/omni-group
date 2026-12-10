# Factory soft-start green light (2026-10-26)

**Verdict: `SOFT_START_PASS`** — IBAN / soft GTM.  
**Not claimed:** Stripe LIVE · firma/VAT · PayPal/Wise/Kriptoman · GTM card charges.

Nested agents + fresh Ultimatrix + live HTTPS probes. Stripe/firma deliberately out of scope (Marko P2).

---

## Nested agent results

| Agent | Verdict | ID |
|-------|---------|-----|
| Live API catalog | `LIVE_API_PASS` | [Live API](f0eac03e-797f-4dac-a11a-907e15f83bc5) |
| Live web routes | `LIVE_WEB_PASS` | [Live web](096a7d35-deac-4bd7-a4f0-95e15c0a7d19) |
| §A evidence files on disk | `EVIDENCE_STACK_OK` | [Evidence cite](f84b33e9-0369-4bad-b72a-3bf3ea098c32) |
| Soft fulfillment evidence | `FULFILLMENT_SOFT_PASS` | [Fulfillment](ee54bd01-5765-47ad-b235-e4371db9e947) |

## Fresh local gate (this run)

| Gate | Result | Evidence |
|------|--------|----------|
| Ultimatrix | **PASS** exit=0 · 61/61 · honesty ok · catalog ok | `docs/evidence/ultimatrix-FULL-20261026.txt` + `.json` |

## Fresh live HTTPS (this run)

| Check | Result |
|-------|--------|
| `api.omnigrouptech.com/health` | 200 · db/redis up |
| `omnigrouptech.com/api/health` | 200 · atina.ok |
| Catalog | **23** base · **50** industries · **1150** SKUs |
| Intro promo | **−18%** · 49/50 slots left |
| Marketing + legal routes | all **200**; `/dashboard` **307→login** |
| `/pricing` U+FFFD | **0** |
| OAuth providers | `[]` honest until Marko client IDs |
| Portfolio client-sites | **33** unique families |

## Prior soft fulfillment (cited, not re-run HARD 1000×)

| Evidence | Proof |
|----------|-------|
| `_portfolio-full-20261025-gtm/` | **23/23** IBAN checkout + fulfillment completed |
| `_portfolio-multi-20261025-0013/` | **103/103** scored completed |
| Auth `_auth-register-reset-oauth-20261026/` | register / reset / 2FA setup PASS |
| `_auth-interactive-browser-20261026.*` | AUTH_INTERACTIVE_PASS |

## Honest WARN (does not block IBAN soft start)

| Item | Reality |
|------|---------|
| Solutions count copy vs API | Marketing `/solutions` still says **906**; live `GET …/public-site/solutions` `meta.total` = **406**. Do not treat 906 as proven from this API endpoint today. |
| Catalog honesty fields | Public catalog JSON is counts/sample only (honesty covered by Ultimatrix web-delivery-honesty suite, not this JSON). |
| OAuth social login | Wired; buttons off until Marko sets Google/GitHub secrets. |
| Open soft noise (non-blocking) | F-12 Telegram OFF · F-17 sim analytics UI · F-18 git main lag · F-19 harvest unproven · F-20 Instantly 402 |

## Explicitly OUT (Marko)

- P2-01 firma / VAT / address  
- P2-02 Stripe **LIVE** + card smoke  
- P2-03…05 PayPal / Wise / Kriptoman  

---

**Green light meaning:** soft home can take IBAN/manual soft start traffic with factory delivery proven. **Not** “charge cards / publish legal entity.”
