# Portfolio duplicate links — Marko email 2026-10-25 21:47

## Finding
Live API returned **71** published `/sites` with **71 unique URLs** (no exact URL duplicates).

But soft portfolio bursts created **near-duplicates**:
- **20** `beauty-studio-2d67b127fd9d-*` (same payment hash, different suffixes)
- **20** `marketing-studio-d93706320442-*`

→ **33 unique delivery families** of 71 publishes.

**103** on the page is **package×industry IBAN fulfillments** (docs/jobs), not 103 unique public sites — those counts were previously easy to conflate.

Not “one site intentionally tagged under multiple industries” — Beauty ∩ Marketing URL overlap was **0**.

## Fix
- `dedupePortfolioSites()` keeps newest site per delivery family
- Industry bucket prefers slug prefix (`beauty-studio-…`) over loose title regex
- Portfolio KPIs: unique deliveries / total publishes / package examples (separate)
- Full public URL on each card (no truncated look-alike path)

Code: `apps/omnigroup-web/src/lib/factory-portfolio.ts` · `apps/omnigroup-web/src/app/(marketing)/portfolio/page.tsx`
