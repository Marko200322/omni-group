/**
 * Per-package × per-industry problem context — source of truth for checkout, avatars, proposals.
 * Each package must list 5–10 problems it attacks (primary + secondaryProblems).
 * Keep claims honest: only problems the delivery/checklist can actually address.
 */
import { getCategoryDeliveryProfile } from '../../autonomy-loop/lib/vertical-delivery-profiles';
import {
  BASE_DELIVERABLE_CATALOG_HONEST,
  getBaseDeliverable,
  type DeliverableBilling,
} from './base-deliverable-catalog';
import { getIndustryCategory } from './category-pricing';
import { industryBuyerPainsForPackage, resolveIndustryBuyerPains } from './industry-buyer-pains';
import {
  industrySlugFromDeliverableId,
  resolveBaseDeliverableId,
} from './industry-package-id';
import { getMaintenanceTiersForPackage, type MaintenanceTier } from './package-maintenance-tiers';
import { getIndustryCompetitiveBonusIncludes } from './industry-competitive-includes';
import { isLocalGrowthDeliverable } from './local-growth/local-growth-plans';

/** Hard floor for package×industry problem coverage (OmniTrix + fulfillment gate). */
export const MIN_PROBLEMS_COVERED = 5;
/** Cap so claims stay honest and scannable. */
export const MAX_PROBLEMS_COVERED = 10;
/** Keeps the package's own problems in the list when several industry pains match its topic. */
const MAX_INDUSTRY_PAINS_PER_PACKAGE = 2;

const INTERNAL_GATE_NOISE =
  /research complete|artifacts generated|dynamic pricing|smoke test|owner sign-off|outreach draft reviewed/i;

/** Research lenses / outreach hooks must NOT be sold as client "problems". */
const NON_PROBLEM_THEATER =
  /\bSMB market\b|turnkey delivery|no platform resale|local lead generation|digital adoption pain points|compliance and onboarding|AI agent for your niche|LLM adoption\b/i;

function isClientFacingProblem(text: string): boolean {
  const t = text.trim();
  if (t.length < 8) return false;
  if (INTERNAL_GATE_NOISE.test(t)) return false;
  if (NON_PROBLEM_THEATER.test(t)) return false;
  return true;
}

export type PackageProblemSpec = {
  primaryProblemTemplate: string;
  /** Target 4–9 items so primary+secondary = 5–10 client problems. */
  secondaryProblems: string[];
  businessOutcome: string;
};

