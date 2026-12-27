/**
 * Honest delivery contract per package — keep in sync with
 * atina-platform/atina/src/modules/billing/lib/package-delivery-spec.ts
 *
 * Pricing: anchorByPhase reflects what the factory can deliver today.
 * phaseUnlocks: merged into includes automatically when FACTORY_PHASE advances.
 * Checkout is open for every catalog package; phase/budget only change price and extras.
 */
import { applyAnchorDiscount } from './anchor-pricing';
import {
  FACTORY_PHASE_ORDER,
  getFactoryPhase,
  phaseGte,
  type FactoryPhase,
} from './factory-phase';
import type { ProdMode } from './prod-mode';
import { getProdMode } from './prod-mode';
import { saleStatusFromFlags, type OfferSaleStatus } from './sale-status';
import { parseIndustryPackageId } from './thousand-package-catalog';
import { applyPackagePriceFloor, getPackageIndustryMultiplier, isGlobalPricePackage, roundCategoryPrice } from './category-pricing';

export type { OfferSaleStatus } from './sale-status';

/** Recommended first-sale list — not a checkout gate. */
export const BUDGET_LAUNCH_PACKAGE_IDS = [
  'setup-quick',
  'audit',
  'landing',
  'website-business',
  'workflow-design',
  'support-priority',
] as const;

export type PhaseUnlock = {
  fromPhase: FactoryPhase;
  includes: string[];
  includesSr: string[];
};

export type PackageDeliverySpec = {
  deliverableId: string;
  description: string;
  descriptionSr: string;
  /** Base delivery at current factory phase (before phaseUnlocks merge). */
  includes: string[];
  excludes: string[];
  /** EUR anchor per factory phase — price = highest defined phase = current. */
  anchorByPhase: Partial<Record<FactoryPhase, number>>;
  /** Factory phase where extra capability is included — does not block checkout. */
  minCheckoutPhase?: FactoryPhase;
  /** Extra deliverables auto-added when factory reaches phase. */
  phaseUnlocks?: PhaseUnlock[];
  leanCheckout: boolean;
  fullCheckout: boolean;
  /** When true, never show Buy now — route to quote/contact. */
  quoteOnly?: boolean;
};

