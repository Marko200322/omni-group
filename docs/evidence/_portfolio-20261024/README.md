# Factory portfolio run — 2026-10-24

Deploy: soft-deploy with uniquenessBrief on VPS (confirmed 7 hits in dist).  
Flow: IBAN checkout → mark-sent → admin confirm → fulfill.

## Packages (6/6 completed)

| Package | Industry | Payment | Arts | ORD | MD chars | Industry signals |
|---------|----------|---------|------|-----|----------|------------------|
| setup-quick | healthcare | e88218fc… | 3 | ORD-ED7717-91C2 | 6668 | HIPAA, healthcare |
| audit | finance | 275e333f… | 3 | ORD-C9266F-0200 | 9191 | KYC, AML, finance |
| seo-audit | technology | 22ecd566… | 3 | ORD-0C4CF1-311F | 6127 | Core Web Vitals, SEO |
| website-business | construction | 45b4b894… | 2 | ORD-4B0436-69FD | 7308 | construction; live `/sites/…` **HTTP 200** |
| reputation-management | retail | 76588e35… | 4 | ORD-9B2366-AA89 | 6823 | GBP, reviews |
| workflow-design | legal | aba34b80… | 3 | ORD-3A1657-8A7F | 6393 | legal SOP / conflict check |

All ORD refs **distinct**. Content SHA16 hashes all **different**.

Artifacts under this folder (`*/job.json`, `*_md.md`, companions).

## PASS
- Factory produced 6 diverse packs end-to-end after deploy
- Per-order uniqueness markers present (ORD-*)
- Industry-specific problem lists + body language differ by niche
- Construction site live on omnigrouptech.com/sites/… → 200

## WARN / bugs found
1. **Email notify flaky 502** on `/v1/notifications/email` (retries then Resend succeeds) — not blocking fulfillment
2. **Unknown task type** warnings: `module_activation`, `deliverable_fulfillment` — telemetry/task typing gap
3. **website-business** only **2** artifacts (no commercial companion) — thinner vs consulting packs (by product shape, but worth honesty note)
4. Some packs still inject generic valueProp line (“End-to-end delivery for X: CRM, automations…”) — residual template fluff inside otherwise unique packs
5. Client display name often generic **“Client”** (admin buyer) — uniqueness by ORD+industry works; personal branding stronger when real company name on checkout

## Not claimed
- Stripe LIVE / firma (P2)
- Marketing `/solutions` teasers are still formula (separate from paid packs)
