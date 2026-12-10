# SLA & Onboarding Pack — Client

Package: lead-gen-retainer
Industry: sales
Generated: 2026-10-24T21:32:12.002Z

## Service level
- Response target: **48 business hours**
- Channels: client portal support inbox + email
- Kickoff ticket id: 85f495f5-24ca-48fa-9a48-e2afcf184e58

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
    "3e26161e-69dc-4b5f-90b2-b5990d9d1625",
    "218393d2-9ad7-487d-91fc-8850931cc3d7",
    "3fd67819-a73d-40b3-9483-b3e0855a17dd",
    "83aba077-a098-49bc-883b-b52396c75d85"
  ],
  "note": "Analysis→hot hunt — live Apollo/Hunter only when analysis huntReady + LEAD_LIVE_HARVEST_ON_KICKOFF + enrichment keys; ads stay CONFIGURATION REQUIRED until CONNECTED."
}

