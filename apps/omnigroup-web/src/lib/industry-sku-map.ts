import FRAMES from './industry-pain-frames.json';

/**
 * Industry → SKU recommendations derived from the category's buyer problems
 * (industry-pain-frames.json), so a landing only recommends packages that address
 * the problems it lists. Prices stay on the public catalog.
 */

export type CapabilityCluster =
  | 'regulated_ops'
  | 'local_services'
  | 'commerce'
  | 'growth'
  | 'professional'
  | 'product_ops'
  | 'technology'
  | 'creative';

export type RecommendedSku = {
  id: string;
  why: string;
};

/** What each package delivers, in buyer terms. Never claim sending or live connections we do not provide. */
export const BUYER_SKU_WHY: Record<string, string> = {
  landing: 'A one-page site with your services and contact details, live on an Omni Group web address (custom domain not included).',
  'website-business': 'A multi-page website with a page per service, a sitemap and a Google Business Profile checklist.',
  'seo-audit': 'We crawl your site and up to 3 competitors, check page speed, and hand you a prioritised 90-day fix list.',
  'reputation-management': 'A Google Business Profile audit, a review-request funnel and reply templates. Automated review requests need setup on your own accounts before anything is sent.',
  'email-marketing': 'Four written email sequences and two SMS blueprints for follow-up and repeat business. Sending runs from your own email/SMS provider once it is connected.',
  'sales-enablement': 'Sales scripts, answers to common objections and a closing checklist your team can reuse on every enquiry.',
  'lead-gen-retainer': 'A prospect pipeline, outreach sequences and a weekly plan. Live lead sourcing starts only once your ad or data accounts are connected.',
  'ai-support-retainer': 'An AI knowledge base and FAQ built from your answers that drafts first replies to customer questions.',
  'website-ecommerce': 'A shop with catalogue, cart, stock and bank-transfer orders. Card payments on your own merchant account need setup.',
  'setup-quick': 'A client portal where clients see notifications, invoices and tasks, with a welcome checklist.',
  'setup-full': 'A seeded client pipeline, automation templates, data import and training, with 30 days of support.',
  'workflow-design': 'A written, step-by-step process for intake and delivery, so every client gets the same experience.',
  audit: 'A written review of your tools, access and risks, with a prioritised plan you can show clients or auditors.',
  'white-label-setup': 'A brand pack and a live partner page so you can resell services under your own brand.',
  'website-subscription': 'A multi-page website on your own domain with hosting, HTTPS and small monthly edits for one monthly price. No setup fee, cancel any month.',
  'local-growth': 'A monthly pack measured from Google: your profile, Google Maps positions for 3 local phrases, 4 ready-to-publish posts and review reply drafts. You publish them; we never post for you.',
};

const LANDING_SKU_LIMIT = 4;

type FramePackages = { packages: string[] };

function framePackagesFor(category: string): FramePackages[] {
  const frames = FRAMES as Record<string, FramePackages[]>;
  const raw = category.trim().toLowerCase();
  const key = normalizeIndustryCategory(category);
  if (raw.startsWith('_')) return frames._default ?? [];
  return frames[raw] ?? frames[key] ?? frames._default ?? [];
}

/** First recommendable package for one problem, or undefined. */
export function primarySkuForPackages(packages: readonly string[]): RecommendedSku | undefined {
  const id = packages.find((p) => BUYER_SKU_WHY[p]);
  return id ? { id, why: BUYER_SKU_WHY[id] as string } : undefined;
}

const CATEGORY_CLUSTER: Record<string, CapabilityCluster> = {
  healthcare: 'regulated_ops',
  government: 'regulated_ops',
  energy: 'regulated_ops',
  industrial: 'regulated_ops',
  legal: 'professional',
  legal_services: 'professional',
  finance: 'professional',
  finance_accounting: 'professional',
  professional: 'professional',
  education: 'professional',
  education_training: 'professional',
  nonprofit: 'professional',
  beauty: 'local_services',
  fitness: 'local_services',
  hospitality: 'local_services',
  restaurant: 'local_services',
  restaurants: 'local_services',
  automotive: 'local_services',
  home_services: 'local_services',
  pets: 'local_services',
  travel: 'local_services',
  photography: 'local_services',
  ecommerce: 'commerce',
  retail: 'commerce',
  marketing: 'growth',
  sales: 'growth',
  creator_services: 'growth',
  real_estate_services: 'growth',
  'real-estate': 'growth',
  real_estate: 'growth',
  construction: 'product_ops',
  manufacturing: 'product_ops',
  logistics: 'product_ops',
  agriculture: 'product_ops',
  engineering_architecture: 'product_ops',
  engineering_science: 'product_ops',
  development_it: 'technology',
  ai_data: 'technology',
  technology: 'technology',
  web3: 'technology',
  product_project_management: 'technology',
  design_creative: 'creative',
  video_animation: 'creative',
  audio_music: 'creative',
  writing_translation: 'creative',
  localization: 'creative',
  media: 'creative',
  entertainment: 'creative',
  admin_support: 'professional',
  customer_service: 'local_services',
  community_moderation: 'professional',
  business_consulting: 'professional',
  hr_recruiting: 'professional',
};

export const INDUSTRY_CATEGORY_KEYS = Object.keys(CATEGORY_CLUSTER);

export function normalizeIndustryCategory(category: string): string {
  return category.trim().toLowerCase().replace(/-/g, '_');
}

export function resolveIndustryCategory(slugOrCategory: string): string | undefined {
  const raw = slugOrCategory.trim().toLowerCase();
  if (!raw) return undefined;
  if (CATEGORY_CLUSTER[raw] || CATEGORY_CLUSTER[normalizeIndustryCategory(raw)]) {
    return CATEGORY_CLUSTER[raw] ? raw : normalizeIndustryCategory(raw);
  }
  const keys = INDUSTRY_CATEGORY_KEYS.slice().sort((a, b) => b.length - a.length);
  for (const key of keys) {
    const prefix = key.replace(/_/g, '-');
    if (raw === prefix || raw.startsWith(`${prefix}-`) || normalizeIndustryCategory(raw).startsWith(`${key}_`)) {
      return key;
    }
  }
  return undefined;
}

/** One package per problem first (in problem order), then the remaining matches. */
export function recommendSkusForIndustry(category: string): RecommendedSku[] {
  const lists = framePackagesFor(category).map((f) => f.packages.filter((p) => BUYER_SKU_WHY[p]));
  const ids: string[] = [];
  for (const list of lists) {
    const next = list.find((p) => !ids.includes(p));
    if (next) ids.push(next);
  }
  for (const list of lists) for (const p of list) if (!ids.includes(p)) ids.push(p);
  return ids.slice(0, LANDING_SKU_LIMIT).map((id) => ({ id, why: BUYER_SKU_WHY[id] as string }));
}

export function recommendSkuIdsForIndustry(category: string): string[] {
  return recommendSkusForIndustry(category).map((row) => row.id);
}
