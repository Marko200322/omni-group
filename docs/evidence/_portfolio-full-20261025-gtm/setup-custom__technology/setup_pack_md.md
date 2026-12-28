# Custom Production Deploy

_Client — Technology · ORD-6A93E1-20E7_


## Problems this package addresses

Package setup-custom × industry technology — 10 concrete problems (target 5–10):

1. Technology needs production-grade deploy without rebuilding the stack
2. Firefighting
3. Vague roadmap
4. CS ↔ eng gap
5. Roadmap without customer success feedback
6. Feature flags left half-rolled
7. No deploy manifest for ops teams
8. Module sprawl across environments
9. CRM not seeded for go-live
10. Enterprise handoff PDF missing

These map to checkout OmniTrix claims and must appear in the delivered pack — not marketing-only copy.

## Kickoff scope & owners

Client — Technology (technology) — custom setup tier.

• Value thesis: End-to-end delivery for Technology: CRM, automations, lead gen, and AI support — no platform resale, only finished output.
• Modules to activate: crm, client-hunter, outreach, automation, billing
• Domain focus: product roadmap, SLA uptime, on-call rotation, feature flag
• Owners: client admin (access), Omni fulfillment (config), finance (payment confirm)

Day 1 checklist:
• ☐ Access list collected
• ☐ Brand/legal name confirmed
• ☐ Industry category locked (technology) for vertical pack
• ☐ Success metric agreed (e.g. first paid delivery < 7 days)
• ☐ Severity matrix live
• ☐ Flag hygiene policy

## Infrastructure

Production deploy prep for Client (Technology) — client-executable until Omni-managed infra is contracted:
1. Provision VPS/Docker prod stack with TLS terminator
2. Firewall: only 80/443 (+ SSH allowlist)
3. Automated backups + restore drill documented
4. Monitoring hooks (uptime + error rate) with alert contacts
5. Staging parity checklist signed before prod promote
6. Label env with vertical=technology / category=technology

Domain focus: product roadmap, SLA uptime, on-call rotation, feature flag
Milestone M1: staging parity checklist signed before prod promote.
Checklist: ☐ host sized ☐ TLS path ☐ backup cron ☐ alert contacts ☐ SSH allowlist

## Security hardening

• Secrets rotation; no default admin passwords
• Rate limits on auth and public APIs
• Audit log review cadence (weekly for first month)
• Dependency/image patch window defined
• Least-privilege service accounts for deploy + backups
• Security review gate for material releases
• Customer data processing addendum when needed
• On-call / incident severity matrix published

Operational risks to log for Technology:
• Roadmap without customer success feedback
• Feature flags left half-rolled
• On-call burnout without ownership

Day 0 go-live security checklist: ☐ secrets ☐ TLS ☐ backups ☐ alerts ☐ least privilege ☐ compliance notes

## SLA, ops & handoff

• Uptime target 99.5% measured monthly
• Incident contact matrix + rollback procedure
• Runbook + env template + deploy script access for client ops
• Honesty: domainConfigured / sslProvisioned stay false until client completes DNS/TLS
• Vertical modules: crm, client-hunter, outreach, automation, billing
• Domain tokens: product roadmap, SLA uptime, on-call rotation, feature flag
• Integration notes: Issue IDs correlate incidents, flags, and releases; CS tickets can spawn backlog items with templates

Acceptance: production deploy manifest attached; restore drill date recorded; KPI owners named.
Checklist: ☐ runbook executable ☐ PENDING_* statuses honest ☐ rollback owner ☐ restore drill date

## 90-day optimization checklist

1. Week 2: review error budgets
2. Week 4: automation ROI snapshot
3. Day 60: capacity / cost review
4. Day 90: SLA report + next-quarter backlog
5. Track: Severity matrix live
6. Track: Flag hygiene policy
7. Track: CS→backlog path tested

Technology KPIs:
• Uptime SLA
• Release success rate
• Time-to-mitigate incidents
• NRR / expansion

• ☐ Research complete (TAM + competition in research_data)
• ☐ Artifacts generated (module, landing, workflow, outreach, quality pack)
• ☐ Dynamic pricing quote valid for verticalSlug
• ☐ CRM pipeline and lead source defined
• ☐ Outreach draft reviewed before send (domain warmup)
• ☐ Smoke test / owner sign-off before client delivery

Discovery prompts to revisit: What is the roadmap cadence?; Who owns on-call?; How do CS issues become backlog?

Day 90 acceptance: ☐ SLA report ☐ cost review ☐ backlog prioritized ☐ no invented uptime claims

## Client-executable runbook & honesty

This custom deploy pack for Client is COMPLETE as a runbook — not a claim that Omni already configured DNS/SSL.

1. Download production-deploy manifest from Deliveries
2. Complete PENDING_CLIENT DNS/TLS steps at the registrar
3. Confirm backups + restore drill date in writing
4. Apply Technology compliance items: Security review gate for material releases; Customer data processing addendum when needed
5. Open a support ticket with payment ID if any artifact is missing

Honesty boundaries:
• sslProvisioned / domainConfigured must remain false until client work is done
• External ads / Apollo / LinkedIn stay NOT CONNECTED unless separately wired
• Do not invent live lead or uptime metrics in handoff emails

Keywords: tehnologija, SMB, local business, automation, technology
Checklist: ☐ manifest downloaded ☐ PENDING items owned ☐ restore drill dated ☐ escalation path tested

## Order delivery scope

This deliverable is scoped to order **ORD-6A93E1-20E7** for **Client**.

- Payment id: `ab7578d5-0a7d-4fcb-ab24-a6a6d66a93e1`
- Fulfillment job: `bc82a5da-2b97-484f-aff5-e6d8594520e7`
- Do not reuse findings verbatim for another payment — rediscover against this order’s intake.

Kickoff questions unique to this order (owner + evidence):
1. What changed in Client's stack since the last engagement (order ORD-6A93E1-20E7)?
2. Which KPI must move first within 30 days for order ORD-6A93E1-20E7?
3. Who approves go-live for payment ab7578d5…?