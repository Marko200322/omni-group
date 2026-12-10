# Lead Gen Pipeline Workspace — Client

Vertical: Professional services
Mode: channels_ready
Workspace: a3f85232-dcd1-4a83-a5b9-9dba9a658a74
Generated: 2026-10-24T22:15:47.907Z

## CRM stages (operational)
| Stage | Purpose | Exit criteria |
|-------|---------|---------------|
| lead | New / researched contact | Email + company known |
| prospect | Engaged / replied / meeting booked | Next step dated |
| customer | Won / active account | Handoff to delivery |

Sample CRM rows are **demo seeds** (not live harvest). Replace before reporting pipeline KPIs.

## Sequence templates (copy into Outreach — not auto-sent)
### Seq A — Cold intro (Day 0)
Subject: Quick idea for {{company}}
Body: Turnkey delivery for Profesionalne usluge — no platform resale
CTA: 15-min call this week?

### Seq B — Value follow-up (Day 3)
Subject: Re: {{company}} / Professional services
Body: CRM + automations tailored to your niche
CTA: Share one KPI you want to move.

### Seq C — Breakup (Day 8)
Subject: Should I close the loop?
Body: Lead gen and follow-up in one package
CTA: Reply "later" or book a slot.

**Honesty:** Templates are for human/ops execution. LinkedIn/Google Ads sends stay blocked while channels are NOT CONNECTED.

## Weekly plan (ops-executable)
### Week 1 — Kickoff
1. Confirm ICP + geo from vertical brief
2. Review channel status board
3. Personalize Seq A/B/C for top 20 accounts
4. Log activity on kickoff support ticket

### Week 2 — Pipeline motion
1. Move demo CRM rows or import real CSV
2. Send only on CONNECTED email transport
3. Book discovery calls into prospect stage

### Week 3 — Optimize
1. Drop non-responders; refresh hooks from Professional services pack
2. Update weekly snapshot on kickoff ticket

### Week 4 — Monthly report
1. Count real replies/meetings only (never Titanis planning targets)
2. List channels still NOT CONNECTED / CONFIGURATION REQUIRED

## Channel status board
| Channel | Status | Detail |
|---------|--------|--------|
| linkedin | **NOT CONNECTED** | LINKEDIN_ADS_* incomplete or missing (CONFIGURATION REQUIRED) |
| google_ads | **NOT CONNECTED** | GOOGLE_ADS_* incomplete or missing |
| meta_ads | **NOT CONNECTED** | META_ADS_* incomplete or missing |
| apollo | **CONNECTED** | APOLLO_API_KEY configured |
| email | **CONNECTED** | Outbound email transport configured |

Live leads generated this kickoff: **0** (must stay 0 without a real harvest adapter).

## Workflow map
1. Discover local leads → `client-hunter` (discover)
2. Score leads → `lead-scoring` (score)
3. CRM capture → `crm` (create-contact)
4. Outreach sequence → `outreach` (sequence)
5. Follow-up → `follow-up-automation` (run)
6. Billing → `billing` (invoice)