/** Base problems each catalog SKU solves (before industry tailoring). */
export const PACKAGE_PROBLEM_SPECS: Record<string, PackageProblemSpec> = {
  'setup-quick': {
    primaryProblemTemplate: '{industry} teams lose time on manual client onboarding and scattered billing',
    secondaryProblems: [
      'Clients have no single place to see invoices, updates and next steps',
      'Clients chase you by phone and email for status updates',
      'Clients cannot see what they owe or what has been paid',
      'New clients get a different welcome each time, so onboarding feels disorganised',
      'Tasks for each new client are tracked from memory',
      'Unclear custom-domain DNS steps (client keeps DNS)',
    ],
    businessOutcome: 'Live client portal with billing, notifications, and setup pack in 24–48h',
  },
  'setup-full': {
    primaryProblemTemplate: '{industry} operations run on spreadsheets instead of CRM and automations',
    secondaryProblems: [
      'Leads and deals are tracked in spreadsheets, so follow-ups slip',
      'Nobody can see which deals are close to closing',
      'Pipeline stages do not match how your industry sells',
      'Follow-up steps are repeated by hand for every lead',
      'Moving data out of old tools feels risky, so the switch keeps being postponed',
      'The team was never trained, so a new system goes unused',
      'No one to ask for help in the first weeks after switching',
    ],
    businessOutcome: 'CRM seeded, automation modules active, and team trained within 30 days',
  },
  'setup-custom': {
    primaryProblemTemplate: '{industry} needs production-grade deploy without rebuilding the stack',
    secondaryProblems: [
      'Your IT team has no step-by-step plan to take the system live on your own servers',
      'Backups, SSL and monitoring are not planned before go-live',
      'Nobody has written down who does what on go-live day',
      'The customer database starts empty on day one',
      'Clients ask how their data is hosted and there is no written answer',
      'Admins have no runbook for day-to-day upkeep',
    ],
    businessOutcome: 'Production deploy checklist, full module activation, enterprise handoff PDF',
  },
  audit: {
    primaryProblemTemplate: '{industry} lacks a clear picture of security, stack debt, and ROI priorities',
    secondaryProblems: [
      'Unknown technical and security risks in the tools you rely on',
      'No prioritised 90-day plan for what to fix first',
      'Competitor blind spots',
      'Clients or partners ask about security practices and there is no written answer',
      'Money goes to software that overlaps or is barely used',
      'No security self-check before a client or insurer asks',
    ],
    businessOutcome: 'Actionable audit PDF with security, stack, and ROI sections tailored to niche',
  },
  integration: {
    primaryProblemTemplate: '{industry} tools do not talk to each other — data is copied manually',
    secondaryProblems: [
      'Customer and order details are retyped between tools, causing delays and mistakes',
      'Your developer has no map of which tool should send what, and where',
      'Connections between tools fail silently until a customer complains',
      'Logins and API keys for third-party tools are not documented',
      'Every new tool means starting the connection work from scratch',
      'No onboarding checklist when adding API keys',
    ],
    businessOutcome:
      'Integration guide + usable config JSON (env map, webhooks, retry) + onboarding checklist — tools not pre-connected',
  },
  'custom-combo': {
    primaryProblemTemplate:
      '{industry} needs several one-time deliverables together but wants one honest combined checkout',
    secondaryProblems: [
      'Buying packages separately duplicates onboarding',
      'No single quote for portal + landing + audit',
      'Afraid of a made-up bundle discount',
      'Needs line-item prices that match the catalog',
      'Wants maintenance only after delivery',
      'Unclear which packages can be delivered together',
      'No written list of what is not included',
    ],
    businessOutcome:
      'One checkout paying the sum of selected industry SKUs; each part fulfills with its own handler',
  },
  'custom-scoped': {
    primaryProblemTemplate: '{industry} needs a fixed-scope technical pack — not an open-ended build contract',
    secondaryProblems: [
      'Custom requests grow without limit and the bill keeps rising',
      'No written cap on how many workflows or connections are included',
      'Your developers lack one blueprint for the connection or workflow',
      'Work starts before anyone agrees what is in scope',
      'Unclear what a bounded custom job should cost',
      'No exclusion list for certification or pentest',
      'Nobody owns upkeep after go-live',
    ],
    businessOutcome:
      'Po meri pack with written scope cap, kickoff, integration guide + config JSON (one bounded workflow or connector map)',
  },
  'workflow-design': {
    primaryProblemTemplate: '{industry} processes live in people’s heads, not documented workflows',
    secondaryProblems: [
      'Each person does the same job differently, so clients get uneven service',
      'Nobody is sure who owns each step when work changes hands',
      'Results are not measured, so nobody knows what to improve',
      'New staff have no written process to follow',
      'Unclear which steps to automate first',
      'Changes are rolled out without a plan',
    ],
    businessOutcome: 'Process map, automation steps, roles, KPIs, and rollout plan in one PDF pack',
  },
  'support-priority': {
    primaryProblemTemplate: '{industry} clients wait too long for support responses',
    secondaryProblems: [
      'Questions and issues get lost in email with no response target',
      'The same support questions are answered from scratch every time',
      'Nobody checks the health of your site and tools until something breaks',
      'Small fixes wait weeks because there is no one to ask',
      'Issues are not sorted by type, so urgent ones wait',
      'No useful first answer while a person looks into the issue',
      'Nobody notices when the site goes down or a backup is missing',
      'Search and AI-search visibility slips after launch because nobody re-checks the site',
    ],
    businessOutcome:
      'Monthly upkeep: 24h support queue, up to 5 hours of changes, uptime monitoring, daily backups, a quarterly SEO + AI visibility check and a monthly health check',
  },
  'support-dedicated': {
    primaryProblemTemplate: '{industry} needs faster, dedicated support without hiring in-house',
    secondaryProblems: [
      'Urgent issues wait a day or more for a reply',
      'Escalation to a person happens ad hoc',
      'Complex problems are hard to explain by email',
      'No monthly review of what keeps going wrong',
      'Hiring in-house support staff costs too much for the volume',
    ],
    businessOutcome: '8h SLA, video meetings module, and scheduled health checks included monthly',
  },
  landing: {
    primaryProblemTemplate: '{industry} niche has weak online presence — leads bounce before contact',
    secondaryProblems: [
      'No page that turns visitors into enquiries',
      'Generic copy that does not speak to your niche',
      'Visitors have no easy way to get in touch',
      'Links shared on social media show no image or title',
      'You cannot tell how many visitors arrive or where from',
      'Ads have no dedicated page to send people to',
    ],
    businessOutcome: 'Live landing at /sites/{slug} with AI copy for your vertical',
  },
  'website-business': {
    primaryProblemTemplate: '{industry} business looks amateur online — services and pricing are unclear',
    secondaryProblems: [
      'A single page cannot explain all your services',
      'Search engines struggle to find and index your pages',
      'Visitors cannot find services, prices or how to contact you',
      'Google Business Profile is not set up',
      'The site looks dated next to competitors',
      'No plan for keeping the content fresh',
    ],
    businessOutcome: '5+ page business site with services, pricing, contact — live and linked to factory',
  },
  'website-ecommerce': {
    primaryProblemTemplate: '{industry} cannot sell products online with a credible shop',
    secondaryProblems: [
      'No online shop, so customers can only buy in person or by phone',
      'Products are not listed online with photos, prices and stock',
      'Customers cannot add items to a cart and order online',
      'Stock, tax and shipping are worked out by hand for each order',
      'Marketplace fees on every sale with no store of your own',
      'Card payments on your own merchant account are not included',
    ],
    businessOutcome:
      'Complete live storefront with 4+ industry products, cart, inventory, tax/shipping settings, and working order path',
  },
  'white-label-setup': {
    primaryProblemTemplate: '{industry} partners need resale-ready branding and packaging',
    secondaryProblems: [
      'You cannot offer websites or audits under your own brand without hiring',
      'No branded page to show prospects what you resell',
      'Brand assets are scattered across files and people',
      'The resale offer is hard to explain to your clients',
      'Demos to your clients show someone else\'s brand',
    ],
    businessOutcome: 'White-label brand PDF plus partner landing page live',
  },
  'sales-enablement': {
    primaryProblemTemplate: '{industry} sales team lacks scripts, hooks, and closing consistency',
    secondaryProblems: [
      'Every salesperson demos differently, so results vary',
      'Common objections get a different answer each time',
      'No ready messages for first contact and follow-up',
      'Deals stall because nobody checks the closing steps',
      'Pitches do not speak to your industry\'s buyers',
    ],
    businessOutcome: 'Demo script, outreach hooks, FAQ, and closing checklist for your niche',
  },
  'vertical-package': {
    primaryProblemTemplate: '{industry} needs CRM, automation, and billing tuned to the vertical — not generic SaaS',
    secondaryProblems: [
      'Pipeline stages do not match how your industry sells',
      'Industry follow-up steps are rebuilt from scratch',
      'Answers to common industry questions are not written down',
      'Billing is set up separately from the client pipeline',
      'Generic software needs weeks of setup before it fits your industry',
      'Nobody keeps the setup current month to month',
    ],
    businessOutcome: 'Monthly vertical CRM + automation + billing modules with industry seed data',
  },
  'lead-gen-retainer': {
    primaryProblemTemplate: '{industry} pipeline is empty — outbound and lead research are manual',
    secondaryProblems: [
      'Prospecting happens only when someone has spare time',
      'No pipeline stages or message templates for outbound',
      'No weekly plan for which prospects to contact next',
      'Unclear which lead channels are actually connected and working',
      'Lead vendors report numbers that cannot be verified',
    ],
    businessOutcome:
      'Complete monthly ops pack: CRM pipeline, sequences, weekly plan, honest channel status — live harvest only when APIs CONNECTED',
  },
  'ai-support-retainer': {
    primaryProblemTemplate: '{industry} clients expect AI support but building RAG + avatar in-house is expensive',
    secondaryProblems: [
      'Customers ask the same questions again and again',
      'Answers live in people\'s heads instead of a knowledge base',
      'Customer questions have no queue, so some are never answered',
      'First replies are slow outside working hours',
      'The knowledge base goes out of date after launch',
    ],
    businessOutcome:
      'AI RAG + FAQ + ticket queue ops pack; video avatar when HeyGen/D-ID keys present — maintained monthly',
  },
  'custom-software': {
    primaryProblemTemplate: '{industry} needs a software foundation but full custom build is over budget',
    secondaryProblems: [
      'Off-the-shelf software does not fit how you work',
      'A full custom build is over budget',
      'Developers start from an empty folder and spend weeks on basics',
      'No tests or documentation, so the next developer is stuck',
      'Unclear how to run and deploy the code',
      'Hand-over from the developer is unclear',
    ],
    businessOutcome:
      'Node API + SPA starter with README, .env.example, smoke tests, and run/deploy handoff PDF',
  },
  'bundle-portal-presence': {
    primaryProblemTemplate:
      '{industry} firms lose leads online while client onboarding stays manual — portal and landing are bought separately elsewhere',
    secondaryProblems: [
      'No live page for your niche',
      'Website and client area come from different vendors and do not match',
      'Two agencies cost more than one',
      'New clients get no clear onboarding',
      'Clients cannot see invoices and updates in one place',
      'Visitors have no easy way to get in touch from the page',
    ],
    businessOutcome: 'Client portal live plus niche landing page — one bundle, one timeline',
  },
  'bundle-sales-launch': {
    primaryProblemTemplate:
      '{industry} teams publish generic pages without scripts — sales and marketing do not convert',
    secondaryProblems: [
      'Page copy does not convince visitors',
      'No demo script for sales calls',
      'Campaigns have no live page to send people to',
      'Answers to common sales questions are inconsistent',
      'The page and the sales pitch say different things',
    ],
    businessOutcome: 'Live landing with sales enablement PDF and niche hooks in one package',
  },
  'bundle-ops-clarity': {
    primaryProblemTemplate:
      '{industry} leadership lacks a shared picture of tech debt, process gaps, and what to fix first',
    secondaryProblems: [
      'Audit and process work bought from different consultants',
      'No 90-day plan linked to how work actually gets done',
      'Consultants charge a lot for the basics',
      'Security and tool risks are not written down',
      'Roles and success measures are unclear',
    ],
    businessOutcome: 'Technical audit PDF plus workflow/SOP pack aligned to your industry priorities',
  },
  'seo-audit': {
    primaryProblemTemplate:
      '{industry} businesses lose organic traffic to competitors because technical SEO issues go undiagnosed',
    secondaryProblems: [
      'Core Web Vitals failing on mobile devices',
      'Keyword opportunities missed to competitors',
      'No structured data or schema markup',
      'Thin content pages not meeting search intent',
      'Broken links and error pages nobody has found yet',
      'Missing or duplicate titles and meta descriptions',
    ],
    businessOutcome: 'Measured technical SEO audit with competitor benchmark and 90-day improvement roadmap',
  },
  'email-marketing': {
    primaryProblemTemplate:
      '{industry} teams send emails without segmentation, sequences, or compliance — leads go cold',
    secondaryProblems: [
      'No welcome sequence for new leads',
      'Email list unsegmented by lifecycle stage',
      'SMS campaigns missing for high-intent triggers',
      'CAN-SPAM / GDPR compliance gaps',
      'No re-engagement flow for inactive contacts',
      'Open and click rates untracked',
    ],
    businessOutcome: 'Campaign strategy with 4 email sequences, 2 SMS blueprints, and compliance checklist',
  },
  'reputation-management': {
    primaryProblemTemplate:
      '{industry} businesses lose customers because negative reviews go unanswered and positive ones are never requested',
    secondaryProblems: [
      'Google Business Profile incomplete or outdated',
      'No system for requesting reviews after service',
      'Negative reviews sit unanswered for days',
      'Competitor has more reviews and higher rating',
      'No response templates for different review types',
      'Review monitoring is manual and inconsistent',
    ],
    businessOutcome: 'Review funnel design with response templates, GBP audit, and monthly growth tracking',
  },
  'content-pack': {
    primaryProblemTemplate:
      '{industry} businesses go quiet online because nobody has time to write blog posts, social posts and Google updates',
    secondaryProblems: [
      'No time to write blog articles every week',
      'Social media pages go weeks without a new post',
      'Google Business Profile shows no recent updates',
      'Common customer questions are not answered anywhere on the website',
      'Posting happens ad hoc, with no plan for the month',
      'Agency content retainers cost more than a small business can justify',
    ],
    businessOutcome:
      'Four articles, eight social posts and four Google Business Profile posts each paid month, ready to review and publish',
  },
  'website-subscription': {
    primaryProblemTemplate: '{industry} business needs a professional website but cannot justify a large upfront build',
    secondaryProblems: [
      'The current site lives on a borrowed address instead of your own domain',
      'Visitors cannot find services, prices or how to contact you',
      'Nobody owns hosting, security updates or the yearly domain renewal',
      'Small text and price changes wait weeks because there is no one to ask',
      'The site looks dated next to competitors',
    ],
    businessOutcome: '5+ page business site on your own domain with HTTPS, hosting and monthly edits in one monthly price',
  },
  'accessibility-audit': {
    primaryProblemTemplate:
      '{industry} businesses do not know where their website fails WCAG, while the European Accessibility Act and ADA complaints raise the stakes',
    secondaryProblems: [
      'Images and buttons have no text for screen reader users',
      'Text contrast too low to read on phones or for low-vision visitors',
      'Contact and booking forms have fields without labels',
      'Pages block zooming or break at large text sizes',
      'No accessibility statement on the site',
      'Nobody knows which fixes matter most or what to tell the web developer',
    ],
    businessOutcome: 'Measured WCAG 2.2 AA audit with a prioritized fix list, manual test checklist and accessibility statement draft',
  },
  'local-growth': {
    primaryProblemTemplate:
      'Nearby customers searching Google for {industry} services find competitors first because the local profile is thin and quiet',
    secondaryProblems: [
      'Google Business Profile has gaps: description, categories, services or hours',
      'No fresh Google Business Profile posts for months',
      'Review count trails the businesses customers compare it with on Google',
      'Reviews go unanswered on the Google profile',
      'Nobody checks where the business shows up on Google Maps for its main search phrases',
      'Website lacks local business markup, a clear phone number or a map link',
    ],
    businessOutcome:
      'A measured local snapshot, ready-to-publish profile posts and review replies every paid month, with month-over-month tracking',
  },
  'local-growth-plus': {
    primaryProblemTemplate:
      '{industry} businesses in crowded local markets lose Google Maps visibility to nearby rivals with stronger profiles and more reviews',
    secondaryProblems: [
      'Competing places outrank the business on Google Maps for the main search phrase',
      'No view of how nearby competitors compare on rating and review count',
      'Google Business Profile posting is irregular',
      'Website has no dedicated pages for each service in the city',
      'Reviews go unanswered on the Google profile',
      'Local search positions are never tracked month to month',
    ],
    businessOutcome:
      'Monthly local snapshot with competitor benchmark, 8 profile posts and 2 local service page drafts per paid month',
  },
};

