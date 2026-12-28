# Interactive browser auth proof (post-login) — 2026-10-26

Host: `https://omnigrouptech.com`  
Method: Cursor IDE browser — fill login form, follow session (not mere public redirects).

## Matrix

| Test | Expected | Result | Proof |
|------|----------|--------|-------|
| Admin → `/admin` | Allowed | **PASS** | After form login → Operator overview · `admin@atina.io` · Factory M6 |
| Admin → `/dashboard` | Correct client shell | **PASS** | `Welcome, Admin` · Active projects **5** · email shown |
| Logout → `/dashboard` | Re-login | **PASS** | POST `/api/auth/logout` 200 → navigate `/dashboard` → `login?next=%2Fdashboard` |
| Client A → `/dashboard` | Own data only | **PASS** | Form login → `Welcome, iso-a` · Active projects **0** · docs “No documents yet” (admin had many INV-*) |
| Client A → `/admin` | 307 / denied | **PASS** | Navigate `/admin` landed on `/dashboard` (middleware redirect) |
| Client A → Client B ticket | Denied | **PASS** | B created ticket `4842a101-…` “ISO B private ticket”; A list=0; A UI Support “No tickets yet”; A GET ticket → 404 |
| Client A → admin fulfillment job | Denied | **PASS** | A GET admin job id → **404** `Fulfillment job not found` (no leak) |

## Accounts used

- Admin: `admin@atina.io` (deploy.config)
- Client A: `iso-a-1792978722799@example.com` / `IsoTest1!`
- Client B: `iso-b-1792978733476@example.com` / `IsoTest1!` (ticket owner only)

## API companion (same session identities)

- B `POST /api/v1/support/tickets` → **201** id `4842a101-057d-4245-a270-7b261a616d3d`
- A list tickets → **0**; A get B id → **404**
- See `_auth-isolation-api-20261026.json` / `_auth-browser-creds-20261026.json` (no need to re-open P2)

## Verdict

**AUTH_INTERACTIVE_PASS** — all Marko matrix rows proven after successful login, not from unauthenticated page opens alone.
