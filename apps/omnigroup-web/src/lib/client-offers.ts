/**
 * Client-facing offer copy — plain language, ready to buy.
 * Prices/availability still come from package-delivery-spec + factory gates.
 */
import {
  canCheckoutPackage,
  getPackageAnchorEur,
  getPackageAvailability,
  getPackageDeliverySpec,
  listCheckoutPackages,
  resolvePackageOffer,
  type OfferSaleStatus,
  type PackageAvailability,
} from './package-delivery-spec';
import { getFactoryPhase } from './factory-phase';
import {
  BASE_DELIVERABLE_CATALOG,
  DELIVERABLE_CATEGORY_LABELS,
  FULL_PACKAGE_CATALOG,
  getDeliverable,
  type DeliverableDefinition,
} from './deliverable-catalog';
import { applyPackagePriceFloor, formatEur, INDUSTRY_CATEGORIES, isGlobalPricePackage } from './category-pricing';
import { formatBillingLabel } from './dynamic-pricing';
import { buildLoginNextForQuote, buildPricingHref } from './checkout-navigation';
import { getIndustryCompetitiveBonusIncludes } from './industry-competitive-includes';
import type { PackageIndustryMatrixRow } from './package-industry-matrix';
import {
  deliveryLevelShort,
  getDeliveryHonesty,
  type AutomationLevel,
} from './delivery-honesty';
import { isCatalogBundle } from './catalog-bundle-ids';
import { getOfferProblems } from './package-problem-specs';
import { parseIndustryPackageId } from './thousand-package-catalog';
import { applyCountryPriceIndex } from './country-pricing';

export { isCatalogBundle } from './catalog-bundle-ids';

export type ClientOfferCopy = {
  /** One clear outcome line under the title */
  promise: string;
  /** Short paragraph — always visible */
  summary: string;
  /** Longer detail — behind “Read more” */
  readMore: string;
  /** Human delivery promise */
  when: string;
  /** Max 4 plain “you get” bullets (overrides technical includes when set) */
  youGet: string[];
  /** Max 3 plain “not included” */
  notIncluded: string[];
};

