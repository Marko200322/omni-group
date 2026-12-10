# White-Label Launch Pack

_Client — Finance · ORD-AA5A02-5ECA_


## Problems this package addresses

Package white-label-setup × industry finance — 10 concrete problems (target 5–10):

1. Finance partners need resale-ready branding and packaging
2. Slow cash collection and unclear payment status
3. Manual reconciliation eating analyst hours
4. Compliance friction delaying client onboarding
5. Bank transfers without unique payment references
6. Reconciliation lag creates false “paid” states
7. No partner landing
8. Brand assets scattered
9. Resale story unclear
10. Packaging PDF missing

These map to checkout OmniTrix claims and must appear in the delivered pack — not marketing-only copy.

## Brand kit

Position Client as a trusted Finance delivery partner — not a platform reseller.

Value story: End-to-end delivery for Finance: CRM, automations, lead gen, and AI support — no platform resale, only finished output.

• Logo usage: clear space, dark/light variants, favicon, social avatar crop
• Primary + accent palette with WCAG AA contrast notes for web and PDF
• Type pairing: display for headlines, sans for body, max two families
• Tone: confident, specific, outcome-led — Finance buyers hate vague SaaS pitch
• Forbidden claims: fake automation, invented staff, unverified delivery dates
• Partner one-pager must name the real deliverable SKUs you resell with Omni fulfillment

Milestone: brand kit signed off before any paid ads or cold outreach (Day 0–2).

## Partner DNS checklist (not automated)

Omni does not register or automate custom domain DNS for Client. Your delivered public asset is the hosted partner landing under /sites/{slug}.

If you later point your own domain (partner keeps DNS control), use this checklist:

1. Choose apex + www strategy (prefer https://www or apex with a single canonical)
2. Lower TTL, then point A/AAAA or CNAME to the host you control — Omni does not change your registrar
3. Enable HTTPS on your edge and verify certificate auto-renew
4. Optional api. subdomain only after TLS is green — do not advertise until live
5. Keep demos on the Omni /sites/{slug} URL until your custom domain is verified

Checklist: ☐ registrar access ☐ DNS TTL lowered ☐ TLS green ☐ canonical URL decided ☐ /sites landing still works as fallback
Honesty: custom domain is partner-owned configuration — not part of automated white-label delivery.

## Email identity

Outbound identity must match the partner brand. Shared Gmail or Omni inboxes kill trust.

• Primary: hello@ or sales@ on the partner domain via Resend/SMTP
• Verify SPF, DKIM, and DMARC (p=none → quarantine as volume grows)
• Warm the domain with low-volume 1:1 mail before any sequence >20/day
• Keep a shared ops alias for Omni fulfillment updates (not for client-facing sales)
• Test: send to Gmail + Outlook + company catch-all; confirm no spam folder

Checklist: ☐ DNS ☐ SPF ☐ DKIM ☐ DMARC ☐ external inbox test ☐ signature with partner brand

## Partner one-pager & collateral

Collateral package for Finance conversations — short enough for a call, specific enough to close.

• Resale positioning pitch (problem → outcome → proof → next step)
• Pricing table tied to recommended packages (EUR, delivery model AUTOMATED / CONFIGURATION REQUIRED / HUMAN)
• Onboarding email sequence for partner demos (3 touches max)
• Objection sheet: timeline, scope boundaries, what is not included
• Hook: Reconciliation that matches payment references
• Hook: Dual-control payment confirm → unlock
• Hook: KYC packet before kickoff, not after

Do not invent case studies. Use only verified client results or clearly labeled examples.

## Launch checklist

Week-0 to Week-2 operating checklist for Client.

• ☐ Brand kit approved by partner owner
• ☐ Landing published and HTTP 200 with partner brand (no Omni chrome)
• ☐ Email identity verified (SPF/DKIM + external test)
• ☐ Demo script rehearsed (15 minutes, one CTA)
• ☐ First 5 target accounts listed with problem + offer
• ☐ Week 1 pipeline review booked with Omni ops
• ☐ Research complete (TAM + competition in research_data)
• ☐ Artifacts generated (module, landing, workflow, outreach, quality pack)
• ☐ Dynamic pricing quote valid for verticalSlug
• ☐ CRM pipeline and lead source defined

Exit criteria: partner can send the live URL + one-pager without Omni staff on the call.

## Handoff & support boundaries

What Omni automates vs what the partner owns after launch.

• Automated: partner landing publish at /sites/{slug}, brand PDF pack, fulfillment kickoff for sold SKUs
• Partner-owned: legal entity, local pricing markups, human sales calls, custom domain DNS (not automated)
• Escalation: support ticket with payment/order ID when a sold package needs rework
• Honesty rule: never claim custom domain or LinkedIn/Google Ads live if not configured

Prepared for Client · vertical Finance · white-label-setup

## Order delivery scope

This deliverable is scoped to order **ORD-AA5A02-5ECA** for **Client**.

- Payment id: `be648dd9-42f3-4e29-9d5c-530d31aa5a02`
- Fulfillment job: `8889e4fb-c685-4b15-badf-c60af90f5eca`
- Do not reuse findings verbatim for another payment — rediscover against this order’s intake.

Kickoff questions unique to this order (owner + evidence):
1. What changed in Client's stack since the last engagement (order ORD-AA5A02-5ECA)?
2. Which KPI must move first within 30 days for order ORD-AA5A02-5ECA?
3. Who approves go-live for payment be648dd9…?