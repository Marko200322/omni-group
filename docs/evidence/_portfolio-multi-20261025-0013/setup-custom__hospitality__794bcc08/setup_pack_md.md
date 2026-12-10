# Custom Production Deploy

_Client — Hospitality · ORD-0C59D9-F292_


## Problems this package addresses

Package setup-custom × industry hospitality — 10 concrete problems (target 5–10):

1. Hospitality needs production-grade deploy without rebuilding the stack
2. No-shows
3. Chaotic peak ops
4. Missed upsells
5. Overbooking without recovery playbook
6. Housekeeping SLA misses peak days
7. No deploy manifest for ops teams
8. Module sprawl across environments
9. CRM not seeded for go-live
10. Enterprise handoff PDF missing

These map to checkout OmniTrix claims and must appear in the delivered pack — not marketing-only copy.

## Kickoff scope & owners

Client — Hospitality (hospitality) — custom setup tier.

• Value thesis: End-to-end delivery for Hospitality: CRM, automations, lead gen, and AI support — no platform resale, only finished output.
• Modules to activate: crm, client-hunter, outreach, automation, billing
• Domain focus: reservation system, occupancy rate, guest journey, upsell attach
• Owners: client admin (access), Omni fulfillment (config), finance (payment confirm)

Day 1 checklist:
• ☐ Access list collected
• ☐ Brand/legal name confirmed
• ☐ Industry category locked (hospitality) for vertical pack
• ☐ Success metric agreed (e.g. first paid delivery < 7 days)
• ☐ Reservation confirm path live
• ☐ Housekeeping SLA set

## Infrastructure

Production deploy prep for Client (Hospitality) — client-executable until Omni-managed infra is contracted:
1. Provision VPS/Docker prod stack with TLS terminator
2. Firewall: only 80/443 (+ SSH allowlist)
3. Automated backups + restore drill documented
4. Monitoring hooks (uptime + error rate) with alert contacts
5. Staging parity checklist signed before prod promote
6. Label env with vertical=hospitality / category=hospitality

Domain focus: reservation system, occupancy rate, guest journey, upsell attach
Milestone M1: staging parity checklist signed before prod promote.
Checklist: ☐ host sized ☐ TLS path ☐ backup cron ☐ alert contacts ☐ SSH allowlist

## Security hardening

• Secrets rotation; no default admin passwords
• Rate limits on auth and public APIs
• Audit log review cadence (weekly for first month)
• Dependency/image patch window defined
• Least-privilege service accounts for deploy + backups
• Guest data retention / privacy for reservations
• Food safety / allergen notes where applicable
• No-show and cancellation policy disclosed

Operational risks to log for Hospitality:
• Overbooking without recovery playbook
• Housekeeping SLA misses peak days
• Guest complaints without owner

Day 0 go-live security checklist: ☐ secrets ☐ TLS ☐ backups ☐ alerts ☐ least privilege ☐ compliance notes

## SLA, ops & handoff

• Uptime target 99.5% measured monthly
• Incident contact matrix + rollback procedure
• Runbook + env template + deploy script access for client ops
• Honesty: domainConfigured / sslProvisioned stay false until client completes DNS/TLS
• Vertical modules: crm, client-hunter, outreach, automation, billing
• Domain tokens: reservation system, occupancy rate, guest journey, upsell attach
• Integration notes: Reservation ID keys guest CRM and billing; Housekeeping task webhooks from checkout events

Acceptance: production deploy manifest attached; restore drill date recorded; KPI owners named.
Checklist: ☐ runbook executable ☐ PENDING_* statuses honest ☐ rollback owner ☐ restore drill date

## 90-day optimization checklist

1. Week 2: review error budgets
2. Week 4: automation ROI snapshot
3. Day 60: capacity / cost review
4. Day 90: SLA report + next-quarter backlog
5. Track: Reservation confirm path live
6. Track: Housekeeping SLA set
7. Track: Upsell script tested

Hospitality KPIs:
• Occupancy rate
• RevPAR / ADR proxy
• Guest CSAT
• Upsell attach rate

• ☐ Research complete (TAM + competition in research_data)
• ☐ Artifacts generated (module, landing, workflow, outreach, quality pack)
• ☐ Dynamic pricing quote valid for verticalSlug
• ☐ CRM pipeline and lead source defined
• ☐ Outreach draft reviewed before send (domain warmup)
• ☐ Smoke test / owner sign-off before client delivery

Discovery prompts to revisit: What reservation / PMS is used?; How are complaints escalated?; What upsells work today?

Day 90 acceptance: ☐ SLA report ☐ cost review ☐ backlog prioritized ☐ no invented uptime claims

## Client-executable runbook & honesty

This custom deploy pack for Client is COMPLETE as a runbook — not a claim that Omni already configured DNS/SSL.

1. Download production-deploy manifest from Deliveries
2. Complete PENDING_CLIENT DNS/TLS steps at the registrar
3. Confirm backups + restore drill date in writing
4. Apply Hospitality compliance items: Guest data retention / privacy for reservations; Food safety / allergen notes where applicable
5. Open a support ticket with payment ID if any artifact is missing

Honesty boundaries:
• sslProvisioned / domainConfigured must remain false until client work is done
• External ads / Apollo / LinkedIn stay NOT CONNECTED unless separately wired
• Do not invent live lead or uptime metrics in handoff emails

Keywords: ugostiteljstvo, SMB, local business, automation, hospitality
Checklist: ☐ manifest downloaded ☐ PENDING items owned ☐ restore drill dated ☐ escalation path tested

## Order delivery scope

This deliverable is scoped to order **ORD-0C59D9-F292** for **Client**.

- Payment id: `794bcc08-2f3d-4655-b7b7-2583430c59d9`
- Fulfillment job: `b1e8502f-831b-48da-ae9a-68c0621df292`
- Do not reuse findings verbatim for another payment — rediscover against this order’s intake.

Kickoff questions unique to this order (owner + evidence):
1. What changed in Client's stack since the last engagement (order ORD-0C59D9-F292)?
2. Which KPI must move first within 30 days for order ORD-0C59D9-F292?
3. Who approves go-live for payment 794bcc08…?