/** Plain-language copy keyed by deliverable id. Keep in sync with what factory can deliver. */
export const CLIENT_OFFER_COPY: Record<string, ClientOfferCopy> = {
  'setup-quick': {
    promise: 'Your client portal, ready to use.',
    summary:
      'PRODUCT/OPS: real portal entitlements (billing, notifications, CRM view, tasks), actionable welcome onboarding tasks, and a setup PDF. Automations stay NOT CONNECTED.',
    readMore:
      'After payment confirmation you get a workspace project, downloadable setup PDF, user_modules for notifications + billing + CRM view + tasks, org billing access, a welcome inbox notice, and actionable onboarding tasks in Tasks. External automations are NOT CONNECTED. CRM DEMO pipeline seed is Full onboarding. Custom domain DNS and a dedicated VPS are not included.',
    when: 'Usually 1–2 days after payment',
    youGet: [
      'Client portal access (login)',
      'Billing, notifications, CRM view & tasks',
      'Welcome onboarding tasks + setup PDF',
    ],
    notIncluded: ['Your own custom domain', 'Dedicated VPS', 'Automations CONNECTED', 'CRM DEMO seed'],
  },
  audit: {
    promise: 'Audit engagement — docs accompany the service.',
    summary:
      'SERVICE + DOCS: workspace project, kickoff ticket, Billing invoice, commercial pack, plus the PDF audit (risks, 90-day plan, ROI). Not PDF-only.',
    readMore:
      'You get a client-visible kickoff ticket, workspace project, portal Billing access with your paid invoice/receipt, commercial delivery pack, and the full PDF/MD audit. Not on-site work or legal certification.',
    when: 'Usually within 48 hours',
    youGet: [
      'Kickoff ticket + workspace project',
      'Invoice in Billing + commercial pack',
      'Full PDF audit + 90-day roadmap',
    ],
    notIncluded: ['On-site visit', 'Penetration test', 'Live product hosting'],
  },
  'workflow-design': {
    promise: 'Your processes mapped into a ready plan.',
    summary:
      'SERVICE + DOCS: workspace project, kickoff ticket, Billing invoice, commercial pack + workflow/SOP PDF — not PDF-only.',
    readMore:
      'Includes kickoff ticket, workspace, invoice, commercial pack, process map, automation steps, roles, KPIs, and a rollout plan. Building live automations inside your tools is a separate package (Setup or Integration).',
    when: 'Usually within 2–3 days',
    youGet: ['Kickoff + workspace + invoice', 'Workflow & SOP PDF', 'Automation step map + roles/KPIs'],
    notIncluded: ['Building automations in your tools', 'Live connected product'],
  },
  'support-priority': {
    promise: 'Care plan: upkeep, changes and support every month, one price in every country and industry.',
    summary:
      'Care Plus — €450/month: up to 5 hours of changes a month, uptime monitoring, daily backups, security updates, support with a 24h response target, a quarterly SEO + AI visibility check and a monthly health-check.',
    readMore:
      'Includes welcome PDF, support queue with a 24h response target, up to 5 hours of changes a month (unused hours do not carry over), uptime monitoring of the delivered site or portal, daily backups kept 14 days, security and platform updates, bug fixes in what we delivered, a quarterly SEO + AI visibility check with a list of fixes, a monthly health-check PDF and a quarterly 30-minute review call. Care Basic (€250/month: 2 hours of changes, 48h target) and Care Pro (€750/month: 10 hours of changes, 8-business-hour target, monthly SEO + AI visibility and integration checks, monthly review call) can be added at checkout to any one-time package. The price is the same in every country. Weekend emergency coverage and citations in AI assistants are not included. The target is not an automated SLA clock. Cancel any month.',
    when: 'Starts after first payment · renews monthly',
    youGet: ['Up to 5 hours of changes a month', '24h response-target queue', 'Uptime monitoring + daily backups', 'Quarterly SEO + AI visibility check', 'Health-check PDF every month'],
    notIncluded: ['Unlimited build hours', 'Weekend emergency coverage', 'Automated SLA clock'],
  },
  landing: {
    promise: 'A live landing page for your niche.',
    summary:
      'We publish a professional one-page site with sales copy and a contact section — hosted and live under omnigrouptech.com.',
    readMore:
      'You get a published URL on omnigrouptech.com, AI-written copy for your niche, and a contact section. Custom domain DNS, stock photo licenses, and unlimited revision rounds are not included.',
    when: 'Usually 2–4 days after payment',
    youGet: ['Live public URL', 'Niche sales copy', 'Contact section'],
    notIncluded: ['Custom domain DNS', 'Unlimited revisions'],
  },
  'website-business': {
    promise: 'A multi-page business website, live.',
    summary:
      'Services, pricing, and contact pages — published and ready to share. Hosted live under omnigrouptech.com.',
    readMore:
      'Five or more pages (services, pricing, contact, and more), linked to your project in the portal. Custom domain, CMS training, and heavy human copywriting beyond the first AI draft are not included.',
    when: 'Usually 5–7 days after payment',
    youGet: ['Live multi-page site', 'Services, pricing, contact', 'Linked in your portal'],
    notIncluded: ['Custom domain', 'CMS training'],
  },
  'setup-full': {
    promise: 'Full portal onboarding with CRM and training pack.',
    summary:
      'Labeled DEMO/industry CRM samples, automation module enabled (not live connectors), substantial migration CSV, training outline, 30-day support window.',
    readMore:
      'Includes clearly labeled DEMO CRM samples or industry templates, portal entitlements (CRM/automation/notifications/billing), a substantial CSV migration template, training outline that states external automations are NOT CONNECTED, and a registered 30-day support window. Hands-on legacy migration and live training calls need a support retainer.',
    when: 'Usually 5–7 days after payment',
    youGet: ['Labeled CRM demo samples', 'Migration CSV + training outline', 'Automation module (not live connectors)'],
    notIncluded: ['Hands-on data migration', 'Live training calls', 'Fake automations-connected claims'],
  },
  'setup-custom': {
    promise: 'Production checklist pack for teams with their own ops.',
    summary:
      'Client-executable deploy runbook (DNS/SSL/backup PENDING), CRM seed, and admin handoff PDF — your team runs go-live.',
    readMore:
      'This is a documented production-readiness pack, not a remote deploy onto your VPS. You receive an actionable deploy runbook with PENDING statuses for DNS/SSL/backup/monitoring (never claimed done unless executed), CRM demo seed, entitlements, and the custom-tier setup PDF. We do not SSH into your servers or run a 24/7 SLA clock. Success: the honest runbook and CRM seed are in your portal.',
    when: 'Usually 3–5 days after payment',
    youGet: ['Executable deploy runbook', 'CRM demo seed + entitlements', 'Enterprise setup PDF'],
    notIncluded: ['Deploy on your servers', 'SSL/domain auto-completed', '24/7 SLA ops'],
  },
  integration: {
    promise: 'Integration guide your developer can follow.',
    summary:
      'SERVICE + DOCS + config: kickoff ticket, workspace, invoice, commercial pack, PDF + integration-config JSON — tools NOT pre-connected.',
    readMore:
      'We do not live-connect your Stripe/ERP/CRM or register OAuth apps on third-party tools in this package. Tools stay DOCUMENTED_NOT_LIVE until your developer wires credentials.',
    when: 'Usually 2–4 days after payment',
    youGet: ['Kickoff + workspace + invoice', 'Integration guide PDF', 'Config JSON + webhook map'],
    notIncluded: ['Live third-party wiring', 'Live connected product'],
  },
  'support-dedicated': {
    promise: 'Dedicated monthly support with a faster response target.',
    summary: '8h response target, video meetings module, and monthly health-check.',
    readMore:
      'A person replies against an 8-hour target. There is no automated SLA clock, business-hours calendar, or breach dashboard yet. Slack on your workspace is notify-via-webhook, not a private channel we create for you.',
    when: 'Starts after first payment · renews monthly',
    youGet: ['8h response-target queue', 'Kickoff ticket in portal', 'Monthly health-check PDF', 'Video meetings module'],
    notIncluded: ['Private Slack on your workspace'],
  },
  'website-ecommerce': {
    promise: 'Live storefront with catalog, cart, inventory, and working orders.',
    summary:
      'Complete client-branded shop at /sites/{slug}: industry products, cart, per-SKU stock, tax/shipping settings, and bank-transfer orders (Stripe TEST when platform keys are configured). Stripe LIVE / Connect: EXTERNAL CONFIGURATION REQUIRED.',
    readMore:
      'You get a hosted storefront URL, industry catalog (4+ products), shop page, inventory decrement, configurable tax/shipping, and a working cart/order path. Orders show up as CRM contacts and in-app notifications. Client Stripe LIVE / Connect merchant wiring is EXTERNAL CONFIGURATION REQUIRED. Success: buyers can browse and place orders; handoff PDF is in your portal.',
    when: 'Usually 5–8 days after payment',
    youGet: [
      'Live storefront URL',
      'Industry catalog (4+) with stock',
      'Tax/shipping settings on orders',
      'Working cart + order path',
      'Owner order notifications',
    ],
    notIncluded: ['Stripe LIVE / Connect merchant wiring (EXTERNAL CONFIGURATION REQUIRED)'],
  },
  'white-label-setup': {
    promise: 'Partner packaging + live landing for resale.',
    summary: 'Substantial brand PDF and a live partner landing — custom domain DNS is not automated.',
    readMore:
      'Legal partner agreements and custom domain DNS stay with the partner. Delivered public URL is the hosted /sites landing under your brand.',
    when: 'Usually 4–6 days after payment',
    youGet: ['Brand packaging PDF', 'Live partner landing'],
    notIncluded: ['Legal agreements', 'Custom domain DNS (not automated)'],
  },
  'sales-enablement': {
    promise: 'Sales scripts and FAQ your team can use.',
    summary:
      'SERVICE + DOCS: kickoff ticket, workspace, Billing invoice, commercial pack + sales scripts/FAQ/closing checklist PDF.',
    readMore:
      'Does not include live sales calls or CRM setup for your sales team. Docs accompany the engagement — not PDF-only theater.',
    when: 'Usually 2–3 days after payment',
    youGet: ['Kickoff + workspace + invoice', 'Sales enablement PDF', 'Industry hooks + FAQ checklist'],
    notIncluded: ['Live sales calls', 'Live connected product'],
  },
  'vertical-package': {
    promise: 'Monthly industry pack: CRM + automations.',
    summary: 'Vertical brief, CRM pipeline, and core modules for your niche — billed monthly.',
    readMore: 'Video avatar and outbound campaigns are available on higher-tier retainers — ask us which package fits.',
    when: 'Starts after first payment · renews monthly',
    youGet: ['Vertical brief PDF', 'CRM pipeline', 'CRM + automation + billing'],
    notIncluded: ['Outbound hunting in lean mode'],
  },
  'lead-gen-retainer': {
    promise: 'Outbound setup kit in your CRM — one payment, no monthly fee.',
    summary:
      'One-time setup: kickoff report, CRM pipeline, email sequences, weekly plan and a channel status board. LinkedIn, Google Ads and Apollo stay not connected until you connect your own accounts.',
    readMore:
      'Everything in the kit is delivered after one payment. Until you connect your own LinkedIn, Google Ads or Apollo accounts, those channels stay not connected and the report shows zero leads — we never fill it with invented contacts. Monthly managed outbound is offered only once sending channels are connected. No guaranteed meetings.',
    when: 'Usually within 2–3 days after payment',
    youGet: ['Setup kit + channel status board', 'CRM + outreach modules', 'Sequence templates + weekly plan'],
    notIncluded: [
      'Guaranteed meetings',
      'LinkedIn, Google Ads or Apollo prospecting before you connect your accounts',
      'Monthly managed outbound',
    ],
  },
  'ai-support-retainer': {
    promise: 'Monthly AI support ops pack for your clients.',
    summary: 'AI support pack: support inbox, knowledge base from your FAQ, ticket queue with AI first replies. Video avatar needs your own HeyGen or D-ID account.',
    readMore:
      'You get the full support pack at the same price whether or not you use a video avatar. The avatar stays off until you connect your own HeyGen or D-ID account.',
    when: 'Starts after first payment · renews monthly',
    youGet: ['AI support PDF', 'Knowledge base from your FAQ', 'Ticket queue + FAQ'],
    notIncluded: ['Video avatar without your own HeyGen or D-ID account'],
  },
  'bundle-portal-presence': {
    promise: 'Portal and landing live — one purchase.',
    summary:
      'PRODUCT/OPS: client portal (billing, notifications, CRM view, welcome tasks) plus a live niche landing — one checkout.',
    readMore:
      'Includes everything in Quick setup (CRM view + onboarding tasks) and Landing + copy, one timeline in the portal, and industry-tailored copy. Custom domain, Full CRM DEMO seed, and automations CONNECTED are separate.',
    when: 'Usually 3–5 days after payment',
    youGet: ['Client portal + CRM view', 'Live landing URL', 'Welcome tasks + setup PDF', 'Industry landing copy'],
    notIncluded: ['Custom domain DNS', 'Full CRM DEMO seed', 'Automations CONNECTED'],
  },
  'bundle-sales-launch': {
    promise: 'Page live + sales kit for your niche.',
    summary:
      'Live landing plus sales enablement PDF (scripts, FAQ, hooks) so marketing and sales start aligned.',
    readMore:
      'Combines public landing URL with sales enablement deliverables. Does not include CRM setup or live sales coaching.',
    when: 'Usually 4–6 days after payment',
    youGet: ['Live landing URL', 'Sales enablement PDF', 'Niche outreach hooks', 'Contact on page'],
    notIncluded: ['Custom domain', 'CRM pipeline setup'],
  },
  'bundle-ops-clarity': {
    promise: 'Audit + workflow plan in one delivery.',
    summary:
      'SERVICE + DOCS: kickoff/service companion + invoice + technical audit and workflow/SOP PDFs — not PDF theater.',
    readMore:
      'Dual consulting pack with commercial companion. We do not build automations inside your tools in this bundle; docs accompany the engagement.',
    when: 'Usually within 4–5 days',
    youGet: ['Kickoff + commercial companion', 'Audit PDF', 'Workflow/SOP PDF', '90-day priorities'],
    notIncluded: ['On-site visit', 'Automation build in your stack', 'Live connected product'],
  },
  'seo-audit': {
    promise: 'Measured SEO + AI visibility audit of your site, benchmarked against your competitors, with a 90-day roadmap.',
    summary:
      'SERVICE + DOCS: real crawl of your site, Core Web Vitals measured on mobile, AI search readiness (can ChatGPT, Perplexity, Claude and Gemini crawlers read your site, llms.txt, structured data), keyword/content gaps and speed vs up to 3 competitors, prioritized fixes, 90-day roadmap.',
    readMore:
      'You enter your website (and up to 3 competitors) at checkout. The PDF shows the measured numbers with the date measured; anything we could not measure is marked "not measured". The AI section checks whether AI crawlers are allowed to read your site — it does not measure how often AI assistants mention or cite you. On-page changes need CMS access — CONFIGURATION REQUIRED.',
    when: 'Usually within 3–4 days',
    youGet: ['Site crawl report (status codes, titles/meta, headings, canonicals, sitemap/robots, broken links)', 'Core Web Vitals measured on mobile', 'AI search readiness: AI crawler access in robots.txt, llms.txt, structured data', 'Keyword/content gap vs competitors', 'Competitor benchmark (up to 3 you name)', 'Prioritized fix list + 90-day roadmap', 'Pages CSV + measurements JSON'],
    notIncluded: ['CMS access / content changes', 'AI assistant mention/citation tracking', 'Ranking, search-volume and backlink data', 'Backlink building'],
  },
  'email-marketing': {
    promise: 'Email & SMS flows set up once — strategy, sequences and compliance checklist.',
    summary:
      'One-time SERVICE + DOCS: 4 email sequences + 2 SMS blueprints + segmentation + compliance. No monthly fee. Sending CONFIGURATION REQUIRED.',
    readMore:
      'Strategy and templates delivered automatically and billed once. Email/SMS sending requires Resend or Twilio API keys — CONFIGURATION REQUIRED. We do not charge monthly for templates.',
    when: 'Usually within 3–4 days',
    youGet: ['Campaign strategy PDF', '4 email sequences', '2 SMS blueprints', 'Segmentation framework', 'Compliance checklist', 'KPI dashboard template'],
    notIncluded: ['Sending infrastructure setup', 'List building', 'Ongoing campaign management'],
  },
  'reputation-management': {
    promise: 'Reviews & reputation set up once — funnel, response templates and monitoring plan.',
    summary:
      'One-time SERVICE + DOCS: review funnel + 15 response templates + GBP audit + monitoring plan. No monthly fee. Automated requests CONFIGURATION REQUIRED.',
    readMore:
      'Templates and monitoring plan delivered automatically and billed once. Automated review requests require Google Business / Yelp API keys — CONFIGURATION REQUIRED.',
    when: 'Usually within 3–4 days',
    youGet: ['GBP audit report', 'Review funnel design', '15 response templates', 'Monitoring plan', 'Competitor benchmark', 'Growth targets'],
    notIncluded: ['Google/Yelp API configuration', 'Ongoing monthly review management', 'Social media management'],
  },
  'website-subscription': {
    promise: 'Your business website on your own domain, for one monthly price.',
    summary:
      'No setup fee: a 5+ page site under your brand, hosting with HTTPS, your own domain connected, and small edits up to 1 hour per month. Cancel any month.',
    readMore:
      'The site goes live right after payment; you add your domain in the portal and we check the DNS records and issue the HTTPS certificate automatically. No domain yet? We register a standard .com, .net, .eu or country domain in your company name, yearly fee included while the plan is active. Edit requests go through your support ticket with a 24h response target. When the plan ends the site goes offline at the end of the paid month; a domain you registered yourself stays yours. Email mailboxes and premium domain names are not included.',
    when: 'Site live after first payment · domain live after the DNS check · renews monthly',
    youGet: ['Live 5+ page business site', 'Your own domain with HTTPS', 'Hosting and updates', 'Edits up to 1 hour/month', 'DNS setup guide in your delivery pack'],
    notIncluded: ['Email mailboxes', 'Premium domain names', 'Unlimited edits', 'Custom photography'],
  },
  'accessibility-audit': {
    promise: 'Measured accessibility audit of your site against WCAG 2.2 AA, with a prioritized fix list and an accessibility statement draft.',
    summary:
      'SERVICE + DOCS: automated WCAG 2.2 AA checks on up to 20 pages, a Lighthouse/axe browser test on key pages (incl. colour contrast), prioritized fixes, a manual test checklist and an accessibility statement draft for the European Accessibility Act.',
    readMore:
      'You enter your website at checkout. The PDF shows every finding with the page, the WCAG criterion and the date measured; anything we could not measure is marked "not measured". Automated tests find only part of WCAG barriers, so a manual checklist is included. This is not a manual expert audit, legal opinion or certificate, and we do not edit your site.',
    when: 'Usually within 2–3 days',
    youGet: ['WCAG 2.2 AA checks on up to 20 pages', 'Browser test with colour contrast on up to 3 key pages', 'Prioritized fix list with WCAG criteria', 'Manual test checklist', 'Accessibility statement draft', 'Issues CSV + measurements JSON'],
    notIncluded: ['Manual expert or screen reader testing', 'Fixing the site or CMS', 'Legal advice or certificate', 'Ongoing monitoring'],
  },
  'local-growth': {
    promise: 'More calls and visits from Google Search and Maps — a measured local pack every month.',
    summary:
      'Monthly SERVICE + DOCS: Google profile snapshot, Google Maps positions for 3 local phrases, website local check, 4 ready-to-publish profile posts and review reply drafts. Month one adds a profile optimization sheet and review request kit.',
    readMore:
      'Each paid month is measured from Google’s public listing data and delivered as its own pack, compared with the month before. You publish the posts and ask for reviews; we do not log into your Google profile and nobody can guarantee rankings. The next pack is prepared when the next month is paid.',
    when: 'Usually within 1–2 days of each monthly payment',
    youGet: [
      'Google profile snapshot',
      'Google Maps positions for 3 phrases',
      'Website local-signal check',
      '4 profile posts a month',
      'Review reply drafts',
      'Profile optimization sheet + review request kit (month one)',
    ],
    notIncluded: ['Posting to your Google profile for you', 'Sending review requests', 'Guaranteed rankings', 'Paid ads'],
  },
  'local-growth-plus': {
    promise: 'Local Growth for crowded markets — competitor benchmark, 8 posts and 2 service pages every month.',
    summary:
      'Monthly SERVICE + DOCS: everything in Local Growth, plus Google Maps positions for 5 phrases, 8 profile posts, a top-3 competitor benchmark and 2 local service page drafts per month. 24-hour response target.',
    readMore:
      'Built for local businesses competing with several nearby rivals. Each paid month is measured from Google’s public listing data and compared with the month before. You publish the posts and pages; we do not log into your Google profile and nobody can guarantee rankings.',
    when: 'Usually within 1–2 days of each monthly payment',
    youGet: [
      'Everything in Local Growth',
      'Google Maps positions for 5 phrases',
      '8 profile posts a month',
      'Top-3 competitor benchmark',
      '2 local service page drafts a month',
    ],
    notIncluded: ['Posting to your Google profile for you', 'Publishing pages on your website', 'Guaranteed rankings', 'Paid ads'],
  },
  'custom-software': {
    promise: 'Software starter kit — scaffold + tests, not a finished custom product.',
    summary: 'Isolated Node API + SPA starter with test gate and handoff PDF.',
    readMore:
      'Priced as a starter codebase. Not unlimited feature development, production launch on your infra, or app-store deployment.',
    when: 'Usually 7–10 days after payment',
    youGet: ['Isolated starter project', 'Test gate metadata', 'Handoff PDF'],
    notIncluded: ['Unlimited features', 'Full product build', 'App store deploy'],
  },
  'content-pack': {
    promise: 'A month of blog, social and Google posts written for your industry — you review and publish.',
    summary:
      'Each paid month: 4 blog articles (500+ words), 8 social posts, 4 Google Business Profile posts and a 4-week posting calendar. Cancel any month.',
    readMore:
      'English drafts written with AI assistance and tailored to your industry and customers; topics are not repeated from earlier months. You get a PDF, a Markdown file per article and a CSV of every post with suggested dates. We do not post for you, and each month is paid separately (PayPal order or bank transfer) — no automatic card charges.',
    when: 'Usually within 2 business days of each monthly payment',
    youGet: ['4 blog articles with title, meta description and URL slug', '8 social media posts', '4 Google Business Profile posts', '4-week posting calendar', 'PDF + Markdown files + posts CSV'],
    notIncluded: ['Publishing to your website or accounts', 'Images or video', 'Languages other than English', 'Guaranteed rankings or traffic'],
  },
};

