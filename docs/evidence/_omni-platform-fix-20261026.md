# OMNI platform fix — logout revoke + portfolio API dedupe

Generated: 2026-10-26  
Host: `164.68.127.15` (:3010 web, :3000 API)  
Deploy: `deploy-soft.ps1` SafeDeploy SkipTls exit=0

## What changed

1. **Logout invalidates stolen cookies** — `POST /api/v1/auth/session-active` checks refresh token; web middleware + `getServerSession` reject sealed `og_session` after Atina logout revoke.
2. **Public portfolio API collapses soft-republish families** — `listPublishedClientSitesIndex` returns one site per payment-hash family (`meta.softRepublishesHidden`).

Not changed: Marko P2 firma/VAT/Stripe LIVE; prices.

## Live probe (2026-10-25T23:59:29Z)

| Check | Status | Evidence |
|-------|--------|----------|
| portfolio_api_dedupe | **PASS** | sites=33 families=33 multi=0; meta rawFetched=71 softRepublishesHidden=38 |
| session_active_endpoint | **PASS** | invalid refresh → `{ active: false }` HTTP 200 |
| logout_blocks_stolen_cookie | **PASS** | logout 200; resent pre-logout cookie → dashboard **307** `/login?next=%2Fdashboard` |

## Unit

- `public-site.test.ts` — `dedupeClientSiteFamilies` PASS (7 tests)

JSON twin: `_omni-platform-fix-20261026.json`
