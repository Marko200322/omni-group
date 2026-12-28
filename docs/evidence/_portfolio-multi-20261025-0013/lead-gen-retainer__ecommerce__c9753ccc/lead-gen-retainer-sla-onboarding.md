# SLA & Onboarding Pack — Client

Package: lead-gen-retainer
Industry: ecommerce
Generated: 2026-10-24T22:15:43.304Z

## Service level
- Response target: **48 business hours**
- Channels: client portal support inbox + email
- Kickoff ticket id: 931cae7d-07dc-48f3-ab4f-b72836e13b79

## Ticket categories (portal)
- general
- bug
- change-request
- billing

## Modules activated
- client-hunter
- titanis
- outreach
- scraper

## Onboarding checklist
1. Open Deliveries in the client portal and download welcome + this SLA pack
2. Confirm the kickoff support ticket is visible under Tasks
3. Add preferred contact email / Slack webhook if dedicated tier
4. Review FAQ seed (if included) and mark gaps for week-1 call
5. Do **not** assume LinkedIn or Google Ads are live unless marked CONNECTED below

## Channel honesty (ads / enrichment)
- linkedin: **NOT CONNECTED** — LINKEDIN_ADS_* incomplete or missing (CONFIGURATION REQUIRED)
- google_ads: **NOT CONNECTED** — GOOGLE_ADS_* incomplete or missing
- meta_ads: **NOT CONNECTED** — META_ADS_* incomplete or missing
- apollo: **CONNECTED** — APOLLO_API_KEY configured
- email: **CONNECTED** — Outbound email transport configured

## What is NOT included
- Unlimited engineering hours
- Live LinkedIn/Google Ads campaign spend without connected APIs
- Emergency weekend SLA (unless separately contracted)

## Notes
{
  "mode": "channels_ready",
  "workspaceId": "a3f85232-dcd1-4a83-a5b9-9dba9a658a74",
  "liveLeadsGenerated": 0,
  "sampleLeadsSeeded": 8,
  "analysisRules": "hot-v1",
  "huntReady": true,
  "huntGate": "LEAD_LIVE_HARVEST_ON_KICKOFF not enabled — analysis only",
  "rawFetched": 0,
  "hotLeads": 0,
  "opsTaskIds": [
    "e7fe923e-6a0a-4a23-ad1a-d103c6c2e150",
    "f664dd71-f805-4029-9374-930b89d9d299",
    "33625bd0-e62a-4339-9b6e-760fa719ef49",
    "6b6eae27-17b2-457e-9521-28318b66c662"
  ],
  "note": "Analysis→hot hunt — live Apollo/Hunter only when analysis huntReady + LEAD_LIVE_HARVEST_ON_KICKOFF + enrichment keys; ads stay CONFIGURATION REQUIRED until CONNECTED."
}