export type { OfferSaleStatus };

export type ClientOffer = {
  id: string;
  slug: string;
  name: string;
  category: DeliverableDefinition['category'];
  categoryLabel: string;
  billing: DeliverableDefinition['billing'];
  billingPeriod: DeliverableDefinition['billing'];
  currency: 'EUR';
  priceEur: number;
  checkoutEnabled: boolean;
  priceLabel: string;
  promise: string;
  summary: string;
  readMore: string;
  when: string;
  youGet: string[];
  notIncluded: string[];
  /** From deliverable catalog — shown when package naming is abstract. */
  bestFor?: string;
  availability: PackageAvailability;
  saleStatus: OfferSaleStatus;
  buyHref: string;
  detailsHref: string;
  contactHref: string;
  /** Set when an industry is selected and matrix row exists */
  industryPrimaryProblem?: string;
  industryRecommended?: boolean;
  industryPitch?: string;
  /** 5–7 client problems this package attacks (OmniTrix) */
  solvesProblems: string[];
  automationLevel: AutomationLevel;
  deliveryLabel: string;
  humanIntervention: string;
  prePurchaseWarning?: string;
  isBundle: boolean;
};

/**
 * Canonical public list price (EUR).
 * This is the only number Pricing / Products / Services / detail / checkout / Stripe may show or charge.
 * Do not substitute calculateDeliverableQuote — that M6 market engine is analytics-only
 * (e.g. setup-quick list 549 vs quote@intensity55 = 1074).
 */