export const PACKAGE_DELIVERY_SPECS: PackageDeliverySpec[] = [
  {
    deliverableId: 'setup-quick',
    description:
      'PRODUCT/OPS: real portal entitlements (notifications + billing + CRM view + tasks), welcome onboarding tasks, setup PDF — automated in 24–48h. Automations NOT CONNECTED.',
    descriptionSr:
      'PROIZVOD/OPS: prava portal ovlašćenja (obaveštenja + billing + CRM pregled + tasks), welcome onboarding taskovi, setup PDF — 24–48h. Automatizacije NOT CONNECTED.',
    includes: [
      'Downloadable setup PDF + markdown pack',
      'Portal entitlements: notifications + billing + CRM view + tasks (not task-only theater)',
      'Welcome notification in portal inbox',
      'Actionable welcome onboarding tasks in Tasks queue',
      'Project created in your workspace',
      'Onboarding checklist in PDF',
    ],
    excludes: [
      'Custom domain on your DNS',
      'Dedicated VPS for the client',
      'CRM DEMO pipeline seed (see Full onboarding)',
      'External automations CONNECTED',
    ],
    anchorByPhase: { M0: 349, M1: 399, M3: 419, M4: 419, M6: 690 },
    phaseUnlocks: [
      {
        fromPhase: 'M0',
        includes: ['Branded portal welcome PDF (logo + company name from signup)'],
        includesSr: ['Branded portal welcome PDF (logo + naziv firme iz registracije)'],
      },
      {
        fromPhase: 'M0',
        includes: ['Custom-domain DNS checklist PDF (you keep DNS control)'],
        includesSr: ['DNS checklist PDF za custom domen (DNS ostaje kod vas)'],
      },
      {
        fromPhase: 'M1',
        includes: ['Contact form ? CRM lead sync when inbound is live'],
        includesSr: ['Kontakt forma ? CRM sync kad inbound faza bude aktivna'],
      },
      {
        fromPhase: 'M3',
        includes: ['Client public site slot linked in portal'],
        includesSr: ['Javni sajt klijenta povezan na portalu'],
      },
      {
        fromPhase: 'M4',
        includes: ['EU SMB competitive benchmark sheet (PDF) for your industry'],
        includesSr: ['EU SMB benchmark cena/ponuda (PDF) za vašu industriju'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'setup-full',
    description:
      'CRM seeded with labeled DEMO/industry template leads, automation module enabled (external automations NOT CONNECTED), substantial migration CSV + training outline, 30-day support window.',
    descriptionSr:
      'CRM sa oznacenim DEMO/industry sample leadovima, automation modul (eksterne automatizacije NOT CONNECTED), CSV + training outline, 30-dnevni support.',
    includes: [
      'Setup PDF + CRM with labeled DEMO / industry template samples',
      'Entitlements: CRM, automation, notifications, billing',
      'Substantial migration CSV template (download)',
      'Training outline (module honesty: automations NOT CONNECTED)',
      '30-day support window registered',
    ],
    excludes: [
      'Hands-on data migration from legacy tools',
      'Live training calls (add Support retainer)',
      'Daily human support without retainer',
      'Claiming external automations are connected',
    ],
    anchorByPhase: { M1: 890, M3: 1095, M4: 1095, M6: 1590 },
    minCheckoutPhase: 'M1',
    phaseUnlocks: [
      {
        fromPhase: 'M2',
        includes: ['Automation workflow templates seeded from your industry'],
        includesSr: ['Automation workflow templates seeded from your industry'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'setup-custom',
    description:
      'Client-executable production deploy runbook (DNS/SSL/backup/monitoring marked PENDING), CRM seed, entitlements, enterprise setup PDF — your ops team executes go-live.',
    descriptionSr:
      'Klijentski production deploy runbook (DNS/SSL/backup/monitoring = PENDING), CRM seed, ovlašćenja, enterprise setup PDF — vaš ops tim izvršava go-live.',
    includes: [
      'Production deploy runbook JSON (actionable checklist)',
      'Honest PENDING status for DNS/SSL/backup/monitoring',
      'CRM demo seed + portal entitlements',
      'Custom-tier setup PDF',
      'Admin handoff runbook section',
    ],
    excludes: [
      'Remote deploy onto client-owned servers',
      'Claiming SSL/domain done when not provisioned',
      '24/7 SLA operations',
      'Backup/monitoring live on client infra without your execution',
    ],
    anchorByPhase: { M3: 1190, M4: 1190, M6: 1290 },
    minCheckoutPhase: 'M3',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'audit',
    description:
      'SERVICE + DOCS: workspace, kickoff ticket, Billing invoice, commercial pack + AI-assisted audit PDF (not a pentest; not PDF-only).',
    descriptionSr:
      'USLUGA + DOCS: workspace, kickoff ticket, faktura u Billing, commercial pack + AI audit PDF (nije pentest; nije samo PDF).',
    includes: [
      'Kickoff ticket + workspace project',
      'Invoice / receipt in Billing',
      'Commercial delivery pack',
      'PDF report (6+ sections) + markdown',
      'Industry-specific recommendations',
    ],
    excludes: [
      'On-site inspection',
      'Penetration testing',
      'Legal compliance sign-off',
      'Live product hosting',
    ],
    anchorByPhase: { M0: 449, M2: 539, M4: 539, M6: 890 },
    phaseUnlocks: [
      {
        fromPhase: 'M0',
        includes: ['Security hygiene checklist (10 items, self-assessment)'],
        includesSr: ['Security hygiene checklist (10 stavki, self-assessment)'],
      },
      {
        fromPhase: 'M1',
        includes: ['Stack comparison table vs 3 common alternatives in your niche'],
        includesSr: ['Tabela poređenja stack-a sa 3 uobičajene alternative u niši'],
      },
      {
        fromPhase: 'M2',
        includes: ['Competitor snapshot appendix (scraper-assisted)'],
        includesSr: ['Prilog sa competitor snapshot-om (scraper)'],
      },
      {
        fromPhase: 'M4',
        includes: ['Lead-enrichment notes for sales follow-up'],
        includesSr: ['Lead enrichment beleške za sales follow-up'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'integration',
    description:
      'SERVICE + DOCS + config: kickoff/workspace + integration-config.json (DOCUMENTED_NOT_LIVE) + guide PDF — tools not pre-wired.',
    descriptionSr:
      'USLUGA + DOCS + config: kickoff/workspace + integration-config.json (DOCUMENTED_NOT_LIVE) + vodic PDF — alati nisu unapred povezani.',
    includes: [
      'Kickoff ticket + workspace + invoice',
      'Integration guide PDF',
      'integration-config.json (env map, webhooks, retry — not live)',
      'Onboarding checklist for when you add API keys',
      'Sample event payloads for developers',
    ],
    excludes: [
      'Live connection to client Stripe/ERP/CRM (CONFIGURATION REQUIRED — external credentials)',
      'OAuth app registration on third-party tools (CONFIGURATION REQUIRED — external)',
      'Claiming tools are already connected without your API keys',
      'Live wired integration',
    ],
    anchorByPhase: { M2: 690, M4: 690, M6: 890 },
    minCheckoutPhase: 'M2',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'custom-scoped',
    description:
      'Bounded Po meri: written scope cap (max one workflow or connector map), kickoff, integration guide + config JSON — fulfills as integration handler; not unlimited custom build.',
    descriptionSr:
      'Ograničen Po meri: pisan cap obima (najviše jedan workflow ili mapa konektora), kickoff, integration vodič + config JSON — isporuka kao integration; nije neograničen custom build.',
    includes: [
      'Written scope cap PDF section (max one bounded workflow or connector map)',
      'Kickoff ticket + workspace + invoice',
      'Integration guide PDF + integration-config.json (documented, not live)',
      'Exclusion list (no pentest, no legal/medical certification)',
      'Checkout optional maintenance tier after delivery',
    ],
    excludes: [
      'Unlimited custom software development',
      'Production deploy on client infra without their team',
      'Legal, medical, or financial advice',
      'Regulatory compliance sign-off or penetration test',
      'Live OAuth/API wiring without client credentials',
    ],
    anchorByPhase: { M2: 790, M4: 890, M6: 990 },
    minCheckoutPhase: 'M2',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'custom-combo',
    description:
      'Pick 2–5 one-time packages for your industry and pay once. The price is the sum of each package’s list price for your industry (e.g. landing + audit); every part is delivered as if bought on its own.',
    descriptionSr:
      'Izaberite 2–5 jednokratnih paketa za industriju; cena = zbir anchor cena svakog SKU-a (npr. landing + audit). Isporuka pokreće svaki deo.',
    includes: [
      'Choose 2–5 one-time packages on the order page',
      'Each part priced at its catalog list price for your industry',
      'One payment covering all selected parts',
      'Each part delivered with the same outputs as buying it alone',
      'Optional maintenance tier after delivery (checkout add-on)',
    ],
    excludes: [
      'Volume discount or invented bundle price',
      'Monthly retainers inside the combo',
      'Unlimited custom development',
      'Legal/medical certification or pentest',
    ],
    anchorByPhase: { M2: 0, M4: 0, M6: 0 },
    minCheckoutPhase: 'M2',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'workflow-design',
    description:
      'SERVICE + DOCS: kickoff ticket, workspace, invoice + workflow/SOP PDF pack — documents accompany the engagement.',
    descriptionSr:
      'USLUGA + DOCS: kickoff ticket, workspace, faktura + workflow/SOP PDF — dokument prati uslugu.',
    includes: [
      'Kickoff ticket + workspace + invoice',
      'Workflow design PDF + markdown',
      'SOP sections per process step',
      'Roles and KPIs section',
      'Rollout plan section',
    ],
    excludes: [
      'Building automations in client tools (add Setup or Integration)',
      'Live automation CONNECTED',
    ],
    anchorByPhase: { M0: 590, M2: 690, M4: 690, M6: 890 },
    phaseUnlocks: [
      {
        fromPhase: 'M3',
        includes: ['Automation module activation map for your portal'],
        includesSr: ['Mapa automation modula za vaš portal'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'support-priority',
    description:
      'Care plan — Care Plus (€450/month, same price in every country and industry): welcome PDF, SLA/onboarding pack, support queue with a 24h response target, kickoff ticket, up to 5 hours of changes a month, uptime monitoring, daily backups, quarterly SEO + AI visibility check, monthly health-check and quarterly review call — human replies by our team. Care Basic €250 and Care Pro €750 are add-ons with one-time packages.',
    descriptionSr:
      'Care plan — Care Plus (€450/mesečno, ista cena u svakoj zemlji i industriji): welcome PDF, SLA/onboarding paket, support queue sa ciljem odziva 24h, kickoff tiket, do 5 sati izmena mesečno, uptime monitoring, dnevni backup, kvartalna SEO + AI visibility provera, mesečni health-check i kvartalni review poziv — odgovori našeg tima. Care Basic €250 i Care Pro €750 su dodaci uz jednokratne pakete.',
    includes: [
      'Welcome PDF',
      'SLA & onboarding pack (downloadable)',
      'FAQ seed (industry Q&A)',
      'Support queue with 24h response target + persisted kickoff ticket',
      'Health-check PDF at kickoff (retainer scheduler refreshes it monthly)',
      'Up to 5 hours of changes per month (text, images, prices, small layout edits), requested as tickets',
      'Uptime monitoring of the delivered site or portal and daily backups kept 14 days',
      'Security and platform updates, fixes for bugs in what we delivered',
      'Quarterly SEO + AI visibility check of the delivered site with a list of fixes',
      'Quarterly 30-minute review call',
      'Workspace project visible in portal',
      'Notifications, AI support assistant, and ticket inbox',
      'Maintenance & support included in monthly subscription price',
    ],
    excludes: [
      'Unlimited dev hours (unused change hours do not carry over; larger work is quoted first)',
      'Emergency weekend SLA',
      'Separate maintenance invoice (Care is the maintenance)',
      'Measuring citations in ChatGPT, Perplexity, Gemini or Claude',
      'Live LinkedIn/Google Ads campaign management',
    ],
    anchorByPhase: { M6: 450 },
    phaseUnlocks: [
      {
        fromPhase: 'M0',
        includes: ['FAQ seed document (10 Q&A from your industry catalog)'],
        includesSr: ['FAQ seed dokument (10 pitanja/odgovora iz industry kataloga)'],
      },
      {
        fromPhase: 'M0',
        includes: ['Support ticket categories preset in portal'],
        includesSr: ['Unapred podešene kategorije support tiketa u portalu'],
      },
      {
        fromPhase: 'M1',
        includes: ['Email notification on new support ticket'],
        includesSr: ['Email obaveštenje na novi support ticket'],
      },
      {
        fromPhase: 'M3',
        includes: ['Monthly health-check PDF auto-generated'],
        includesSr: ['Mesecni health-check PDF automatski'],
      },
      {
        fromPhase: 'M6',
        includes: ['AI avatar FAQ bot when HeyGen/D-ID keys are live'],
        includesSr: ['AI avatar FAQ bot kad su HeyGen/D-ID kljucevi aktivni'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'support-dedicated',
    description:
      'Dedicated retainer: 8h response target, SLA pack, kickoff ticket, video-meetings module, monthly health-check task, Slack notify when configured.',
    descriptionSr:
      'Dedicated retainer: cilj odziva 8h, SLA paket, kickoff tiket, video-meetings modul, mesecni health-check, Slack obaveštenje.',
    includes: [
      'Welcome PDF',
      'SLA & onboarding pack (downloadable)',
      'FAQ seed (industry Q&A)',
      'Support queue with 8h response target + persisted kickoff ticket',
      'Health-check PDF at kickoff and monthly refresh',
      'Workspace project visible in portal',
      'Video meetings module',
      'Monthly health-check task',
      'Maintenance, monitoring & support included in monthly price',
    ],
    excludes: [
      'Private Slack channel setup on client workspace (we notify via webhook)',
      'Live LinkedIn/Google Ads campaign management',
    ],
    anchorByPhase: { M2: 449, M4: 549, M6: 790 },
    minCheckoutPhase: 'M2',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'landing',
    description:
      'Live client-branded landing at /sites/{slug} with niche sales copy (AI + vertical pack) — complete product after publish.',
    descriptionSr:
      'Live klijentski landing na /sites/{slug} sa niche copy-jem (AI + vertical pack) — kompletan proizvod nakon objave.',
    includes: [
      'Published live URL under client brand title',
      'Niche-specific sales copy (not Omni template chrome)',
      'Contact section on the landing',
      'Delivery handoff PDF (URL + analytics/pixel guides)',
    ],
    excludes: [
      'Custom domain DNS',
      'Stock photography licensing',
      'Unlimited revision rounds / brand-voice rewrite',
    ],
    anchorByPhase: { M6: 575 },
    phaseUnlocks: [
      {
        fromPhase: 'M0',
        includes: ['Favicon + Open Graph meta tags on published page'],
        includesSr: ['Favicon + Open Graph meta tagovi na objavljenoj stranici'],
      },
      {
        fromPhase: 'M1',
        includes: ['Plausible/GA4 placeholder snippet guide (you add the ID)'],
        includesSr: ['Vodic za Plausible/GA4 snippet (vi dodajete ID)'],
      },
      {
        fromPhase: 'M3',
        includes: ['Retargeting pixel placement guide'],
        includesSr: ['Vodic za retargeting pixel'],
      },
      {
        fromPhase: 'M4',
        includes: ['Competitor landing teardown checklist (PDF)'],
        includesSr: ['Checklist analize konkurentske landing strane (PDF)'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'website-business',
    description:
      'PRODUCT + SERVICE + DOCS: multi-page client-branded business site (5+ pages) live at /sites/{slug}, kickoff ticket, commercial delivery pack, portal Billing/Tasks — not URL+PDF alone.',
    descriptionSr:
      'PROIZVOD + USLUGA + DOCS: visestrani klijentski sajt (5+ strana) live na /sites/{slug}, kickoff ticket, commercial pack, portal Billing/Tasks — nije samo URL+PDF.',
    includes: [
      'Live URL with 5+ niche pages under client brand',
      'Workspace project + kickoff support ticket',
      'Commercial delivery pack + portal Billing/Tasks entitlements',
      'Services, pricing, contact (and supporting) pages with multi-section copy',
      'Delivery handoff PDF (URL + GBP/analytics guides)',
    ],
    excludes: [
      'Custom domain',
      'CMS training',
      'Copywriting beyond AI/vertical first draft',
      'Custom photography / illustration',
    ],
    anchorByPhase: { M6: 1240 },
    phaseUnlocks: [
      {
        fromPhase: 'M0',
        includes: ['sitemap.xml + robots.txt on live site'],
        includesSr: ['sitemap.xml + robots.txt na live sajtu'],
      },
      {
        fromPhase: 'M2',
        includes: ['Google Business Profile setup checklist PDF'],
        includesSr: ['Google Business Profile setup checklist PDF'],
      },
      {
        fromPhase: 'M3',
        includes: ['Monthly content refresh task (retainer upsell path)'],
        includesSr: ['Mesecni content refresh task (put ka retaineru)'],
      },
      {
        fromPhase: 'M4',
        includes: ['Contact form ? CRM lead sync when inbound is live'],
        includesSr: ['Kontakt forma ? CRM sync kad inbound faza bude aktivna'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'website-ecommerce',
    description:
      'Complete sellable storefront: live client-branded shop at /sites/{slug} with industry catalog (4+ products), cart, inventory per SKU, configurable tax/shipping, and working order path (bank transfer always; Stripe TEST when platform keys are configured). Stripe LIVE / Connect: CONFIGURATION REQUIRED (external).',
    descriptionSr:
      'Kompletna prodavnica: live shop na /sites/{slug} sa industrijskim katalogom (4+ proizvoda), korpom, zalihama po SKU, podesivim porezom/dostavom i radnim order path-om (bank transfer uvek; Stripe TEST kad su kljucevi konfigurisani). Stripe LIVE / Connect: CONFIGURATION REQUIRED (eksterno).',
    includes: [
      'Live storefront URL (/sites/{slug})',
      'Shop page always present for ecommerce',
      '4+ industry-real catalog products visible in UI',
      'Working cart + shop order API (bank transfer always; Stripe TEST when configured)',
      'Inventory quantity per SKU with stock decrement on order',
      'Configurable tax rate and flat shipping in shop settings (structured on each order)',
      'Order confirmation visible to site owner (CRM contact + in-app notification + order list)',
      'Client-branded title and tagline (not System Admin / Omni chrome)',
      'Delivery handoff PDF with live URL and payment configuration notes',
    ],
    excludes: [
      'Stripe LIVE keys and client Stripe Connect / own merchant account wiring (EXTERNAL CONFIGURATION REQUIRED)',
      'Carrier/API shipping rate engines (flat shipping setting is included)',
      'Product photography and final SKU pricing sign-off (client replaces seed catalog)',
      'Payment processing fees',
      'Ads / remarketing pixel account IDs (EXTERNAL CONFIGURATION REQUIRED)',
    ],
    // Bank-transfer storefront price (cards = CONFIGURATION REQUIRED).
    anchorByPhase: { M6: 1490 },
    minCheckoutPhase: 'M3',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'white-label-setup',
    description:
      'White-label brand PDF plus live partner landing (client-branded, not Omni chrome) — complete packaging product.',
    descriptionSr:
      'White-label brand PDF plus live partner landing (klijentski brand, bez Omni chrome-a) — kompletan packaging proizvod.',
    includes: [
      'Brand & packaging PDF',
      'Live partner landing under client brand',
      'Partner resale positioning copy on landing',
      'Favicon + Open Graph meta on partner page',
      'One-pager section for partner pitch in PDF',
    ],
    excludes: [
      'Partner legal agreements (CONFIGURATION REQUIRED — external counsel)',
      'Custom domain DNS (not automated — partner owns DNS)',
    ],
    anchorByPhase: { M2: 1290, M4: 1290, M6: 1590 },
    minCheckoutPhase: 'M2',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'sales-enablement',
    description:
      'SERVICE + DOCS: kickoff ticket, workspace, invoice + sales scripts/FAQ/closing checklist PDF.',
    descriptionSr:
      'USLUGA + DOCS: kickoff ticket, workspace, faktura + sales skripte/FAQ/closing checklist PDF.',
    includes: [
      'Kickoff ticket + workspace + invoice',
      'Sales enablement PDF + markdown',
      'Industry-specific hooks',
      'FAQ from catalog',
      'Demo script + closing checklist',
    ],
    excludes: ['Live sales calls', 'CRM setup for sales team'],
    anchorByPhase: { M2: 690, M4: 690, M6: 890 },
    minCheckoutPhase: 'M2',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'vertical-package',
    description:
      'Monthly: vertical brief PDF, CRM seed, SLA/onboarding pack, workspace project, CRM + automation + billing modules for your industry.',
    descriptionSr:
      'Mesecno: vertical brief PDF, CRM seed, SLA/onboarding paket, workspace projekat, moduli CRM + automation + billing.',
    includes: [
      'Vertical solution PDF',
      'CRM pipeline seeded',
      'SLA & onboarding pack + kickoff ticket',
      'FAQ seed (industry Q&A)',
      'Workspace project visible in portal',
      'Modules: CRM, automation, billing',
      'Monthly vertical ops refresh (CRM/module status pack via retainer scheduler)',
    ],
    excludes: [
      'Video avatar (CONFIGURATION REQUIRED — AI-support retainer + HeyGen/D-ID keys)',
      'Outbound lead hunting in lean mode',
      'Live LinkedIn or Google Ads sync before you connect your own ad accounts (CONFIGURATION REQUIRED)',
    ],
    anchorByPhase: { M2: 249, M4: 249, M6: 349 },
    minCheckoutPhase: 'M2',
    phaseUnlocks: [
      {
        fromPhase: 'M4',
        includes: ['Weekly lead report artifact in CRM'],
        includesSr: ['Nedeljni lead izveštaj u CRM-u'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'lead-gen-retainer',
    description:
      'One-time outbound setup, delivered after payment with no monthly fee: CRM pipeline stages, email sequence templates, a weekly outreach plan and a channel board built for your industry. Each channel (LinkedIn, Google Ads, Apollo) is shown as connected or not connected. Ad sync and contact research start only after you connect your own accounts; until then the kit contains no lead lists.',
    descriptionSr:
      'Jednokratno podešavanje outbound prodaje, isporučeno nakon plaćanja, bez mesečne naplate: faze CRM toka, šabloni imejl sekvenci, nedeljni plan kontakata i tabla kanala prilagođeni vašoj delatnosti. Za svaki kanal (LinkedIn, Google Ads, Apollo) vidite da li je povezan. Sinhronizacija oglasa i pretraga kontakata počinju tek kada povežete svoje naloge; do tada paket ne sadrži liste kontakata.',
    includes: [
      'Welcome PDF',
      'Channel status board: LinkedIn, Google Ads and Apollo shown as connected or not connected',
      'Pipeline workspace: CRM stages, sequence templates and a weekly plan for your industry',
      'CRM and outreach workspace with portal tasks and a kickoff ticket',
      'Kickoff report (lists real contacts only once your prospecting accounts are connected; until then it shows zero leads)',
      'SLA & onboarding pack',
      'Workspace project visible in portal',
    ],
    excludes: [
      'Guaranteed qualified meetings',
      'LinkedIn, Google Ads or Apollo prospecting before you connect your own accounts (CONFIGURATION REQUIRED)',
      'Invented lead counts or simulated lead lists — reports only count real contacts',
      'Monthly managed outbound (offered separately once channels are connected)',
    ],
    anchorByPhase: { M6: 690 },
    minCheckoutPhase: 'M4',
    phaseUnlocks: [
      {
        fromPhase: 'M5',
        includes: ['Small campaign suggestions in the kickoff report'],
        includesSr: ['Predlozi malih kampanja u kickoff izveštaju'],
      },
      {
        fromPhase: 'M6',
        includes: ['Apollo contact batches once your Apollo account is connected (CONFIGURATION REQUIRED)'],
        includesSr: ['Apollo liste kontakata kada povežete svoj Apollo nalog (CONFIGURATION REQUIRED)'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'ai-support-retainer',
    description:
      'Monthly AI support for your customers: a knowledge base built from your FAQ, a ticket queue where AI drafts the first reply, a support inbox and an onboarding pack. A video avatar is optional and needs your own HeyGen or D-ID account (CONFIGURATION REQUIRED).',
    descriptionSr:
      'Mesečna AI podrška za vaše klijente: baza znanja napravljena od vaših čestih pitanja, red tiketa u kome AI piše prvi odgovor, inbox za podršku i paket za uvođenje. Video avatar je opcioni i traži vaš HeyGen ili D-ID nalog (CONFIGURATION REQUIRED).',
    includes: [
      'Welcome PDF',
      'Knowledge base starter built from your FAQ',
      'SLA & onboarding pack + kickoff ticket + ticket queue',
      'AI first reply on support tickets, with concrete next steps',
      'Workspace project visible in portal',
      'AI assistant, video meetings and support inbox modules',
      'Setup report that states whether the video avatar is connected',
    ],
    excludes: [
      'Realistic video avatar without your own HeyGen or D-ID account (CONFIGURATION REQUIRED)',
    ],
    anchorByPhase: { M3: 279, M4: 279, M5: 279, M6: 349 },
    minCheckoutPhase: 'M3',
    phaseUnlocks: [
      {
        fromPhase: 'M6',
        includes: ['Video avatar replies once your HeyGen or D-ID account is connected (CONFIGURATION REQUIRED)'],
        includesSr: ['Video avatar odgovori kada povežete svoj HeyGen ili D-ID nalog (CONFIGURATION REQUIRED)'],
      },
    ],
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'custom-software',
    description:
      'Productized starter software: downloadable Node API + SPA scaffold archive (tar.gz) with README, .env.example, smoke tests, and handoff PDF — not a finished custom product or unlimited build hours.',
    descriptionSr:
      'Produktivizovani starter softver: preuzimivi Node API + SPA scaffold arhiv (tar.gz) sa README, .env.example, smoke testovima i handoff PDF — nije gotov custom proizvod ni neograničeni razvoj.',
    includes: [
      'Downloadable software-scaffold.tar.gz from portal fulfillment artifacts',
      'README with run and deploy instructions inside the archive',
      '.env.example for local/staging secrets',
      'Smoke tests with testsPassed from real test run',
      'Software handoff PDF (run/deploy documented)',
      'API routes + static SPA shell + SQL schema starter',
    ],
    excludes: ['Unlimited feature development', 'Production launch on client infra', 'App store deployment'],
    anchorByPhase: { M3: 1190, M4: 1190, M6: 1490 },
    minCheckoutPhase: 'M3',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'bundle-portal-presence',
    description:
      'PRODUCT/OPS: quick client portal (login, billing, CRM view, welcome tasks, setup PDF) plus live niche landing — cheaper than buying setup + landing separately.',
    descriptionSr:
      'PROIZVOD/OPS: brzi portal (login, billing, CRM pregled, welcome taskovi, setup PDF) + live landing za nišu — jeftinije nego setup + landing odvojeno.',
    includes: [
      'Everything in Quick setup (incl. CRM view + onboarding tasks)',
      'Everything in Landing + copy',
      'Single project timeline in portal',
      'Industry-tailored landing copy',
    ],
    excludes: [
      'Custom domain DNS',
      'Full CRM onboarding / DEMO seed (see Full onboarding)',
      'External automations CONNECTED',
    ],
    // ~14% below setup-quick + landing bought separately.
    anchorByPhase: { M6: 1090 },
    minCheckoutPhase: 'M3',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'bundle-sales-launch',
    description:
      'Live landing plus sales enablement (service companion + PDF) — launch sales and marketing together.',
    descriptionSr:
      'Live landing + sales enablement (service companion + PDF) — prodaja i marketing odjednom.',
    includes: [
      'Live public landing URL',
      'Sales enablement PDF + markdown',
      'Niche outreach hooks in PDF',
      'Contact section on landing',
    ],
    excludes: ['Custom domain', 'Live sales calls', 'CRM setup'],
    // ~12% below landing + sales-enablement bought separately.
    anchorByPhase: { M6: 1290 },
    minCheckoutPhase: 'M3',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'bundle-ops-clarity',
    description:
      'SERVICE + DOCS: audit + workflow PDFs with kickoff/service companion + invoice — dual consulting pack, not PDF theater.',
    descriptionSr:
      'USLUGA + DOCS: audit + workflow PDF sa kickoff/service companion + fakturom — dual consulting pack, ne PDF theater.',
    includes: [
      'Kickoff ticket + workspace + invoice',
      'Full audit PDF + markdown',
      'Workflow & SOP PDF + markdown',
      'Commercial delivery pack',
      '90-day roadmap cross-linked in audit',
    ],
    excludes: [
      'On-site visit',
      'Building automations in your tools',
    ],
    anchorByPhase: { M3: 1090, M4: 1090, M6: 1490 },
    minCheckoutPhase: 'M3',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'seo-audit',
    description:
      'SERVICE + DOCS: you give your website (and up to 3 competitors) at checkout; we crawl it (status codes, titles/meta, headings, canonicals, sitemap/robots, broken links), measure Core Web Vitals on mobile, benchmark speed and content against your competitors, checks AI search readiness (whether AI search crawlers may crawl the site, llms.txt, structured data) and deliver a dated PDF with the measured numbers plus a 90-day roadmap (one-time). On-page CMS edits NOT CONNECTED until CMS access granted.',
    descriptionSr:
      'USLUGA + DOKUMENTI: pri porudžbini unosite adresu sajta (i do 3 konkurenta); mi ga crawl-ujemo (statusi, naslovi/meta, naslovi H1, canonical, sitemap/robots, pokvareni linkovi), merimo Core Web Vitals na mobilnom, poredimo brzinu i sadržaj sa konkurencijom, proveravamo spremnost za AI pretragu (da li AI crawleri smeju da pristupe sajtu, llms.txt, strukturirani podaci) i isporučujemo PDF sa izmerenim brojevima i datumom merenja + 90-dnevni plan (jednokratno). CMS izmene NOT CONNECTED dok nema pristupa.',
    includes: [
      'Site crawl (up to 30 pages): status codes, redirects, titles/meta, headings, canonicals, robots.txt, XML sitemap, broken links',
      'Core Web Vitals measured on mobile (PageSpeed Insights or Lighthouse), with source and date',
      'Keyword and content gap vs your competitors (from their page content)',
      'Competitor benchmark: same crawl and speed test on up to 3 competitors you name',
      'AI search readiness: robots.txt access for GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot and Google-Extended, llms.txt, structured-data coverage',
      'Prioritized fix list built from the measured issues',
      '90-day SEO roadmap (client-executable; not auto CMS edits)',
      'Pages CSV + raw measurements JSON',
      'Kickoff ticket + service companion',
    ],
    excludes: [
      'CMS access / content changes (CONFIGURATION REQUIRED)',
      'Automatic monthly on-page SEO without CMS access',
      'Ranking positions, search volumes and backlink data (need Search Console or a paid SEO data provider)',
      'How often AI assistants mention or cite your business (not measured)',
      'Backlink building / outreach',
      'Google Ads / PPC management',
    ],
    anchorByPhase: { M6: 740 },
    minCheckoutPhase: 'M6',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'email-marketing',
    description:
      'One-time setup — SERVICE + DOCS: campaign strategy, 4 email sequences, 2 SMS blueprints, audience segmentation, compliance checklist. No monthly fee while sending is not connected. Sending infrastructure CONFIGURATION REQUIRED (Resend/Twilio API keys).',
    descriptionSr:
      'Jednokratno podešavanje — USLUGA + DOKUMENTI: strategija kampanja, 4 email sekvence, 2 SMS šablona, segmentacija publike, compliance checklista. Bez mesečne naplate dok slanje nije povezano.',
    includes: [
      'Campaign strategy document',
      '4 email sequence templates (welcome, nurture, re-engage, post-purchase)',
      '2 SMS campaign blueprints',
      'Audience segmentation framework',
      'CAN-SPAM / GDPR / TCPA compliance checklist',
      'KPI tracking dashboard template',
      'Kickoff ticket + SLA pack',
    ],
    excludes: [
      'Sending infrastructure setup (CONFIGURATION REQUIRED — Resend/Twilio keys)',
      'List building / lead acquisition',
      'Sending live campaigns without your send keys',
      'Ongoing monthly campaign management',
    ],
    anchorByPhase: { M6: 490 },
    minCheckoutPhase: 'M6',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'reputation-management',
    description:
      'One-time setup — SERVICE + DOCS: review funnel design, response templates, Google Business profile audit, monitoring dashboard plan. No monthly fee while automated requests are not connected (Google/Yelp API keys: CONFIGURATION REQUIRED).',
    descriptionSr:
      'Jednokratno podešavanje — USLUGA + DOKUMENTI: dizajn review levka, šabloni odgovora, audit Google Business profila, plan monitoringa. Bez mesečne naplate dok automatski zahtevi nisu povezani.',
    includes: [
      'Google Business Profile audit + optimization guide',
      'Review funnel design (trigger → ask → respond → amplify)',
      '15 response templates (positive, neutral, negative)',
      'Monitoring + alert setup plan',
      'Competitor review benchmark',
      'Growth targets + reporting framework',
      'Kickoff ticket + SLA pack',
    ],
    excludes: [
      'Google Business / Yelp API configuration (CONFIGURATION REQUIRED)',
      'Automated review requests without API keys',
      'Social media management',
      'Ongoing monthly review management',
    ],
    anchorByPhase: { M6: 290 },
    minCheckoutPhase: 'M6',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'content-pack',
    description:
      'Monthly content pack, cancel any month: every paid month (one PayPal order or bank transfer) delivers 4 blog articles of 500+ words with title, meta description and URL slug, 8 social media posts, 4 Google Business Profile posts and a 4-week posting calendar. English drafts written with AI assistance and tailored to your industry; you review and publish them — we do not post to your website, social accounts or Google profile.',
    descriptionSr:
      'Mesečni paket sadržaja, otkaz bilo kog meseca: svaki plaćeni mesec (jedna PayPal narudžbina ili uplata na račun) donosi 4 blog članka od 500+ reči sa naslovom, meta opisom i URL slug-om, 8 objava za društvene mreže, 4 Google Business Profile objave i kalendar objava za 4 nedelje. Nacrti na engleskom, pisani uz pomoć AI-ja i prilagođeni vašoj delatnosti; vi ih pregledate i objavljujete — mi ne objavljujemo na vašem sajtu, mrežama ni Google profilu.',
    includes: [
      '4 blog articles per month (500+ words each, title, meta description, URL slug)',
      '8 social media posts (LinkedIn/Facebook and Instagram versions) linked to the articles',
      '4 Google Business Profile posts',
      '4-week posting calendar with suggested dates',
      'PDF + Markdown files per article + posts CSV you can import into a scheduler',
      'New topics every month — previous months are not repeated',
      'Monthly ticket in your portal for questions about that month’s pack',
    ],
    excludes: [
      'Publishing to your website, social accounts or Google Business Profile',
      'Images, video or graphic design',
      'Languages other than English',
      'Guaranteed search rankings, traffic or leads',
      'Automatic card charging — each month is paid separately (PayPal order or bank transfer)',
    ],
    anchorByPhase: { M6: 249 },
    minCheckoutPhase: 'M6',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'website-subscription',
    description:
      'Monthly plan, no setup fee — PRODUCT + SERVICE: client-branded business site (5+ pages) live at /sites/{slug} right away, then on your own domain with automatic HTTPS once the DNS records check out. Hosting, platform updates and small edits (up to 1 hour per month, 24h response target) included. Cancel any month.',
    descriptionSr:
      'Mesečni plan bez troška na startu — PROIZVOD + USLUGA: klijentski poslovni sajt (5+ strana) odmah live na /sites/{slug}, zatim na vašem domenu sa automatskim HTTPS-om čim DNS zapisi prođu proveru. Hosting, ažuriranja platforme i sitne izmene (do 1 sat mesečno, odgovor u roku od 24h) uključeni. Otkaz bilo kog meseca.',
    includes: [
      'Live business site with 5+ pages under your brand',
      'Your own domain connected: DNS record check + automatic HTTPS certificate',
      'Domain registration in your company name on request (standard .com, .net, .eu or country domain; yearly fee included while the plan is active)',
      'Hosting and platform updates while the plan is active',
      'Small content edits up to 1 hour per month via your support ticket (24h response target)',
      'Delivery pack PDF with the exact DNS records for your domain',
      'Kickoff ticket + portal Billing/Tasks access',
    ],
    excludes: [
      'Premium or aftermarket domain names',
      'Email hosting / mailboxes on your domain',
      'Custom photography / illustration',
      'Copywriting beyond the AI/vertical first draft and the monthly edit hour',
      'Hosting after the plan is cancelled (page texts are exported on request)',
    ],
    anchorByPhase: { M6: 99 },
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'accessibility-audit',
    description:
      'SERVICE + DOCS: you give your website at checkout; we check up to 20 of its pages against WCAG 2.2 AA (page language, titles, image text alternatives, link and button names, form labels, headings, zoom blocking, captions tracks, skip links), run a Lighthouse/axe browser test on up to 3 key pages (adds colour contrast, ARIA and tap target size), and deliver a dated PDF with the measured results, a prioritized fix list, a manual test checklist and an accessibility statement draft for the European Accessibility Act (one-time). Automated tests find only part of WCAG barriers; this is not a manual expert audit, legal opinion or certificate.',
    descriptionSr:
      'USLUGA + DOKUMENTI: pri porudžbini unosite adresu sajta; proveravamo do 20 stranica prema WCAG 2.2 AA (jezik stranice, naslovi, alternativni tekst slika, nazivi linkova i dugmadi, oznake formi, naslovi H1–H6, blokiran zum, titlovi, skip linkovi), pokrećemo Lighthouse/axe test u pregledaču na do 3 ključne stranice (kontrast boja, ARIA, veličina dugmadi) i isporučujemo PDF sa izmerenim rezultatima i datumom, listom ispravki po prioritetu, checklistom za ručno testiranje i nacrtom izjave o pristupačnosti za European Accessibility Act (jednokratno). Automatski testovi pokrivaju samo deo WCAG zahteva; ovo nije ručni ekspertski audit, pravno mišljenje ni sertifikat.',
    includes: [
      'Crawl of up to 20 pages with HTML checks against WCAG 2.2 A/AA on every page',
      'Lighthouse accessibility test (axe-core) in a real browser on up to 3 key pages, incl. colour contrast',
      'Prioritized fix list: WCAG criterion, who is affected, where it fails and how to fix it',
      'Manual test checklist for what automated tests cannot decide (keyboard, focus, screen reader, zoom)',
      'Accessibility statement draft based on the findings (European Accessibility Act / BFSG)',
      '4-week remediation plan and re-test baseline',
      'Issues CSV + raw measurements JSON',
      'Kickoff ticket + service companion',
    ],
    excludes: [
      'Manual expert testing with screen readers or assistive technology',
      'Fixing the site, theme or CMS (your developer or a separate order)',
      'Legal advice, conformity certificate or guarantee of compliance',
      'Pages behind a login, native mobile apps and PDF documents',
      'Ongoing monitoring or monthly re-tests',
    ],
    anchorByPhase: { M6: 490 },
    minCheckoutPhase: 'M6',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'local-growth',
    description:
      'Monthly local visibility plan — SERVICE + DOCS, one pack per paid month: measured Google profile snapshot, Google Maps positions for up to 3 local search phrases, website local-signal check, 4 ready-to-publish Google Business Profile posts and reply drafts for your newest reviews. Month one adds a profile optimization sheet and a review request kit; from month two each pack compares against the previous month. You publish posts and send review requests yourself — we do not log into your Google profile and do not guarantee rankings.',
    descriptionSr:
      'Mesečni plan lokalne vidljivosti — USLUGA + DOKUMENTI, jedan paket po plaćenom mesecu: izmeren snimak Google profila, pozicije na Google mapama za do 3 lokalne fraze, provera lokalnih signala sajta, 4 gotove objave za Google Business Profile i nacrti odgovora na najnovije recenzije. Prvi mesec dodaje list za optimizaciju profila i komplet za traženje recenzija. Objave i zahteve za recenzije šaljete vi; ne pristupamo vašem Google profilu i ne garantujemo pozicije.',
    includes: [
      'Measured Google profile snapshot each month: rating, review count, hours, phone, website link and photos',
      'Google Maps positions for up to 3 local search phrases in your city',
      'Website local-signal check: local business markup, phone and address, map and review links',
      '4 ready-to-publish Google Business Profile posts each month',
      'Reply drafts for your newest Google reviews',
      'Month one: profile optimization sheet (description, categories, services) and review request kit with your review link',
      'Month-over-month comparison from the second paid month',
      'Kickoff ticket, 48-hour response target and SLA pack',
    ],
    excludes: [
      'Logging into or editing your Google Business Profile for you',
      'Sending review requests to your customers',
      'Guaranteed rankings or review counts',
      'Google Ads or paid campaigns',
      'Removing or disputing existing reviews',
      'Automatic monthly renewal — each month is paid as a separate order',
    ],
    anchorByPhase: { M6: 149 },
    minCheckoutPhase: 'M6',
    leanCheckout: true,
    fullCheckout: true,
  },
  {
    deliverableId: 'local-growth-plus',
    description:
      'Monthly local visibility plan for competitive markets — everything in Local Growth plus Google Maps positions for up to 5 local search phrases, 8 Google Business Profile posts a month, a benchmark against the top 3 competing places for your main phrase and 2 local service page drafts for your website each month, with a 24-hour response target. You publish posts and pages yourself — we do not log into your Google profile and do not guarantee rankings.',
    descriptionSr:
      'Mesečni plan lokalne vidljivosti za konkurentna tržišta — sve iz Local Growth plus pozicije na Google mapama za do 5 lokalnih fraza, 8 objava za Google Business Profile mesečno, poređenje sa 3 vodeća konkurenta za glavnu frazu i 2 nacrta lokalnih stranica usluga za vaš sajt svakog meseca, uz cilj odgovora od 24 sata. Objave i stranice objavljujete vi; ne pristupamo vašem Google profilu i ne garantujemo pozicije.',
    includes: [
      'Everything in Local Growth',
      'Google Maps positions for up to 5 local search phrases in your city',
      '8 ready-to-publish Google Business Profile posts each month',
      'Benchmark against the top 3 competing places for your main phrase: rating, review count, website',
      '2 local service page drafts for your website each month',
      'Kickoff ticket, 24-hour response target and SLA pack',
    ],
    excludes: [
      'Logging into or editing your Google Business Profile for you',
      'Publishing pages on your website for you',
      'Sending review requests to your customers',
      'Guaranteed rankings or review counts',
      'Google Ads or paid campaigns',
      'Automatic monthly renewal — each month is paid as a separate order',
    ],
    anchorByPhase: { M6: 299 },
    minCheckoutPhase: 'M6',
    leanCheckout: true,
    fullCheckout: true,
  },
];

const BY_ID = new Map(PACKAGE_DELIVERY_SPECS.map((s) => [s.deliverableId, s]));

/** Industry SKUs (`base__industry`) resolve to the base capability delivery contract. */
export function resolveDeliverySpecId(deliverableId: string): string {
  const key = deliverableId.trim();
  return parseIndustryPackageId(key)?.baseId ?? key;
}

export function getPackageDeliverySpec(deliverableId: string): PackageDeliverySpec | null {
  return BY_ID.get(resolveDeliverySpecId(deliverableId)) ?? null;
}

/** Effective EUR price for current (or given) factory phase. Industry SKUs match the catalog page. */
export function getPackageAnchorEur(deliverableId: string, phase: FactoryPhase = getFactoryPhase()): number {
  const spec = getPackageDeliverySpec(deliverableId);
  if (!spec?.anchorByPhase) return 0;
  const anchor = isGlobalPricePackage(deliverableId) ? (v: number) => v : applyAnchorDiscount;
  const idx = FACTORY_PHASE_ORDER.indexOf(phase);
  let base = 0;
  for (let i = idx; i >= 0; i--) {
    const key = FACTORY_PHASE_ORDER[i];
    const v = spec.anchorByPhase[key];
    if (v != null) {
      base = anchor(v);
      break;
    }
  }
  if (base <= 0) {
    for (const key of FACTORY_PHASE_ORDER) {
      const v = spec.anchorByPhase[key];
      if (v != null) {
        base = anchor(v);
        break;
      }
    }
  }
  if (base <= 0) return 0;
  const parsed = parseIndustryPackageId(deliverableId);
  if (!parsed) return applyPackagePriceFloor(deliverableId, base);
  return applyPackagePriceFloor(
    deliverableId,
    roundCategoryPrice(base * getPackageIndustryMultiplier(parsed.baseId, parsed.industrySlug)),
  );
}

export type ResolvedPackageOffer = {
  includes: string[];
  includesSr: string[];
  /** Unlocks not yet active at current phase — shown as "coming with factory growth". */
  upcomingUnlocks: PhaseUnlock[];
};

export function resolvePackageOffer(
  deliverableId: string,
  phase: FactoryPhase = getFactoryPhase(),
): ResolvedPackageOffer {
  const spec = getPackageDeliverySpec(deliverableId);
  if (!spec) {
    return { includes: [], includesSr: [], upcomingUnlocks: [] };
  }
  const includes = [...spec.includes];
  const includesSr = [...spec.includes];
  const upcomingUnlocks: PhaseUnlock[] = [];

  for (const unlock of spec.phaseUnlocks ?? []) {
    if (phaseGte(phase, unlock.fromPhase)) {
      includes.push(...unlock.includes);
      includesSr.push(...unlock.includesSr);
    } else {
      upcomingUnlocks.push(unlock);
    }
  }

  return { includes, includesSr, upcomingUnlocks };
}

export function canCheckoutPackage(deliverableId: string, mode?: ProdMode): boolean {
  const spec = getPackageDeliverySpec(deliverableId);
  if (!spec) return true;
  if (spec.quoteOnly) return false;
  const m = mode ?? getProdMode();
  return m === 'full' ? spec.fullCheckout : spec.leanCheckout;
}

export type PackageAvailabilityTone = 'available' | 'upcoming' | 'contact';

export type PackageAvailability = {
  checkoutAllowed: boolean;
  saleStatus: OfferSaleStatus;
  badge: string;
  badgeTone: PackageAvailabilityTone;
  statusLabel: string;
};

/** UI label for pricing / products — matches factory phase and lean checkout gates. */
export function getPackageAvailability(deliverableId: string, mode?: ProdMode): PackageAvailability {
  const spec = getPackageDeliverySpec(deliverableId);
  const checkoutAllowed = canCheckoutPackage(deliverableId, mode) && !spec?.quoteOnly;
  const saleStatus = saleStatusFromFlags({
    checkoutAllowed,
    quoteOnly: spec?.quoteOnly,
  });

  if (saleStatus === 'READY_TO_BUY') {
    return {
      checkoutAllowed: true,
      saleStatus,
      badge: 'Ready to buy',
      badgeTone: 'available',
      statusLabel: 'Self-serve checkout is open for this package.',
    };
  }

  if (saleStatus === 'REQUEST_QUOTE') {
    return {
      checkoutAllowed: false,
      saleStatus,
      badge: 'Request a quote',
      badgeTone: 'contact',
      statusLabel: 'This package is sold via quote — contact us for a written proposal.',
    };
  }

  const phase = getFactoryPhase();
  const min = spec?.minCheckoutPhase;
  const opensAt = min && !phaseGte(phase, min) ? min : null;

  return {
    checkoutAllowed: false,
    saleStatus,
    badge: 'Currently under construction',
    badgeTone: 'upcoming',
    statusLabel: opensAt
      ? 'Currently under construction. Contact us for early access — checkout opens when this package is ready.'
      : 'Currently under construction. Contact us if you want to be notified when checkout opens.',
  };
}

export function listCheckoutPackages(mode?: ProdMode): string[] {
  const m = mode ?? getProdMode();
  return PACKAGE_DELIVERY_SPECS.filter((s) => {
    if (s.quoteOnly) return false;
    return m === 'full' ? s.fullCheckout : s.leanCheckout;
  }).map((s) => s.deliverableId);
}

export function applyHonestCatalogDescription<T extends { id: string; description: string }>(item: T): T {
  const spec = getPackageDeliverySpec(item.id);
  if (!spec) return item;
  return { ...item, description: spec.description };
}