export type PackageIndustryContext = {
  deliverableId: string;
  industryCategory: string;
  industryLabel: string;
  billing: DeliverableBilling;
  primaryProblem: string;
  secondaryProblems: string[];
  businessOutcome: string;
  industrySolutionPitch: string;
  industryPainPoints: string[];
  recommendedForIndustry: boolean;
  maintenanceIncludedInPrice: boolean;
  optionalMaintenanceTiers: MaintenanceTier[] | null;
  competitiveBonusIncludes: string[];
};

function applyIndustryLabel(template: string, label: string): string {
  const filled = template.replace(/\{industry\}/gi, label).replace(/\{niche\}/gi, label);
  // "{industry} sales team" for Sales would read "Sales sales team".
  const lastWord = label.trim().split(/\s+/).pop() ?? '';
  if (!/^\w+$/.test(lastWord)) return filled;
  return filled.replace(new RegExp(`\\b(${lastWord})\\s+${lastWord}\\b`, 'gi'), '$1');
}

/**
 * Package secondary problems, led by the industry's buyer problems that this package addresses.
 * Never injects research lenses, outreach hooks, or quality-gate strings as "client problems".
 */
function mergeIndustryProblems(
  baseDeliverableId: string,
  base: string[],
  industry: string,
): string[] {
  const industrySpecific = industryBuyerPainsForPackage(industry, baseDeliverableId).slice(
    0,
    MAX_INDUSTRY_PAINS_PER_PACKAGE,
  );

  const out: string[] = [];
  for (const p of [...industrySpecific, ...base]) {
    if (!isClientFacingProblem(p)) continue;
    if (out.some((x) => x.toLowerCase() === p.toLowerCase())) continue;
    out.push(p);
    if (out.length >= MAX_PROBLEMS_COVERED - 1) break; // room for primary
  }
  return out;
}