export function getPublicListPriceEur(deliverableId: string): number {
  return getPackageAnchorEur(deliverableId);
}

export function saleStatusFromAvailability(availability: PackageAvailability): OfferSaleStatus {
  return availability.saleStatus;
}

const OPENS_LATER_COPY = /when (this )?package opens|when package is open|opens? for checkout|factory grows/i;

export function publicOfferWhen(
  copyWhen: string,
  saleStatus: OfferSaleStatus,
  billing: DeliverableDefinition['billing'],
): string {
  if (saleStatus === 'REQUEST_QUOTE') return 'We reply with a scoped quote.';
  if (saleStatus === 'COMING_SOON') {
    return 'Not for sale yet — ask us for early access.';
  }
  if (OPENS_LATER_COPY.test(copyWhen)) {
    return billing === 'monthly'
      ? 'Starts after first payment · renews monthly'
      : 'After payment confirmation';
  }
  return copyWhen;
}

export function getPublicCatalogStats() {
  /**
   * Marketing math (canonical — use everywhere):
   * - basePackages = 23 capability templates = expertServiceCount (20) + bundleCount (3)
   * - sellablePackages = 23 × 50 industries ≈ 1,150 industry SKUs (not 1,150 unique base products)
   * Never count industry-expanded rows as "expert services" (that produced 850/150 lies).
   * Never show stale 17+3 (=20) — that was pre seo/email/reputation.
   */
  const base = BASE_DELIVERABLE_CATALOG;
  const all = FULL_PACKAGE_CATALOG;
  let bundleCount = 0;
  let readyBaseCount = 0;
  for (const d of base) {
    if (isCatalogBundle(d.id)) bundleCount += 1;
    if (canCheckoutPackage(d.id)) readyBaseCount += 1;
  }
  let readyToBuyCount = 0;
  let comingSoonCount = 0;
  for (const d of all) {
    if (canCheckoutPackage(d.id)) readyToBuyCount += 1;
    else comingSoonCount += 1;
  }
  const expertServiceCount = base.length - bundleCount;
  return {
    catalogSkuCount: all.length,
    expertServiceCount,
    bundleCount,
    readyToBuyCount,
    readyBaseCount,
    comingSoonCount,
    industryGroups: INDUSTRY_CATEGORIES.length,
    basePackages: base.length,
    sellablePackages: all.length,
  };
}

