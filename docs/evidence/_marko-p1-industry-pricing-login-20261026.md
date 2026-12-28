# Marko P1 — industry grammar + pricing + login/dashboard (2026-10-26)

**No redesign. No Stripe/firma P2. No random rewrite of 906 pages.**

## 1) Industry catalog grammar (P1)

**Bug:** template said `Add a ${work}-specific package` → “Add a Administrative Support-specific package”.

**Fix (generator only):** `apps/omnigroup-web/src/lib/vertical-landing-copy.ts`
- `indefiniteArticle` / `withIndefiniteArticle` → **an** Administrative…
- Closers + SaaS line now bind **category pain frames** + **capability SKU recommendation** (`recommendSkusForIndustry`) so niches do not share one empty “this niche” filler.
- Soft SafeDeploy applied.

**Live check:** 29 `/solutions/*` samples — `Add a [AEIOU]` = **0**. Unit: `apps/omnigroup-web/scripts/test-vertical-landing-copy.mjs` PASS.

## 2) Pricing SKUs (P1)

List anchors in `base-deliverable-catalog.ts` (intentional):

| SKU | List € | Notes |
|-----|--------|--------|
| setup-quick (Quick setup) | **690** | matches `/pricing` |
| setup-full (Full onboarding) | **1590** | matches `/pricing` as 1,590 |
| setup-custom (Production runbook) | **1290** | matches `/pricing` as 1,290 |
| audit (Technical audit) | **890** | same list as integration **by design** |
| integration (Custom integration) | **890** | intentional twin consulting anchor |

`POST /api/v1/billing/quote` returns the same **anchorEur**; `subtotalEur` is **market-priced** (dynamic pricing by design — not a catalog typo).

Evidence JSON: `_marko-pricing-sku-20261026.json` · verdict `PASS_PRICES_INTENTIONAL`.

## 3) Login + dashboard (browser)

Interactive browser on `https://omnigrouptech.com`:

| Step | Result |
|------|--------|
| Login admin | **PASS** → `/admin` Operator overview |
| `/dashboard` | **PASS** Welcome, Admin · Orders/Projects/Documents nav |
| `/dashboard/projects` | **PASS** live completed modules |
| `/dashboard/orders` | **PASS** order list populated |
| `/dashboard/documents` | **PASS** payment_receipt rows (honest VAT path until P2) |

Unauth gates (probe): dashboard routes **307 → login** PASS (`_omi-portal-ready-20261026.*`).

## 4) OMI two industries (+ retail)

`node scripts/probe-omi-portal-ready.mjs` exit=0:

- healthcare **PASS** (hits audit/landing/sales-enablement, price+ctx)
- construction **PASS** (hits integration/workflow-design, price+ctx)
- retail **PASS** (hits reputation-management, price+ctx)

## Still Marko / later

- Stripe LIVE + firma/VAT = **P2**
- Full 906 editorial rewrite = not done (generator fix only)
- Email verification end-to-end inbox = not claimed here (register API 201 PASS)
