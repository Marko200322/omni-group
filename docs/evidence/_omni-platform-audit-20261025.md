# OMNI â€” dodatna provera platforme (AUDIT ONLY)

Generated: 2026-10-25T21:21:21.302Z  
API: `http://164.68.127.15:3000` Â· Web: `http://164.68.127.15:3010`  
**No code / price / Stripe / prod data changes in this task.**

## Summary

| Check | Verdict |
|-------|---------|
| Auth login/register/verify/reset | **PASS** |
| Unauthorized dashboard/admin access | **PASS** |
| Logout / CSRF / isolation | **PASS_WITH_GAPS** |
| Portfolio duplicates | **PASS_WITH_GAPS** |
| Industry landings | **SAMPLE_ONLY** |
| Contact form | **PASS_WITH_GAPS** |
| Mobile / OMI | **PASS_WITH_GAPS** |
| Legal vs business data | **PASS_WITH_GAPS** |

## 1) Auth
- [PASS] login_page: GET http://164.68.127.15:3010/login â†’ 200
- [PASS] register_page: GET http://164.68.127.15:3010/register â†’ 200
- [PASS] admin_login: POST /auth/login â†’ 200 token=true
- [PASS] bad_password_rejected: wrong password â†’ 401
- [PASS] register: POST /auth/register â†’ 201 email=audit-1792963284112@example.com
- [PASS] forgot_password_endpoint: POST /auth/forgot-password â†’ 200 body={"success":true,"data":{"message":"If this email exists, a reset link was sent"},"message":"Success"}
- [PASS] verify_email_endpoint: GET /auth/verify-email/:token (invalid) â†’ 401 body={"success":false,"error":{"code":"AUTHENTICATION_ERROR","message":"Invalid verification token"}}
- [PASS] forgot_password_page: GET /forgot-password â†’ 200
- [PASS] reset_password_page: GET /reset-password â†’ 200

## 2) Unauthorized access
Web:
- [PASS] /dashboard â†’ 307 /login?next=%2Fdashboard
- [PASS] /dashboard/projects â†’ 307 /login?next=%2Fdashboard%2Fprojects
- [PASS] /dashboard/documents â†’ 307 /login?next=%2Fdashboard%2Fdocuments
- [PASS] /dashboard/orders â†’ 307 /login?next=%2Fdashboard%2Forders
- [PASS] /admin â†’ 307 /login?next=%2Fadmin
- [PASS] /admin/billing â†’ 307 /login?next=%2Fadmin%2Fbilling
API:
- [PASS] /billing/fulfillment/jobs â†’ 401
- [PASS] /documents â†’ 401
- [PASS] /admin/overview â†’ 401

## 3) Session / CSRF / isolation
- [PASS] web_cookie_login: cookie=true
- [PASS] csrf_cookie_present: og_csrf on login Set-Cookie=true
- [PASS] csrf_protects_logout: POST /api/auth/logout without x-csrf-token â†’ 403
- [PASS] logout_with_csrf: POST /api/auth/logout with x-csrf-token â†’ 200; clears og_session=true
- [PASS] session_after_logout_browser: browser drops cleared cookies â†’ dashboard 307 loc=/login?next=%2Fdashboard
- [GAP] session_token_reuse_after_logout: resent pre-logout og_session â†’ dashboard 200 loc=null (cookie clear works; signed session still accepted until exp if stolen)
- [PASS] client_isolation_jobs: fresh client jobs=0 http=200; admin jobs=50 http=200
- [NOT_PROBED_LIVE] session_expiry: No short-TTL session available in audit window â€” needs timed wait or config inspection (not mutated).

## 4) Portfolio duplicates
- [PASS] exact_url_duplicates: sites=71 uniqueUrls=71 exactUrlDups=0
- [PASS] exact_slug_duplicates: uniqueSlugs=71 exactSlugDups=0
- [CONFIRMED_SOFT_REPUBLISH] soft_republish_families: families=33; multi=beauty-studio-2d67b127fd9dÃ—20; marketing-studio-d93706320442Ã—20 â€” Near-duplicates share payment hash prefix; portfolio UI dedupes for display. Raw API still lists republishes.