function fallbackCopy(d: DeliverableDefinition): ClientOfferCopy {
  const spec = getPackageDeliverySpec(d.id);
  const offer = resolvePackageOffer(d.id);
  return {
    promise: d.description,
    summary: spec?.description ?? d.description,
    readMore: [
      ...(offer.includes.length ? [`Includes: ${offer.includes.join('; ')}.`] : []),
      ...(spec?.excludes?.length ? [`Not included: ${spec.excludes.join('; ')}.`] : []),
    ].join(' ') || d.description,
    when: d.billing === 'monthly' ? 'Monthly after payment' : 'After payment confirmation',
    youGet: offer.includes.slice(0, 4),
    notIncluded: (spec?.excludes ?? []).slice(0, 3),
  };
}

export function getClientOffer(
  id: string,
  opts?: {
    category?: string;
    vertical?: string;
    industryRow?: PackageIndustryMatrixRow | null;
    /** Buyer company country (ISO2) — same country index checkout applies. */
    country?: string | null;
  },
): ClientOffer | null {
  const d = getDeliverable(id);
  if (!d) return null;
  const baseId = d.baseDeliverableId ?? parseIndustryPackageId(d.id)?.baseId ?? d.id;
  const copy = CLIENT_OFFER_COPY[baseId] ?? fallbackCopy({ ...d, id: baseId });
  const resolved = resolvePackageOffer(baseId, getFactoryPhase());
  const row = opts?.industryRow;
  const bonusIncludes =
    row?.competitiveBonusIncludes ??
    (opts?.category
      ? getIndustryCompetitiveBonusIncludes(opts.category, baseId, row?.recommendedForIndustry)
      : []);
  const baseYouGet =
    resolved.includes.length > 0 ? resolved.includes.slice(0, 6) : copy.youGet;
  const mergedYouGet = Array.from(new Set([...bonusIncludes, ...baseYouGet])).slice(0, 7);
  const catalogPrimary = d.problemsSolved?.[0]?.trim();
  const summary =
    catalogPrimary ||
    (row?.primaryProblem?.trim() ? row.primaryProblem : copy.summary);
  const promise =
    row?.recommendedForIndustry && row.businessOutcome
      ? row.businessOutcome.split('—')[0]?.trim() || copy.promise
      : copy.promise;
  const listEur = d.anchorEur > 0 ? d.anchorEur : getPublicListPriceEur(baseId);
  const priceEur = isGlobalPricePackage(d.id) ? listEur : applyPackagePriceFloor(d.id, applyCountryPriceIndex(listEur, opts?.country));
  const availability = getPackageAvailability(baseId);
  const saleStatus = saleStatusFromAvailability(availability);
  const category = opts?.category ?? d.industrySlug;
  const vertical = opts?.vertical;
  const contactHref = `/contact?service=${encodeURIComponent(d.id)}${
    category ? `&category=${encodeURIComponent(category)}` : ''
  }`;
  const buyHref =
    saleStatus === 'READY_TO_BUY'
      ? buildLoginNextForQuote({ service: d.id, category, vertical })
      : contactHref;
  return {
    id: d.id,
    slug: d.id,
    name: d.name,
    category: d.category,
    categoryLabel: DELIVERABLE_CATEGORY_LABELS[d.category],
    billing: d.billing,
    billingPeriod: d.billing,
    currency: 'EUR',
    priceEur,
    checkoutEnabled: saleStatus === 'READY_TO_BUY',
    priceLabel: `${formatEur(priceEur)} ${formatBillingLabel(d.billing)}`,
    promise,
    summary,
    readMore: row?.industrySolutionPitch
      ? `${copy.readMore} ${row.industrySolutionPitch}`.trim()
      : copy.readMore,
    when: publicOfferWhen(copy.when, saleStatus, d.billing),
    youGet: mergedYouGet,
    notIncluded: copy.notIncluded,
    bestFor: d.bestFor,
    availability,
    saleStatus,
    buyHref,
    detailsHref: buildPricingHref({ service: d.id, category, vertical }),
    contactHref,
    industryPrimaryProblem: catalogPrimary ?? row?.primaryProblem,
    industryRecommended: row?.recommendedForIndustry,
    industryPitch: row?.industrySolutionPitch,
    solvesProblems:
      d.problemsSolved?.length
        ? d.problemsSolved.slice(0, 7)
        : row?.secondaryProblems?.length
          ? [row.primaryProblem, ...row.secondaryProblems].filter(Boolean).slice(0, 7)
          : getOfferProblems(baseId),
    automationLevel: getDeliveryHonesty(baseId)?.automationLevel ?? 'SEMI_AUTOMATED',
    deliveryLabel: getDeliveryHonesty(baseId)?.label ?? deliveryLevelShort('SEMI_AUTOMATED'),
    humanIntervention:
      getDeliveryHonesty(baseId)?.humanIntervention ??
      'A person may still finish steps that are outside the listed artifacts.',
    prePurchaseWarning: getDeliveryHonesty(baseId)?.prePurchaseWarning,
    isBundle: isCatalogBundle(d.id),
  };
}

