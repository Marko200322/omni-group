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
import { resolveIndustryDocumentSubstance } from './industry-document-substance';
import {
  industrySlugFromDeliverableId,
  resolveBaseDeliverableId,
} from './industry-package-id';
import { getMaintenanceTiersForPackage, type MaintenanceTier } from './package-maintenance-tiers';
import { getIndustryCompetitiveBonusIncludes } from './industry-competitive-includes';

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
      'No unified client portal login',
      'Billing and notifications not in one place',
      'Missing downloadable onboarding documentation',
      'No workspace project to track delivery',
      'Unclear custom-domain DNS steps (client keeps DNS)',
      'Brand welcome materials not generated from signup',
    ],
    businessOutcome: 'Live client portal with billing, notifications, and setup pack in 24–48h',
  },
  'setup-full': {
    primaryProblemTemplate: '{industry} operations run on spreadsheets instead of CRM and automations',
    secondaryProblems: [
      'Pipeline visibility gaps',
      'Manual follow-ups with no CRM seed',
      'No migration CSV path from legacy tools',
      'No training outline for the team',
      'Automation modules not activated',
      'No registered 30-day support window',
      'Industry workflow templates missing',
    ],
    businessOutcome: 'CRM seeded, automation modules active, and team trained within 30 days',
  },
  'setup-custom': {
    primaryProblemTemplate: '{industry} needs production-grade deploy without rebuilding the stack',
    secondaryProblems: [
      'No deploy manifest for ops teams',
      'Module sprawl across environments',
      'CRM not seeded for go-live',
      'Enterprise handoff PDF missing',
      'Security/backup checklist not packaged',
      'Admin runbook undefined',
    ],
    businessOutcome: 'Production deploy checklist, full module activation, enterprise handoff PDF',
  },
  audit: {
    primaryProblemTemplate: '{industry} lacks a clear picture of security, stack debt, and ROI priorities',
    secondaryProblems: [
      'Unknown technical risk',
      'No 90-day roadmap',
      'Competitor blind spots',
      'No security hygiene self-assessment',
      'Stack alternatives not compared',
      'Sales follow-up lacks enrichment notes',
      'Markdown source not available for editing',
    ],
    businessOutcome: 'Actionable audit PDF with security, stack, and ROI sections tailored to niche',
  },
  integration: {
    primaryProblemTemplate: '{industry} tools do not talk to each other — data is copied manually',
    secondaryProblems: [
      'API gaps between CRM and finance',
      'Webhook failures undocumented',
      'No integration map for developers',
      'Auth notes missing for third-party tools',
      'Sample events not provided',
      'Config JSON not downloadable',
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
      'Unclear which SKUs can ship together',
      'No written list of what is not included',
    ],
    businessOutcome:
      'One checkout paying the sum of selected industry SKUs; each part fulfills with its own handler',
  },
  'custom-scoped': {
    primaryProblemTemplate: '{industry} needs a fixed-scope technical pack — not an open-ended build contract',
    secondaryProblems: [
      'Scope creep on “custom” requests',
      'No written cap on workflows or connectors',
      'Engineers lack a single integration blueprint',
      'Kickoff ticket missing before work starts',
      'Billing line unclear for bounded deliverables',
      'No exclusion list for certification or pentest',
      'Maintenance path after go-live not defined',
    ],
    businessOutcome:
      'Po meri pack with written scope cap, kickoff, integration guide + config JSON (one bounded workflow or connector map)',
  },
  'workflow-design': {
    primaryProblemTemplate: '{industry} processes live in people’s heads, not documented workflows',
    secondaryProblems: [
      'SOP gaps between roles',
      'Role confusion on handoffs',
      'KPIs not tied to automation',
      'No process map PDF',
      'Module mapping unclear',
      'Portal automation activation map missing',
      'Rollout plan not written',
    ],
    businessOutcome: 'Process map, automation steps, roles, KPIs, and rollout plan in one PDF pack',
  },
  'support-priority': {
    primaryProblemTemplate: '{industry} clients wait too long for support responses',
    secondaryProblems: [
      'No SLA queue with 24h target',
      'FAQ not structured',
      'Support tickets untracked',
      'No ticket categories in portal',
      'AI support assistant not available in inbox',
      'No monthly health visibility',
      'Welcome/onboarding for support channel missing',
    ],
    businessOutcome: '24h SLA support queue with portal modules and monthly health visibility',
  },
  'support-dedicated': {
    primaryProblemTemplate: '{industry} needs faster, dedicated support without hiring in-house',
    secondaryProblems: [
      'No video support channel',
      'Escalations ad hoc',
      'No monthly health review',
      '8h response target not operationalized',
      'Monitoring not bundled with support',
      'Welcome pack missing for dedicated lane',
    ],
    businessOutcome: '8h SLA, video meetings module, and scheduled health checks included monthly',
  },
  landing: {
    primaryProblemTemplate: '{industry} niche has weak online presence — leads bounce before contact',
    secondaryProblems: [
      'No conversion-focused page',
      'Generic copy not niche-specific',
      'Missing contact capture',
      'No Open Graph / favicon basics',
      'Analytics snippet not prepared',
      'Retargeting pixel placement unclear',
      'No competitor landing teardown checklist',
    ],
    businessOutcome: 'Live landing at /sites/{slug} with AI copy for your vertical',
  },
  'website-business': {
    primaryProblemTemplate: '{industry} business looks amateur online — services and pricing are unclear',
    secondaryProblems: [
      'Single-page site only',
      'No SEO basics (sitemap/robots)',
      'Contact not ready for CRM sync',
      'Services/pricing pages missing',
      'No workspace project link',
      'Google Business Profile is not set up',
      'No path to monthly content refresh',
    ],
    businessOutcome: '5+ page business site with services, pricing, contact — live and linked to factory',
  },
  'website-ecommerce': {
    primaryProblemTemplate: '{industry} cannot sell products online with a credible shop',
    secondaryProblems: [
      'No storefront URL',
      'Catalog not digital',
      'Fewer than 4 industry products',
      'No working cart / order path',
      'No inventory or tax/shipping on orders',
      'Shop branded as admin/demo placeholder',
      'Card payments on your own merchant account are not included',
    ],
    businessOutcome:
      'Complete live storefront with 4+ industry products, cart, inventory, tax/shipping settings, and working order path',
  },
  'white-label-setup': {
    primaryProblemTemplate: '{industry} partners need resale-ready branding and packaging',
    secondaryProblems: [
      'No partner landing',
      'Brand assets scattered',
      'Resale story unclear',
      'Packaging PDF missing',
      'Hosted landing not live for demos',
      'Legal/DNS still on partner (honest exclude)',
    ],
    businessOutcome: 'White-label brand PDF plus partner landing page live',
  },
  'sales-enablement': {
    primaryProblemTemplate: '{industry} sales team lacks scripts, hooks, and closing consistency',
    secondaryProblems: [
      'Ad hoc demos',
      'FAQ gaps',
      'No outreach templates',
      'Closing checklist missing',
      'Industry hooks not written',
      'Enablement PDF not downloadable',
    ],
    businessOutcome: 'Demo script, outreach hooks, FAQ, and closing checklist for your niche',
  },
  'vertical-package': {
    primaryProblemTemplate: '{industry} needs CRM, automation, and billing tuned to the vertical — not generic SaaS',
    secondaryProblems: [
      'Wrong pipeline stages',
      'Industry workflows missing',
      'Support not vertical-aware',
      'Billing modules not activated',
      'No vertical brief PDF',
      'Weekly lead report artifact missing',
      'Ongoing maintenance path unclear',
    ],
    businessOutcome: 'Monthly vertical CRM + automation + billing modules with industry seed data',
  },
  'lead-gen-retainer': {
    primaryProblemTemplate: '{industry} pipeline is empty — outbound and lead research are manual',
    secondaryProblems: [
      'No hunt automation workspace',
      'CRM stages / sequence templates missing',
      'No weekly ops plan or channel status board',
      'Fake live lead counts claimed without APIs',
      'Pipeline refresh not scheduled',
      'Outreach ops not included',
      'Welcome pack for lead-gen lane missing',
    ],
    businessOutcome:
      'Complete monthly ops pack: CRM pipeline, sequences, weekly plan, honest channel status — live harvest only when APIs CONNECTED',
  },
  'ai-support-retainer': {
    primaryProblemTemplate: '{industry} clients expect AI support but building RAG + avatar in-house is expensive',
    secondaryProblems: [
      'No knowledge base starter',
      'Support not AI-assisted',
      'FAQ / ticket queue missing',
      'Support inbox not provisioned',
      'Setup pack for assistant missing',
      'Monthly knowledge updates undefined',
      'Video avatar render gated on provider keys (CONFIGURATION REQUIRED — honest)',
    ],
    businessOutcome:
      'AI RAG + FAQ + ticket queue ops pack; video avatar when HeyGen/D-ID keys present — maintained monthly',
  },
  'custom-software': {
    primaryProblemTemplate: '{industry} needs a software foundation but full custom build is over budget',
    secondaryProblems: [
      'No starter codebase',
      'Unclear handoff',
      'Tests and docs missing',
      'No isolated workspace project',
      'API + SPA scaffold not delivered',
      'Build/test gate not recorded',
      'README / .env.example / run-deploy docs missing',
    ],
    businessOutcome:
      'Node API + SPA starter with README, .env.example, smoke tests, and run/deploy handoff PDF',
  },
  'bundle-portal-presence': {
    primaryProblemTemplate:
      '{industry} firms lose leads online while client onboarding stays manual — portal and landing are bought separately elsewhere',
    secondaryProblems: [
      'No live niche page',
      'Portal and website vendors do not match',
      'Higher total cost from two agencies',
      'Onboarding pack missing',
      'Billing/notifications not live in portal',
      'Contact capture not on niche landing',
    ],
    businessOutcome: 'Client portal live plus niche landing page — one bundle, one timeline',
  },
  'bundle-sales-launch': {
    primaryProblemTemplate:
      '{industry} teams publish generic pages without scripts — sales and marketing do not convert',
    secondaryProblems: [
      'Weak copy',
      'No demo script',
      'Landing not tied to outreach',
      'FAQ gaps for sales',
      'No live URL for campaigns',
      'Enablement PDF missing',
    ],
    businessOutcome: 'Live landing with sales enablement PDF and niche hooks in one package',
  },
  'bundle-ops-clarity': {
    primaryProblemTemplate:
      '{industry} leadership lacks a shared picture of tech debt, process gaps, and what to fix first',
    secondaryProblems: [
      'Audit and SOP bought separately',
      'No 90-day plan linked to workflows',
      'Consultants overcharge for basics',
      'Security/stack risks undocumented',
      'Roles and KPIs unclear',
      'Module mapping missing',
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
};

/**
 * An industry's generic pains (e.g. "Founder stuck in inbox") are only listed under a package
 * when they match that package's topic. Packages without a topic list only their own problems.
 */
const ONLINE_PRESENCE_TOPIC = /online presence|website|web ?site|landing|bounce/i;
const SUPPORT_TOPIC =
  /\bsupport\b|(support|outage) tickets?|slow responses?|response time|escalation|where is my order|\bFAQ\b/i;
const SALES_TOPIC = /\bsales\b|\bdeals?\b|closing|forecast|\bpitch|quot(e|ing)\b|upsell/i;
const PROCESS_TOPIC = /hand-?offs?\b|\bSOPs?\b|tribal|undocumented|no documented|ownership/i;
/** Regulatory outcomes (PHI leaks, HIPAA, GDPR) are never claimed through topic tailoring. */
const NEVER_TAILOR = /\bPHI\b|HIPAA|GDPR|\bleaks?\b/i;

export const PACKAGE_INDUSTRY_PAIN_TOPICS: Readonly<Record<string, RegExp>> = {
  'setup-full': /\bCRM\b|pipeline|follow-?ups?\b|spreadsheet/i,
  audit: /security|exploit|tech(nical)? debt|\bstack\b/i,
  integration: /\bsync\b|integration|identity mismatch|data handoff|double entry|copied manually/i,
  'workflow-design': PROCESS_TOPIC,
  'support-priority': SUPPORT_TOPIC,
  'support-dedicated': SUPPORT_TOPIC,
  'ai-support-retainer': SUPPORT_TOPIC,
  landing: ONLINE_PRESENCE_TOPIC,
  'website-business': ONLINE_PRESENCE_TOPIC,
  'website-ecommerce':
    /online (shop|store|order|sales)|checkout|\bcart\b|^stockouts$|inventory counts|catalog and ops/i,
  'sales-enablement': SALES_TOPIC,
  'vertical-package': /\bCRM\b|pipeline|follow-?ups?\b/i,
  'lead-gen-retainer': /pipeline|\bleads?\b|prospect|outbound/i,
  'bundle-portal-presence': ONLINE_PRESENCE_TOPIC,
  'bundle-sales-launch': new RegExp(`${ONLINE_PRESENCE_TOPIC.source}|${SALES_TOPIC.source}`, 'i'),
  'bundle-ops-clarity': PROCESS_TOPIC,
  'seo-audit': /\bSEO\b|search (engine|ranking|result|visibility)|organic|\brankings?\b/i,
  'email-marketing': /\bemails?\b|newsletter|nurtur|follow-?ups?\b|re-?engag|rebook/i,
  'reputation-management': /(google|online|customer|negative) reviews|destroy reviews|\bratings?\b|reputation/i,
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
 * Package secondary problems, tailored with the industry pains that match the package topic.
 * Never injects research lenses, outreach hooks, or quality-gate strings as "client problems".
 */
function mergeIndustryProblems(
  baseDeliverableId: string,
  base: string[],
  industryPainPoints: string[],
): string[] {
  const topic = PACKAGE_INDUSTRY_PAIN_TOPICS[baseDeliverableId];
  const industrySpecific = topic
    ? industryPainPoints
        .filter((p) => topic.test(p) && !NEVER_TAILOR.test(p))
        .slice(0, MAX_INDUSTRY_PAINS_PER_PACKAGE)
    : [];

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

  const substance = resolveIndustryDocumentSubstance(industry);
  const industryPainPoints = [
    ...substance.salesPains.slice(0, 4),
    ...substance.operationalRisks.slice(0, 2),
  ].filter((p): p is string => typeof p === 'string' && isClientFacingProblem(p));

  const billing = deliverable.billing;
  const maintenanceIncludedInPrice = billing === 'monthly' || billing === 'yearly';

  const industrySolutionPitch = applyIndustryLabel(profile.valuePropTemplate, label);

  return {
    deliverableId: baseId,
    industryCategory: industry,
    industryLabel: label,
    billing,
    primaryProblem: applyIndustryLabel(spec.primaryProblemTemplate, label),
    secondaryProblems: mergeIndustryProblems(
      baseId,
      spec.secondaryProblems,
      [...substance.salesPains, ...substance.operationalRisks].filter(isClientFacingProblem),
    ),
    businessOutcome: recommended
      ? `${spec.businessOutcome} — built for ${label} workflows`
      : spec.businessOutcome,
    industrySolutionPitch,
    industryPainPoints,
    recommendedForIndustry: recommended,
    maintenanceIncludedInPrice,
    optionalMaintenanceTiers: maintenanceIncludedInPrice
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
