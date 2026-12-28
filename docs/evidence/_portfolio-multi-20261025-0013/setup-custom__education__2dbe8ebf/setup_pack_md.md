# Custom Production Deploy

_Client — Education · ORD-015FE1-DA3B_


## Problems this package addresses

Package setup-custom × industry education — 10 concrete problems (target 5–10):

1. Education needs production-grade deploy without rebuilding the stack
2. Inquiry volume without enrollment conversion
3. Manual cohort onboarding checklists
4. Parents/learners unclear on next steps after payment
5. Enrollment drop-off between inquiry and paid seat
6. Cohort start without complete attendance tooling
7. No deploy manifest for ops teams
8. Module sprawl across environments
9. CRM not seeded for go-live
10. Enterprise handoff PDF missing

These map to checkout OmniTrix claims and must appear in the delivered pack — not marketing-only copy.

## Kickoff scope & owners

Client — Education (education) — custom setup tier.

• Value thesis: End-to-end delivery for Education: CRM, automations, lead gen, and AI support — no platform resale, only finished output.
• Modules to activate: crm, billing, notifications, automation, analytics
• Domain focus: enrollment, cohort, attendance, curriculum
• Owners: client admin (access), Omni fulfillment (config), finance (payment confirm)

Day 1 checklist:
• ☐ Access list collected
• ☐ Brand/legal name confirmed
• ☐ Industry category locked (education) for vertical pack
• ☐ Success metric agreed (e.g. first paid delivery < 7 days)
• ☐ Enrollment payment → roster unlock path live
• ☐ Cohort onboarding checklist signed

## Infrastructure

Production deploy prep for Client (Education) — client-executable until Omni-managed infra is contracted:
1. Provision VPS/Docker prod stack with TLS terminator
2. Firewall: only 80/443 (+ SSH allowlist)
3. Automated backups + restore drill documented
4. Monitoring hooks (uptime + error rate) with alert contacts
5. Staging parity checklist signed before prod promote
6. Label env with vertical=education / category=education

Domain focus: enrollment, cohort, attendance, curriculum
Milestone M1: staging parity checklist signed before prod promote.
Checklist: ☐ host sized ☐ TLS path ☐ backup cron ☐ alert contacts ☐ SSH allowlist

## Security hardening

• Secrets rotation; no default admin passwords
• Rate limits on auth and public APIs
• Audit log review cadence (weekly for first month)
• Dependency/image patch window defined
• Least-privilege service accounts for deploy + backups
• FERPA / student-data minimization for CRM fields
• Guardian consent captured where required for minors
• Curriculum version attached to each cohort
• Attendance records retained per institutional policy

Operational risks to log for Education:
• Enrollment drop-off between inquiry and paid seat
• Cohort start without complete attendance tooling
• Learner progress invisible to advisors

Day 0 go-live security checklist: ☐ secrets ☐ TLS ☐ backups ☐ alerts ☐ least privilege ☐ compliance notes

## SLA, ops & handoff

• Uptime target 99.5% measured monthly
• Incident contact matrix + rollback procedure
• Runbook + env template + deploy script access for client ops
• Honesty: domainConfigured / sslProvisioned stay false until client completes DNS/TLS
• Vertical modules: crm, billing, notifications, automation, analytics
• Domain tokens: enrollment, cohort, attendance, curriculum
• Integration notes: Enrollment ID keys billing, roster, and portal access; Attendance webhooks must not include sensitive grades by default

Acceptance: production deploy manifest attached; restore drill date recorded; KPI owners named.
Checklist: ☐ runbook executable ☐ PENDING_* statuses honest ☐ rollback owner ☐ restore drill date

## 90-day optimization checklist

1. Week 2: review error budgets
2. Week 4: automation ROI snapshot
3. Day 60: capacity / cost review
4. Day 90: SLA report + next-quarter backlog
5. Track: Enrollment payment → roster unlock path live
6. Track: Cohort onboarding checklist signed
7. Track: Attendance exception owner named

Education KPIs:
• Inquiry → enrollment conversion
• Cohort fill rate by start date
• Attendance % by week
• Learner progress milestone completion

• ☐ Research complete (TAM + competition in research_data)
• ☐ Artifacts generated (module, landing, workflow, outreach, quality pack)
• ☐ Dynamic pricing quote valid for verticalSlug
• ☐ CRM pipeline and lead source defined
• ☐ Outreach draft reviewed before send (domain warmup)
• ☐ Smoke test / owner sign-off before client delivery
• ☐ Student vs marketing list separation confirmed
• ☐ Curriculum version attached to cohort

Discovery prompts to revisit: Where do enrollments stall (payment, paperwork, placement)?; How is attendance taken and who sees exceptions?; What defines learner progress milestones?

Day 90 acceptance: ☐ SLA report ☐ cost review ☐ backlog prioritized ☐ no invented uptime claims

## Client-executable runbook & honesty

This custom deploy pack for Client is COMPLETE as a runbook — not a claim that Omni already configured DNS/SSL.

1. Download production-deploy manifest from Deliveries
2. Complete PENDING_CLIENT DNS/TLS steps at the registrar
3. Confirm backups + restore drill date in writing
4. Apply Education compliance items: FERPA / student-data minimization for CRM fields; Guardian consent captured where required for minors
5. Open a support ticket with payment ID if any artifact is missing

Honesty boundaries:
• sslProvisioned / domainConfigured must remain false until client work is done
• External ads / Apollo / LinkedIn stay NOT CONNECTED unless separately wired
• Do not invent live lead or uptime metrics in handoff emails

Keywords: education, enrollment, cohort, attendance, FERPA, curriculum
Checklist: ☐ manifest downloaded ☐ PENDING items owned ☐ restore drill dated ☐ escalation path tested

## Order delivery scope

This deliverable is scoped to order **ORD-015FE1-DA3B** for **Client**.

- Payment id: `2dbe8ebf-b794-4e9f-bd48-92ab90015fe1`
- Fulfillment job: `9bdf949b-2c4a-4f43-b9cf-374cc050da3b`
- Do not reuse findings verbatim for another payment — rediscover against this order’s intake.

Kickoff questions unique to this order (owner + evidence):
1. What changed in Client's stack since the last engagement (order ORD-015FE1-DA3B)?
2. Which KPI must move first within 30 days for order ORD-015FE1-DA3B?
3. Who approves go-live for payment 2dbe8ebf…?