/** Ensures all base capability templates have a problem → solution spec. */
export function assertAllPackagesHaveProblemSpecs(): string[] {
  return BASE_DELIVERABLE_CATALOG_HONEST.filter((d) => !PACKAGE_PROBLEM_SPECS[d.id]).map((d) => d.id);
}

/** OmniTrix: each package must declare 5–10 problems (primary + secondary). */
export function assertPackageProblemDepth(
  min = MIN_PROBLEMS_COVERED,
  max = MAX_PROBLEMS_COVERED,
): Array<{ id: string; count: number }> {
  return Object.entries(PACKAGE_PROBLEM_SPECS)
    .map(([id, s]) => ({ id, count: 1 + s.secondaryProblems.length }))
    .filter((r) => r.count < min || r.count > max);
}

/** Resolved primary + secondary problems for a package×industry (5–10). */
export function listResolvedPackageIndustryProblems(
  deliverableId: string,
  industryCategory?: string | null,
): string[] {
  const baseId = resolveBaseDeliverableId(deliverableId);
  const lockedIndustry = industrySlugFromDeliverableId(deliverableId);
  const industry = (lockedIndustry || industryCategory || 'professional').trim();
  const ctx = getPackageIndustryContext(baseId, industry);
  if (!ctx) return [];
  return [ctx.primaryProblem, ...ctx.secondaryProblems]
    .filter(isClientFacingProblem)
    .slice(0, MAX_PROBLEMS_COVERED);
}

