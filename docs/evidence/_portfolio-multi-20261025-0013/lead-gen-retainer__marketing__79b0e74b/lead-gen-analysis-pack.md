# Lead Gen — ICP Analysis Pack

Client: Client
Vertical: Marketing (marketing)
Rules: hot-v1
Generated: 2026-10-24T22:15:45.434Z

## Phase A — ICP (always on kickoff)
- Industries: marketing
- Keywords: digital marketing, seo, ppc, growth marketing, marketing, digital marketing spend, seo/ppc competition, agency churn, lead gen pricing, agency clients demand roi proof weekly, leads not followed up after campaign spikes, creative and crm stages out of sync, spend without closed-loop attribution, lead scoring ignored by sales handoff, no hunt automation workspace, crm stages, sequence templates missing, no weekly ops plan or channel status board, fake live lead counts claimed without apis
- Target titles: CEO, Founder, Owner, Managing Director, Director, VP, Head of Operations, Head of Sales, Head of Marketing
- Seniority tokens: decision-maker titles only (ceo, cto, cfo, coo, cmo, cro, cio, chief, …)
- Excluded roles: intern, internship, student, trainee, apprentice, junior, receptionist, clerk, cashier, warehouse, temp , temporary
- Company size hint: SMB–mid-market decision makers (prefer owners / directors / VPs)
- Min ICP score: 60
- Email confidence: has_email
- Search keywords for providers: `digital marketing seo ppc growth marketing marketing digital marketing spend seo/ppc competition agency churn`

## Channel readiness
- Enrichment CONNECTED: **yes** (apollo)
- All CONNECTED: apollo, email
- Hunt ready (analysis): **YES**


## Phase B — Hunt gate
- Should hunt: **NO**
- Gate reason: LEAD_LIVE_HARVEST_ON_KICKOFF not enabled — analysis only
- Raw contacts fetched: 0
- Hot after filter: 0
- Rejected (not hot): 0
- leads_generated (hot only): **0**

## Phase C — Hot rules (honesty)
1. Never invent leads — only filter real enrichment rows.
2. Require non-junk email (has_email).
3. Require decision-maker title/seniority; exclude generic roles.
4. Require industry/ICP keyword match (or ICP-search provenance + company).
5. Score ≥ 60; otherwise count as 0 hot.

**0 hot leads is a valid honest result.**
