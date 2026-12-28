# Quick Setup — Go-Live Checklist

_Client — Finance · ORD-803C29-8AB7_


## Problems this package addresses

Package setup-quick × industry finance — 10 concrete problems (target 5–10):

1. Finance teams lose time on manual client onboarding and scattered billing
2. Slow cash collection and unclear payment status
3. Manual reconciliation eating analyst hours
4. Compliance friction delaying client onboarding
5. Bank transfers without unique payment references
6. Reconciliation lag creates false “paid” states
7. No unified client portal login
8. Billing and notifications not in one place
9. Missing downloadable onboarding documentation
10. No workspace project to track delivery

These map to checkout OmniTrix claims and must appear in the delivered pack — not marketing-only copy.

## Kickoff scope & owners

Client — Finance (finance) — quick setup tier.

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

## Portal & auth

1. Create client portal user; verify login + password reset email
2. Confirm admin vs client role separation
3. Smoke-test session expiry and logout
4. Bookmark dashboard URL for handoff
5. Document recovery contacts if MFA/email delivery fails

Acceptance: client can log in without Omni assistance (Milestone M1).
KPI (Finance): Days sales outstanding (DSO)

## Payments & notifications

• Manual bank-transfer reference flow tested end-to-end
• Admin confirm → fulfillment notification observed
• Invoice / receipt email path verified
• Contact form delivers to support inbox
• Failed-notify path surfaces in admin ops inbox

Day 2 checklist: ☐ payment notify ☐ invoice ☐ contact form ☐ failure alert ☐ client download path

## CRM seed & industry templates

Quick setup seeds labeled DEMO / industry-template CRM rows for Finance so the team can practice stages without inventing live leads.

• Domain focus: KYC, AML, reconciliation, audit trail, segregation of duties, client onboarding ledger
• DEMO_SAMPLE tags must remain visible until replaced with a real export
• Primary account row kept for the buying contact
• Workflow nuances: Quote → KYC → invoice → reconcile → unlock → review; No artifact release until reconciliation Pass or dual control

Checklist: ☐ open CRM ☐ identify DEMO rows ☐ advance one sample lead ☐ decide import vs stay-on-samples
Milestone: first Finance stage practice complete before Day 5 hypercare ends.

## Launch & SLA

1. DNS/HTTPS smoke (or hosted path) green
2. Record go-live timestamp
3. Share dashboard + this checklist PDF
4. Agree 5-business-day hypercare window
5. Schedule Day 5 check-in for open issues

Finance compliance reminders:
• KYC/AML onboarding checklist with evidence locations
• Segregation of duties: billing confirm ≠ fulfillment operator
• Immutable audit trail for payment confirm and privilege changes

Industry hooks to mention on handoff: Reconciliation that matches payment references; Dual-control payment confirm → unlock; KYC packet before kickoff, not after

Go-live acceptance: ☐ smoke green ☐ client login ☐ payment path ☐ hypercare calendar invite

## Day-5 hypercare & acceptance

Hypercare window for Client (Finance) — close these items before marking setup done:
1. Owner can download this PDF from Deliveries without Omni help
2. Billing invoice / payment history visible to entitled users
3. Notifications bell shows the welcome / fulfillment notice
4. KPI snapshot started: Days sales outstanding (DSO); Reconciliation exception rate; Payment confirm → artifact unlock latency
5. Risk watchlist logged: Bank transfers without unique payment references; Reconciliation lag creates false “paid” states

Day-5 checklist:
• ☐ Open issues listed with owners
• ☐ DEMO CRM cleanup decision recorded
• ☐ Setup milestones: Unique payment reference flow live; Dual-control confirm path documented; First reconciliation dry-run signed
• ☐ Upsell path noted (full onboarding / audit) only if requested

Acceptance: hypercare calendar invite sent; no invented live metrics.

## Owner runbook & escalation

Day-to-day runbook for Client operators in Finance:
1. Login → Notifications → Billing → Deliveries (download this PDF + markdown pack)
2. Confirm any bank-transfer payment from Admin only when reference matches
3. Open a support ticket with payment/order ID if fulfillment artifacts are missing
4. Escalate Finance compliance questions using: KYC/AML onboarding checklist with evidence locations; Segregation of duties: billing confirm ≠ fulfillment operator
5. Revisit discovery prompts when scope changes: How do you reconcile bank transfers to invoices today?; Who can both confirm payment and release deliverables?

Honesty boundaries (do not oversell):
• Portal entitlements + setup PDF are COMPLETE for this package
• External ads / Apollo / LinkedIn APIs remain NOT CONNECTED unless separately wired
• Custom domain DNS stays with the client registrar
• Integration notes for later packages: Idempotency-Key required on payment-confirm retries; Ledger export must include payment_reference + amount + currency

Modules referenced: billing, crm, compliance, notifications, automation
Keywords / positioning: finance, KYC, AML, reconciliation, audit trail

Checklist: ☐ operators named ☐ escalation email known ☐ Deliveries download verified ☐ no invented lead counts

## Order delivery scope

This deliverable is scoped to order **ORD-803C29-8AB7** for **Client**.

- Payment id: `62eff5e7-ee06-446f-934a-b41cbf803c29`
- Fulfillment job: `91ad7654-c184-4d88-9373-fc6ede448ab7`
- Do not reuse findings verbatim for another payment — rediscover against this order’s intake.

Kickoff questions unique to this order (owner + evidence):
1. What changed in Client's stack since the last engagement (order ORD-803C29-8AB7)?
2. Which KPI must move first within 30 days for order ORD-803C29-8AB7?
3. Who approves go-live for payment 62eff5e7…?