## 5) Industry landings (sample)
- solutions index HTTP 200; linksFound=48
- admin-support-administrative-support: HTTP 200 mojibake=0 utfBroken=false hints=none  Administrative Support (Admin Support) Â· Omni Group Tech Omni Group Tech Home Platform Solutions Portfolio Pricing Expe
- admin-support-executive-assistant: HTTP 200 mojibake=0 utfBroken=false hints=none  Executive Assistant (Admin Support) Â· Omni Group Tech Omni Group Tech Home Platform Solutions Portfolio Pricing Expert 
- admin-support-travel-management: HTTP 200 mojibake=0 utfBroken=false hints=none  Travel Management (Admin Support) Â· Omni Group Tech Omni Group Tech Home Platform Solutions Portfolio Pricing Expert se
- agriculture-aquaculture: HTTP 200 mojibake=0 utfBroken=false hints=none  Aquaculture (Agriculture) Â· Omni Group Tech Omni Group Tech Home Platform Solutions Portfolio Pricing Expert services C
- agriculture-fertilizer: HTTP 200 mojibake=0 utfBroken=false hints=none  Fertilizer (Agriculture) Â· Omni Group Tech Omni Group Tech Home Platform Solutions Portfolio Pricing Expert services Co
- agriculture-seed-supplier: HTTP 200 mojibake=0 utfBroken=false hints=none  Seed Supplier (Agriculture) Â· Omni Group Tech Omni Group Tech Home Platform Solutions Portfolio Pricing Expert services
- ai-data-artificial-intelligence: HTTP 200 mojibake=0 utfBroken=false hints=none  Artificial Intelligence (AI &amp; Data) Â· Omni Group Tech Omni Group Tech Home Platform Solutions Portfolio Pricing Exp

## 6) Contact
- Page HTTP 200 hasForm=true consentField=true
- [WARN] invalid_email: HTTP 429 error=rate_limited
- [WARN] consent_required: HTTP 429 error=rate_limited
- [WARN] message_too_short: HTTP 429 error=rate_limited
- Audit submit â†’ 429: {"ok":false,"error":"rate_limited","retryAfterSec":2808}


### Contact validation (earlier same-day probe, before rate limit)
From run `2026-10-25T21:17:06.906Z` (same host, before IP rate limit):
- consent_required → HTTP 400 `consent_required` PASS
- message_too_short → HTTP 400 `message_too_short` PASS
- Later window: all contact POSTs → 429 `rate_limited` (spam protection evidence)
## 7) Mobile / OMI
- [PASS] viewport_meta: home viewport meta=true
- [PASS] dashboard_gate: unauth /dashboard â†’ 307
- [PASS] omi_public_widget: Home HTML scanned for Omi markers (visual mobile QA still needed in browser).
- [NOT_PROBED_VISUAL] mobile_browser_qa: No device lab / Playwright mobile viewport run in this audit task.

## 8) Legal
- sellerVatReadyInDeployConfig=false
- /legal/terms: HTTP 200 omni=true vat/legalMention=false placeholder=false
- /legal/privacy: HTTP 200 omni=true vat/legalMention=true placeholder=false
- /legal/cookies: HTTP 200 omni=true vat/legalMention=false placeholder=false
- /legal/impressum: HTTP 200 omni=true vat/legalMention=true placeholder=false
- /legal/refund: HTTP 200 omni=true vat/legalMention=false placeholder=false

## Confirmed defects / gaps (for later fix â€” not changed now)
1. Soft-republish portfolio families still exist in **API raw list** (UI already collapses). Exact URL/slug dups = 0.
2. Logout clears `og_session` cookie (browser OK) but **resent stolen cookie still opens dashboard** until JWT/session exp â€” no server denylist observed.
3. Legal/VAT impressum cannot be â€œcompleteâ€ until Marko P2 companyLegalName + TaxId (`sellerVatReadyInDeployConfig=false`).
4. Visual mobile QA and full landing grammar pass **not done** (sample only; 0 mojibake in sample).
5. Session TTL expiry not live-timed.
6. Contact: validation PASS earlier same day (`consent_required`, `message_too_short`); later window all POSTs `429 rate_limited` (spam control). Happy-path persistence/notify not re-confirmed under limit.

JSON: `C:\dev\omni group\docs\evidence\_omni-platform-audit-20261025.json`

