# Lead Gen — ICP Analysis Pack

Client: Client
Vertical: Sales (sales)
Rules: hot-v1
Generated: 2026-10-24T21:32:12.000Z

## Phase A — ICP (always on kickoff)
- Industries: sales
- Keywords: lead generation, sales development, bdr, appointment setting, sales, b2b lead gen, sdr outsourcing, cold email benchmarks, crm adoption, unpredictable forecast, crm ignored, deals die after demo, fake pipeline without next steps, discounting without approval, no hunt automation workspace, crm stages, sequence templates missing, no weekly ops plan or channel status board, fake live lead counts claimed without apis
- Target titles: CEO, Founder, Owner, Managing Director, Director, VP, Head of Operations, Head of Sales, Head of Sales
- Seniority tokens: decision-maker titles only (ceo, cto, cfo, coo, cmo, cro, cio, chief, …)
- Excluded roles: intern, internship, student, trainee, apprentice, junior, receptionist, clerk, cashier, warehouse, temp , temporary
- Company size hint: SMB–mid-market decision makers (prefer owners / directors / VPs)
- Min ICP score: 60
- Email confidence: has_email
- Search keywords for providers: `lead generation sales development bdr appointment setting sales b2b lead gen sdr outsourcing cold email benchmarks`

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
