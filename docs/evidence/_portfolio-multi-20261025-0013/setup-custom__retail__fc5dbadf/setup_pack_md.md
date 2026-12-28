# Custom Production Deploy

_Client — Retail · ORD-6D2549-CCB0_


## Problems this package addresses

Package setup-custom × industry retail — 10 concrete problems (target 5–10):

1. Retail needs production-grade deploy without rebuilding the stack
2. Stockouts
3. Manual inventory counts
4. Channel conflict
5. POS ↔ inventory drift
6. Stockouts during campaigns
7. No deploy manifest for ops teams
8. Module sprawl across environments
9. CRM not seeded for go-live
10. Enterprise handoff PDF missing

These map to checkout OmniTrix claims and must appear in the delivered pack — not marketing-only copy.

## Kickoff scope & owners

Client — Retail (retail) — custom setup tier.

• Value thesis: End-to-end delivery for Retail: CRM, automations, lead gen, and AI support — no platform resale, only finished output.
• Modules to activate: crm, client-hunter, outreach, automation, billing
• Domain focus: POS sync, inventory turn, foot traffic, omnichannel
• Owners: client admin (access), Omni fulfillment (config), finance (payment confirm)

Day 1 checklist:
• ☐ Access list collected
• ☐ Brand/legal name confirmed
• ☐ Industry category locked (retail) for vertical pack
• ☐ Success metric agreed (e.g. first paid delivery < 7 days)
• ☐ SKU map approved
• ☐ POS sync dry-run

## Infrastructure

Production deploy prep for Client (Retail) — client-executable until Omni-managed infra is contracted:
1. Provision VPS/Docker prod stack with TLS terminator
2. Firewall: only 80/443 (+ SSH allowlist)
3. Automated backups + restore drill documented
4. Monitoring hooks (uptime + error rate) with alert contacts
5. Staging parity checklist signed before prod promote
6. Label env with vertical=retail / category=retail

Domain focus: POS sync, inventory turn, foot traffic, omnichannel
Milestone M1: staging parity checklist signed before prod promote.
Checklist: ☐ host sized ☐ TLS path ☐ backup cron ☐ alert contacts ☐ SSH allowlist

## Security hardening

• Secrets rotation; no default admin passwords
• Rate limits on auth and public APIs
• Audit log review cadence (weekly for first month)
• Dependency/image patch window defined
• Least-privilege service accounts for deploy + backups
• Consumer refund / returns policy at POS and online
• Inventory accuracy cycle counts scheduled
• PCI scope minimized for card acceptance

Operational risks to log for Retail:
• POS ↔ inventory drift
• Stockouts during campaigns
• Omnichannel promises exceed store capacity

Day 0 go-live security checklist: ☐ secrets ☐ TLS ☐ backups ☐ alerts ☐ least privilege ☐ compliance notes

## SLA, ops & handoff

• Uptime target 99.5% measured monthly
• Incident contact matrix + rollback procedure
• Runbook + env template + deploy script access for client ops
• Honesty: domainConfigured / sslProvisioned stay false until client completes DNS/TLS
• Vertical modules: crm, client-hunter, outreach, automation, billing
• Domain tokens: POS sync, inventory turn, foot traffic, omnichannel
• Integration notes: SKU is durable key across POS, ecommerce, and WMS; Order events: created → paid → picked → shipped → returned

Acceptance: production deploy manifest attached; restore drill date recorded; KPI owners named.
Checklist: ☐ runbook executable ☐ PENDING_* statuses honest ☐ rollback owner ☐ restore drill date

## 90-day optimization checklist

1. Week 2: review error budgets
2. Week 4: automation ROI snapshot
3. Day 60: capacity / cost review
4. Day 90: SLA report + next-quarter backlog
5. Track: SKU map approved
6. Track: POS sync dry-run
7. Track: Returns path documented

Retail KPIs:
• Inventory accuracy %
• Sell-through rate
• Omnichannel order cycle time

• ☐ Research complete (TAM + competition in research_data)
• ☐ Artifacts generated (module, landing, workflow, outreach, quality pack)
• ☐ Dynamic pricing quote valid for verticalSlug
• ☐ CRM pipeline and lead source defined
• ☐ Outreach draft reviewed before send (domain warmup)
• ☐ Smoke test / owner sign-off before client delivery

Discovery prompts to revisit: What POS and inventory systems are live?; How are online and store stock reconciled?; What is the returns process?

Day 90 acceptance: ☐ SLA report ☐ cost review ☐ backlog prioritized ☐ no invented uptime claims

## Client-executable runbook & honesty

This custom deploy pack for Client is COMPLETE as a runbook — not a claim that Omni already configured DNS/SSL.

1. Download production-deploy manifest from Deliveries
2. Complete PENDING_CLIENT DNS/TLS steps at the registrar
3. Confirm backups + restore drill date in writing
4. Apply Retail compliance items: Consumer refund / returns policy at POS and online; Inventory accuracy cycle counts scheduled
5. Open a support ticket with payment ID if any artifact is missing

Honesty boundaries:
• sslProvisioned / domainConfigured must remain false until client work is done
• External ads / Apollo / LinkedIn stay NOT CONNECTED unless separately wired
• Do not invent live lead or uptime metrics in handoff emails

Keywords: maloprodaja, SMB, local business, automation, retail
Checklist: ☐ manifest downloaded ☐ PENDING items owned ☐ restore drill dated ☐ escalation path tested

## Order delivery scope

This deliverable is scoped to order **ORD-6D2549-CCB0** for **Client**.

- Payment id: `fc5dbadf-16fb-42d9-9696-a0deb76d2549`
- Fulfillment job: `2fe57bfe-34a5-47ef-b217-d6c2343bccb0`
- Do not reuse findings verbatim for another payment — rediscover against this order’s intake.

Kickoff questions unique to this order (owner + evidence):
1. What changed in Client's stack since the last engagement (order ORD-6D2549-CCB0)?
2. Which KPI must move first within 30 days for order ORD-6D2549-CCB0?
3. Who approves go-live for payment fc5dbadf…?