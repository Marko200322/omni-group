/** Kanonska lista — sync sa docs/STATUS-KANON.md */

export type KanonStatus = 'DONE' | 'READY' | 'TI' | 'BLOCKED' | 'DEFERRED' | 'CANCELLED' | 'N/A' | 'PARTIAL';

export type KanonItem = {
  id: string;
  title: string;
  status: KanonStatus;
  owner?: string;
  note?: string;
  link?: string;
};

export type KanonSection = {
  id: string;
  title: string;
  subtitle?: string;
  items: KanonItem[];
};

export const STATUS_KANON_UPDATED = '2026-12-10';

export const KANON_SECTIONS: KanonSection[] = [
  {
    id: 'live',
    title: 'LIVE — potvrđeno',
    subtitle:
      'Catalog 23×50=1150 · prod OFF (novi server čeka) · IBAN launch, Stripe izbačen — sync docs/STATUS-KANON.md',
    items: [
      {
        id: 'LIVE-01',
        title: 'Site + API · M6 · budžet €600',
        status: 'BLOCKED',
        note: '164.68.127.15 ugašen 2026-12 — novi server + DNS (OMNI-FACTORY F-01/F-02)',
      },
      {
        id: 'LIVE-02',
        title: 'Fulfillment HARD PASS (historical 20×50=1000; catalog now 23×50=1150)',
        status: 'DONE',
        note: 'HARD-FINAL 2026-10-06 + thousand quality 1150/1150 2026-10-20 — see OMNI-FACTORY.md',
        link: '/dev/docs',
      },
      {
        id: 'LIVE-03',
        title: 'Stripe TEST + prices + webhook (not LIVE)',
        status: 'N/A',
        note: 'Stripe ne onboarduje RS firme — IBAN na lansiranju (P2-02 CANCELLED)',
      },
      { id: 'LIVE-04', title: 'Instantly + Resend + Hunter + OpenRouter + Apify', status: 'DONE' },
      { id: 'LIVE-05', title: 'Apollo · NB · ZB · Snov · D-ID · HeyGen · Cartesia', status: 'DONE' },
      { id: 'LIVE-06', title: 'SMTP + invoice PDF path', status: 'DONE' },
      { id: 'LIVE-07', title: 'Zoom join URL (3 kanala)', status: 'DONE' },
      { id: 'LIVE-08', title: 'GitHub main protection · VPS backup', status: 'DONE' },
      { id: 'LIVE-09', title: 'Rollback owner (Marko Kosic)', status: 'DONE' },
      { id: 'LIVE-10', title: 'Email DNS: Resend DKIM + SPF', status: 'DONE' },
      { id: 'LIVE-11', title: 'n8n outreach stub (nije live send)', status: 'DONE' },
      { id: 'LIVE-12', title: 'Legal stranice u kodu', status: 'DONE' },
      { id: 'LIVE-13', title: 'Redizajn UI', status: 'CANCELLED', note: 'Odbijen 2026-09-17' },
      { id: 'LIVE-14', title: 'Public catalog SSOT (20/20 MATCH)', status: 'DONE', note: '2026-09-24' },
      { id: 'LIVE-15', title: 'Prod schema 038–042', status: 'DONE', note: 'orgs, RBAC, dual currency' },
      {
        id: 'LIVE-16',
        title: 'Lead analysis → hot hunt (live harvest flag OFF)',
        status: 'DONE',
        note: 'Needs LEAD_LIVE_HARVEST_ON_KICKOFF for live harvest',
      },
      {
        id: 'LIVE-17',
        title: 'Gap audit: fulfillment PASS · GTM CONDITIONAL',
        status: 'DONE',
        note: 'PROJECT-GAP-AUDIT-20261007',
      },
    ],
  },
  {
    id: 'p0',
    title: 'P0 — Pre „sve spremno“',
    subtitle: 'Samo ti: DNS panel · provider UI · E2E',
    items: [
      { id: 'P0-01', title: 'DMARC TXT u Spaceship', status: 'DONE', owner: 'Agent', note: 'TXT verified 2026-09-20' },
      { id: 'P0-02', title: 'Resend Domains → Verify (send-only)', status: 'DONE', owner: 'Agent', note: 'receiving disabled; DNS OK' },
      { id: 'P0-03', title: 'Instantly warmup + env flag', status: 'DONE', owner: 'Agent', note: 'warmupComplete=true prod' },
      { id: 'P0-04', title: 'Slack webhook — kontakt form', status: 'DONE', owner: 'Agent', note: 'deploy 2026-09-20' },
      { id: 'P0-05', title: 'Slack webhook — ops', status: 'DONE', owner: 'Agent', note: 'deploy 2026-09-20' },
      { id: 'P0-06', title: 'Mystery shopper + Confirm → PDF u inboxu', status: 'DONE', owner: 'Agent', note: 'INV-202609-0879.pdf u Gmail' },
      { id: 'P0-07', title: 'Legal counsel sign-off', status: 'TI', owner: 'Ti' },
    ],
  },
  {
    id: 'p1',
    title: 'P1 — Deploy queue',
    subtitle: 'Zatvoreno 2026-09-17 — commit c9f32d9 · prod · migracija 037',
    items: [
      { id: 'P1-01', title: 'Paketi × industrije (package-industry-problems)', status: 'DONE', owner: 'Agent' },
      { id: 'P1-02', title: 'Maintenance tier-i + Stripe checkout', status: 'DONE', owner: 'Agent' },
      { id: 'P1-03', title: 'BFF package-context + DeliverableQuotePanel', status: 'DONE', owner: 'Agent' },
      { id: 'P1-04', title: 'InvoiceHistoryPanel + BFF /billing/invoices', status: 'DONE', owner: 'Agent' },
      { id: 'P1-05', title: 'Problem Hunter modul (API MVP)', status: 'DONE', owner: 'Agent' },
      { id: 'P1-06', title: 'Migracija 037–042 na prod', status: 'DONE', owner: 'Agent', note: '038–042 applied 2026-09-24' },
      { id: 'P1-07', title: 'Git commit + push P1 izmena', status: 'DONE', owner: 'Agent', note: 'c9f32d9' },
      { id: 'P1-08', title: 'Deploy na prod (SafeDeploy)', status: 'DONE', owner: 'Agent', note: 'stari server' },
      { id: 'P1-09', title: 'Launch fixes PR #27 (security, fulfillment, migracija 050, E2E 23/23)', status: 'DONE', owner: 'Agent', note: 'merge 2026-12-10 · CI 6/6' },
      { id: 'P1-10', title: 'Novi server: deploy + migracije do 050 + smoke', status: 'BLOCKED', owner: 'Agent + Ti', note: 'čeka server (F-01) i DNS (F-02)' },
    ],
  },
  {
    id: 'p2',
    title: 'P2 — NA KRAJU',
    subtitle: 'Firma (RS) podaci u env + online plaćanja posle IBAN-a',
    items: [
      { id: 'P2-01', title: 'Firma (RS) — COMPANY_* u prod env', status: 'TI', owner: 'Ti', note: 'bez toga fakture = payment_receipt' },
      { id: 'P2-02', title: 'Stripe LIVE + kartica smoke', status: 'CANCELLED', note: 'Stripe ne onboarduje RS firme' },
      { id: 'P2-03', title: 'PayPal Business', status: 'TI', owner: 'Ti' },
      { id: 'P2-04', title: 'Wise Business', status: 'TI', owner: 'Ti' },
      { id: 'P2-05', title: 'Kriptoman API', status: 'DEFERRED', owner: 'Ti' },
      { id: 'P2-06', title: 'FINANCE_URL aggregator', status: 'N/A', note: 'Namerno prazan' },
    ],
  },
  {
    id: 'p3-outbound',
    title: 'P3 — Outbound / enrich',
    subtitle: 'Opciono',
    items: [
      { id: 'P3-A01', title: 'LUSHA_API_KEY', status: 'DEFERRED' },
      { id: 'P3-A02', title: 'TAVILY_API_KEY', status: 'DEFERRED' },
      { id: 'P3-A03', title: 'ZOOMINFO_API_KEY', status: 'DEFERRED' },
      { id: 'P3-A04', title: 'Cold outbound send ON', status: 'BLOCKED', note: 'P0 DNS/warmup DONE; Instantly plan expired 402' },
      { id: 'P3-A05', title: 'Live n8n workflow', status: 'DEFERRED' },
      { id: 'P3-A06', title: 'Ads €200–300', status: 'DEFERRED' },
    ],
  },
  {
    id: 'p3-infra',
    title: 'P3 — Infra / ops',
    items: [
      { id: 'P3-D01', title: 'Staging VPS', status: 'DEFERRED' },
      { id: 'P3-D02', title: 'UptimeRobot', status: 'DEFERRED', note: '/api/health/live + /status ready' },
      { id: 'P3-D03', title: 'Plausible analytics', status: 'DEFERRED' },
      { id: 'P3-D04', title: 'GitHub CI required checks', status: 'DEFERRED' },
      { id: 'P3-D05', title: 'DMARC p=quarantine', status: 'DEFERRED' },
      { id: 'P3-D06', title: 'Nest TypeORM prod', status: 'N/A' },
    ],
  },
  {
    id: 'p3-product',
    title: 'P3 — Product backlog',
    items: [
      { id: 'P3-E01', title: 'Problem Hunter dedup (Faza 7)', status: 'DONE', note: 'company+category cross-source' },
      { id: 'P3-E02', title: 'F4-6 AI / email / upload', status: 'DEFERRED' },
      { id: 'P3-E03', title: 'Faza 6 K8s epic', status: 'DEFERRED' },
      { id: 'P3-F01', title: 'Obriši scripts/_tmp_nb_profile*', status: 'DONE', note: '2026-09-17' },
      { id: 'P3-G01', title: 'Redizajn UI', status: 'CANCELLED' },
    ],
  },
];

export const EMPTY_KEYS_PRIORITY = [
  'CONTACT_SLACK_WEBHOOK_URL',
  'SLACK_WEBHOOK_URL',
  'LUSHA_API_KEY',
  'TAVILY_API_KEY',
  'PAYPAL_CLIENT_ID',
  'WISE_API_KEY',
  'KRIPTOMAN_API_KEY',
];

export function countByStatus(sections: KanonSection[]) {
  const all = sections.flatMap((s) => s.items);
  const open = all.filter((i) => i.status === 'TI' || i.status === 'READY' || i.status === 'BLOCKED');
  const done = all.filter((i) => i.status === 'DONE');
  const p0Open = sections.find((s) => s.id === 'p0')?.items.filter((i) => i.status === 'TI').length ?? 0;
  const p1Open = sections.find((s) => s.id === 'p1')?.items.filter((i) => ['READY', 'BLOCKED'].includes(i.status)).length ?? 0;
  return { total: all.length, open: open.length, done: done.length, p0Open, p1Open };
}
