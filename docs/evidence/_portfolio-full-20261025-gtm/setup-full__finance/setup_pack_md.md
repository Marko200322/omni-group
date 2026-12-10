# Full Onboarding — Implementation Pack

_Client — Finance · ORD-ABD4DB-80D3_


## Problems this package addresses

Package setup-full × industry finance — 10 concrete problems (target 5–10):

1. Finance operations run on spreadsheets instead of CRM and automations
2. Slow cash collection and unclear payment status
3. Manual reconciliation eating analyst hours
4. Compliance friction delaying client onboarding
5. Bank transfers without unique payment references
6. Reconciliation lag creates false “paid” states
7. Pipeline visibility gaps
8. Manual follow-ups with no CRM seed
9. No migration CSV path from legacy tools
10. No training outline for the team

These map to checkout OmniTrix claims and must appear in the delivered pack — not marketing-only copy.

## Kickoff scope & owners

Client — Finance (finance) — full setup tier.

• Value thesis: End-to-end delivery for Finance: CRM, automations, lead gen, and AI support — no platform resale, only finished output.
• Modules to activate: billing, crm, compliance, notifications, automation
• Domain focus: KYC, AML, reconciliation, audit trail
• Owners: client admin (access), Omni fulfillment (config), finance (payment confirm)

Day 1 checklist:
• ☐ Access list collected
• ☐ Brand/legal name confirmed
• ☐ Industry category locked (finance) for vertical pack
• ☐ Success metric agreed (e.g. first paid delivery < 7 days)
• ☐ Unique payment reference flow live
• ☐ Dual-control confirm path documented

## CRM & pipeline

Seed pipeline for Finance with stages aligned to Client's buying motion:
1. Client KYC packet
2. CRM onboarding ledger
3. Quote + invoice
4. Reconcile payment
5. Notify unlock
6. Exception queue

Finance workflow nuances:
• Quote → KYC → invoice → reconcile → unlock → review
• No artifact release until reconciliation Pass or dual control
• Exception queue for unmatched references

• Assign stage owners and SLA clocks before Week 1 ends
• Tag lead source for attribution (never invent live lead counts)
• Create at least one DEMO opportunity through to won/lost
• Domain tokens to keep on records: KYC, AML, reconciliation, audit trail
• Sales pains to validate: Slow cash collection and unclear payment status; Manual reconciliation eating analyst hours; Compliance friction delaying client onboarding

Week 1 checklist: ☐ stage owners ☐ SLA clocks ☐ DEMO won/lost ☐ source tags ☐ no fake live leads
Acceptance: ≥1 demo lead per stage + owner assigned (Week 1 milestone).

## Data migration

Migration runbook for Client (Finance) — use the CSV template shipped with this pack:
• Use provided CSV migration template (contacts, deals, history)
• Map legacy fields → CRM schema before import
• Dry-run import on staging; spot-check 10 records
• Production import with rollback snapshot
• Preserve DEMO_SAMPLE tags until a real export replaces them
• Watch: Bank transfers without unique payment references
• Watch: Reconciliation lag creates false “paid” states
• Watch: Same operator confirms payment and releases artifacts

Phase checklist: ☐ mapping sheet ☐ dry-run ☐ spot-check ☐ prod import ☐ SLA clock starts ☐ rollback tested
Milestone M2: first production import complete for Finance contacts.

## Automations & training

Automation honesty: portal module may be entitled while external connectors stay NOT CONNECTED until keys exist.

• Payment confirm → fulfillment job
• Invoice email + task creation
• Follow-up sequence after lead stage change
• Support ticket open → SLA clock
• Idempotency-Key required on payment-confirm retries
• Ledger export must include payment_reference + amount + currency

Training outline (30–45 min) — NOT CONNECTED systems must be called out verbally:
1. Portal tour (Notifications, Billing, Deliveries)
2. CRM stages and DEMO vs live rows
3. Confirming a payment
4. Downloading deliverables (this PDF + markdown)
5. Opening a support ticket
6. Discuss: How do you reconcile bank transfers to invoices today?
7. Discuss: Who can both confirm payment and release deliverables?
8. Discuss: What KYC evidence is required before kickoff?

Support window: 30 days priority email; response SLA 24h business days.
Checklist: ☐ training booked ☐ attendees named ☐ recording optional ☐ FAQ seed reviewed

## Quality gates, KPIs & acceptance

• ☐ Research complete (TAM + competition in research_data)
• ☐ Artifacts generated (module, landing, workflow, outreach, quality pack)
• ☐ Dynamic pricing quote valid for verticalSlug
• ☐ CRM pipeline and lead source defined
• ☐ Outreach draft reviewed before send (domain warmup)
• ☐ Smoke test / owner sign-off before client delivery
• ☐ Segregation of duties documented
• ☐ Reconciliation dry-run signed

Finance KPIs:
• ☐ Track: Days sales outstanding (DSO)
• ☐ Track: Reconciliation exception rate
• ☐ Track: Payment confirm → artifact unlock latency
• ☐ Track: KYC packet completion rate

Finance compliance reminders:
• ☐ KYC/AML onboarding checklist with evidence locations
• ☐ Segregation of duties: billing confirm ≠ fulfillment operator
• ☐ Immutable audit trail for payment confirm and privilege changes
• ☐ Reconciliation cadence (daily/weekly) with exception owners

Milestones: M1 portal live · M2 CRM seeded · M3 automation dry-run · M4 training complete · M5 Unique payment reference flow live · M6 Dual-control confirm path documented · M7 First reconciliation dry-run signed.

Day 30 acceptance: ☐ migration signed ☐ training done ☐ KPI baseline ☐ no invented metrics ☐ Deliveries pack verified

## 30-day hypercare & owner runbook

Hypercare for Client in Finance — close these before marking full onboarding done:
1. Owner downloads this PDF + migration CSV + training outline without Omni help
2. Billing + notifications entitlements verified for entitled users
3. KPI snapshot started: Days sales outstanding (DSO); Reconciliation exception rate; Payment confirm → artifact unlock latency
4. Risk watchlist logged: Bank transfers without unique payment references; Reconciliation lag creates false “paid” states
5. Escalate only with payment/order ID in the support ticket

Honesty boundaries:
• CRM DEMO rows are samples — not live harvested leads
• Ads / Apollo / LinkedIn APIs remain NOT CONNECTED unless separately wired
• Automation module entitled ≠ external automations connected
• Integration notes for later packages: Idempotency-Key required on payment-confirm retries; Ledger export must include payment_reference + amount + currency

Modules: billing, crm, compliance, notifications, automation
Keywords: finance, KYC, AML, reconciliation, audit trail

Checklist: ☐ operators named ☐ escalation email ☐ Deliveries verified ☐ Week-4 ROI snapshot booked

## Order delivery scope

This deliverable is scoped to order **ORD-ABD4DB-80D3** for **Client**.

- Payment id: `00cceb83-cf7c-4052-8733-c2f1aaabd4db`
- Fulfillment job: `879458be-ebc5-4ff2-a7b2-a5da537f80d3`
- Do not reuse findings verbatim for another payment — rediscover against this order’s intake.

Kickoff questions unique to this order (owner + evidence):
1. What changed in Client's stack since the last engagement (order ORD-ABD4DB-80D3)?
2. Which KPI must move first within 30 days for order ORD-ABD4DB-80D3?
3. Who approves go-live for payment 00cceb83…?