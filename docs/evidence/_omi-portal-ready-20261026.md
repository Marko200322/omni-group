# OMI + logged-in portal readiness

Generated: 2026-10-26T01:11:04.854Z
Overall: **PASS**
API: `http://164.68.127.15:3000` · Web: `http://164.68.127.15:3010`

## OMI public (multi-industry)
- Verdict: **PASS** (3/3)
- healthcare: PASS · hits=[audit, landing, sales-enablement] · price=true · ctx=true
- construction: PASS · hits=[integration, workflow-design] · price=true · ctx=true
- retail: PASS · hits=[audit, reputation-management] · price=true · ctx=true

## OMI authenticated (support avatar)
- Verdict: **PASS**
- Preview: Open Orders in the sidebar for live status, or Deliveries when files are ready to download.

## Login
- Verdict: **PASS** · role=admin · me=200

## Portal APIs
- Verdict: **PASS**
- me: PASS (HTTP 200)
- fulfillmentJobs: PASS (HTTP 200)
- invoices: PASS (HTTP 200)
- paymentsMethods: PASS (HTTP 200)
- introPromo: PASS (HTTP 200)
- supportMine: PASS (HTTP 200)
- supportTickets: PASS (HTTP 200)
- notifications: PASS (HTTP 200)
- documents: PASS (HTTP 200)

## Portal web routes
- Verdict: **PASS**
- /dashboard: PASS (307 → /login?next=%2Fdashboard)
- /dashboard/orders: PASS (307 → /login?next=%2Fdashboard%2Forders)
- /dashboard/deliveries: PASS (307 → /login?next=%2Fdashboard%2Fdeliveries)
- /dashboard/projects: PASS (307 → /login?next=%2Fdashboard%2Fprojects)
- /dashboard/tasks: PASS (307 → /login?next=%2Fdashboard%2Ftasks)
- /dashboard/billing: PASS (307 → /login?next=%2Fdashboard%2Fbilling)
- /dashboard/documents: PASS (307 → /login?next=%2Fdashboard%2Fdocuments)
- /dashboard/support: PASS (307 → /login?next=%2Fdashboard%2Fsupport)
- /dashboard/consultation: PASS (307 → /login?next=%2Fdashboard%2Fconsultation)
- /dashboard/account: PASS (307 → /login?next=%2Fdashboard%2Faccount)
- /dashboard/order: PASS (307 → /login?next=%2Fdashboard%2Forder)
- /login: PASS (200)
- /register: PASS (200)

## Client register
- Verdict: **PASS** (HTTP 201)

## Still Marko P2 (not claimed)
- Stripe LIVE · firma/VAT

Evidence JSON: `C:\dev\omni group\docs\evidence\_omi-portal-ready-20261026.json`