export function listClientOffers(opts?: {
  category?: string;
  vertical?: string;
  industryMatrix?: Map<string, PackageIndustryMatrixRow>;
  /** only packages open for self-serve checkout */
  availableOnly?: boolean;
  /** Hide bundle SKUs — they have their own Pricing panel. */
  excludeBundles?: boolean;
  country?: string | null;
  /**
   * When true, iterate FULL_PACKAGE_CATALOG (1150).
   * Default: industry filter → industry packages for that slug; no filter → base templates (20).
   */
  fullCatalog?: boolean;
}): { available: ClientOffer[]; later: ClientOffer[] } {
  const available: ClientOffer[] = [];
  const later: ClientOffer[] = [];
  const industrySlug = opts?.category?.trim().toLowerCase() || '';
  let source: DeliverableDefinition[];
  if (opts?.fullCatalog) {
    source = industrySlug
      ? FULL_PACKAGE_CATALOG.filter((d) => d.industrySlug === industrySlug)
      : FULL_PACKAGE_CATALOG;
  } else if (industrySlug) {
    source = FULL_PACKAGE_CATALOG.filter((d) => d.industrySlug === industrySlug);
  } else {
    source = BASE_DELIVERABLE_CATALOG;
  }
  for (const d of source) {
    const baseId = d.baseDeliverableId ?? parseIndustryPackageId(d.id)?.baseId ?? d.id;
    const offer = getClientOffer(d.id, {
      category: opts?.category || d.industrySlug,
      vertical: opts?.vertical,
      industryRow: opts?.industryMatrix?.get(baseId) ?? opts?.industryMatrix?.get(d.id) ?? null,
      country: opts?.country,
    });
    if (!offer) continue;
    if (opts?.excludeBundles && offer.isBundle) continue;
    if (canCheckoutPackage(d.id)) available.push(offer);
    else if (!opts?.availableOnly) later.push(offer);
  }
  // Stable: checkout list order first for available (base id order for industry SKUs)
  const order = listCheckoutPackages();
  available.sort((a, b) => {
    const baseA = parseIndustryPackageId(a.id)?.baseId ?? a.id;
    const baseB = parseIndustryPackageId(b.id)?.baseId ?? b.id;
    const ia = order.indexOf(baseA);
    const ib = order.indexOf(baseB);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
  return { available, later };
}

/** Flat public catalog — every marketing surface must iterate this, not a second list. */
export function listPublicProducts(opts?: Parameters<typeof listClientOffers>[0]): ClientOffer[] {
  const { available, later } = listClientOffers(opts);
  return [...available, ...later];
}
