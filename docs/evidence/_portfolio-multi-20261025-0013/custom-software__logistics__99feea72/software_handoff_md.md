# Custom Software — Handoff Documentation

_Software starter kit — Client · ORD-844ACD-0A64_


## Problems this package addresses

Package custom-software × industry logistics — 10 concrete problems (target 5–10):

1. Logistics needs a software foundation but full custom build is over budget
2. Blind shipments
3. Exception pileups
4. Customer “where is my order?”
5. Lost tracking updates
6. Warehouse slot congestion
7. No starter codebase
8. Unclear handoff
9. Tests and docs missing
10. No isolated workspace project

These map to checkout OmniTrix claims and must appear in the delivered pack — not marketing-only copy.

## Project overview

Downloadable Node API + SPA scaffold archive (tar.gz) + handoff — not unlimited custom build. for Client (Logistics): scoped digital delivery with live site, documentation, and invoice trail.

• Client: Client
• Industry context: Logistics
• Project: Software starter kit
• Stack baseline: Node.js API + static SPA shell (productized starter)
• Scope: starter deliverable complete — not unlimited custom build hours

## Delivered artifacts

1. Download software-scaffold.tar.gz from your portal fulfillment artifacts (primary product)
2. Extract / open: software-scaffold.tar.gz (download from your portal fulfillment artifacts)
3. README.md — local run + deploy steps
4. .env.example — copy to .env before start (no secrets committed)
5. tests/enhanced.test.js — smoke tests; fulfillment records testsPassed from real run
6. Handoff PDF + markdown bundle for operators

Acceptance: downloadable archive present; testsPassed=true from factory test run; build status completed.
Honesty: a PDF that only names a VPS path is not the product — the tar.gz archive is.

## How to run the scaffold

1. Download software-scaffold.tar.gz from the portal and extract it locally
2. cd into the extracted folder (see README inside the archive)
3. cp .env.example .env  (set JWT_SECRET before shared deploys)
4. npm test
5. npm start
6. Open http://localhost:4100 — curl /health and /api/v1/meta

Day-0 checklist: ☐ archive downloaded ☐ .env filled ☐ npm test green ☐ /health 200 ☐ SPA loads

## Architecture

• API routes under src/routes/api.js
• Schema / migrations under src/db/schema.sql
• Config via env (.env.example) — never hardcode credentials
• Static client shell in public/; CORS via CORS_ORIGIN in prod
• Health endpoint /health for uptime probes; structured JSON errors

Extend carefully: add feature flags for risky paths; keep healthz for uptime probes.
Architecture acceptance: ☐ route map ☐ env list ☐ no secrets in git ☐ healthz green

## Deployment runbook

1. Copy tree to host or containerize (Node 20+)
2. Set PORT, DATABASE_URL, JWT_SECRET, CORS_ORIGIN, NODE_ENV=production from .env.example
3. Apply src/db/schema.sql if using Postgres
4. npm test && npm start under systemd/PM2/Docker
5. TLS terminator in front; confirm /health and backup job
6. Record deploy timestamp and rollback tag

Rollback: previous image/tag + DB migration down plan. Milestone: first prod deploy with monitored error budget.
Day 0 checklist: ☐ env set ☐ migrate ☐ healthz ☐ TLS ☐ backup job scheduled

## Test plan & milestones

Checklist:
• ☐ Unit/smoke tests green in CI/local (npm test)
• ☐ Auth happy/fail paths when you add auth
• ☐ Critical business flow E2E
• ☐ Backup/restore note for Day 0
• ☐ Week 2: performance snapshot
• ☐ Day 30: change-request backlog triage

Milestones: M1 code delivery · M2 deploy · M3 acceptance sign-off.

## Support & change control

Prepared for Client. Route change requests via dashboard support with acceptance criteria and KPI impact.

• SLA: acknowledge within 1 business day unless retainer says otherwise
• Security issues: escalate immediately; rotate secrets if needed
• Do not ship with placeholder credentials from .env.example

## Order delivery scope

This deliverable is scoped to order **ORD-844ACD-0A64** for **Client**.

- Payment id: `99feea72-c1de-46c5-914f-1b7d7c844acd`
- Fulfillment job: `edc61112-920f-4837-81a4-8d7fb9c70a64`
- Do not reuse findings verbatim for another payment — rediscover against this order’s intake.

Kickoff questions unique to this order (owner + evidence):
1. What changed in Client's stack since the last engagement (order ORD-844ACD-0A64)?
2. Which KPI must move first within 30 days for order ORD-844ACD-0A64?
3. Who approves go-live for payment 99feea72…?