/** Metadata block for fulfillment checklist `min_problems_covered`. */
export function buildProblemsCoveredMetadata(
  deliverableId: string,
  industryCategory?: string | null,
): {
  problemsCovered: string[];
  problemsCoveredCount: number;
  minProblemsCovered: number;
} {
  const problemsCovered = listResolvedPackageIndustryProblems(deliverableId, industryCategory);
  return {
    problemsCovered,
    problemsCoveredCount: problemsCovered.length,
    minProblemsCovered: MIN_PROBLEMS_COVERED,
  };
}

export function getPackageIndustryContext(
  deliverableId: string,
  industryCategory: string,
): PackageIndustryContext | null {
  const baseId = resolveBaseDeliverableId(deliverableId);
  const lockedIndustry = industrySlugFromDeliverableId(deliverableId);
  const industry = (lockedIndustry || industryCategory || '').trim();
  const deliverable = getBaseDeliverable(baseId);
  const spec = PACKAGE_PROBLEM_SPECS[baseId];
  if (!deliverable || !spec || !industry) return null;

  const cat = getIndustryCategory(industry);
  const label = cat?.name ?? industry.replace(/_/g, ' ');
  const profile = getCategoryDeliveryProfile(industry);
  const recommended = profile.primaryDeliverables.includes(baseId);

  const industryPainPoints = resolveIndustryBuyerPains(industry)
    .map((p) => p.text)
    .filter(isClientFacingProblem)
    .slice(0, 6);

  const billing = deliverable.billing;
  // Local Growth is a marketing retainer: no site maintenance is included and no Care plan is offered with it.
  const localGrowth = isLocalGrowthDeliverable(baseId);
  const maintenanceIncludedInPrice = (billing === 'monthly' || billing === 'yearly') && !localGrowth;

  const industrySolutionPitch = applyIndustryLabel(profile.valuePropTemplate, label);

  return {
    deliverableId: baseId,
    industryCategory: industry,
    industryLabel: label,
    billing,
    primaryProblem: applyIndustryLabel(spec.primaryProblemTemplate, label),
    secondaryProblems: mergeIndustryProblems(baseId, spec.secondaryProblems, industry),
    businessOutcome: recommended
      ? `${spec.businessOutcome} — built for ${label} workflows`
      : spec.businessOutcome,
    industrySolutionPitch,
    industryPainPoints,
    recommendedForIndustry: recommended,
    maintenanceIncludedInPrice,
    optionalMaintenanceTiers: maintenanceIncludedInPrice || localGrowth
      ? null
      : getMaintenanceTiersForPackage(baseId, billing),
    competitiveBonusIncludes: getIndustryCompetitiveBonusIncludes(
      industry,
      baseId,
      recommended,
    ),
  };
}

export function listPackageIndustryMatrix(industryCategory: string) {
  return Object.keys(PACKAGE_PROBLEM_SPECS)
    .map((id) => getPackageIndustryContext(id, industryCategory))
    .filter((x): x is PackageIndustryContext => x != null);
}
