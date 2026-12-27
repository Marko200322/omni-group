import { getAiClient } from '../../../integrations';
import { getDeliverable } from '../lib/deliverable-catalog';
import type { VerticalDeliveryPack } from '../../autonomy-loop/lib/vertical-delivery-resolver';
import logger from '../../../utils/logger';
import {
  mergeHintsIntoPayload,
  type FulfillmentGenerationHints,
} from '../lib/fulfillment-generation-hints';
import type { OrderIdentity } from '../lib/order-identity';

export type GeneratedSitePage = {
  slug: string;
  title: string;
  kind: string;
  body: string;
};

const ORDER_REF_RE = /\bORD-[A-Z0-9]+-[A-Z0-9]+\b/i;
const DELIVERY_SCOPE_HEADING_RE = /^#{1,6}\s*(order\s+)?delivery scope\b/i;

/**
 * Public site pages speak for the buyer's business to its own customers, so internal order
 * binding (order ref, payment/job ids) must never be visible. The binding lives in the
 * handoff PDF instead (see buildDocumentQualityMetadata → order_bound_content).
 */
function scrubOrderDataFromPages(
  pages: GeneratedSitePage[],
  identity: OrderIdentity | undefined,
): GeneratedSitePage[] {
  const tokens = identity
    ? [identity.shortRef, identity.paymentId, identity.jobId].filter((t) => t && t.length >= 6)
    : [];
  const leaks = (line: string) => ORDER_REF_RE.test(line) || tokens.some((t) => line.includes(t));
  const stripTitle = (title: string) =>
    tokens
      .reduce((t, tok) => t.split(tok).join(''), title.replace(new RegExp(ORDER_REF_RE.source, 'gi'), ''))
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s·—-]+|[\s·—-]+$/g, '')
      .trim();
  return pages.map((p) => {
    const kept: string[] = [];
    let inDeliveryScope = false;
    for (const line of p.body.split('\n')) {
      if (/^#{1,6}\s/.test(line)) inDeliveryScope = DELIVERY_SCOPE_HEADING_RE.test(line);
      if (inDeliveryScope || leaks(line)) continue;
      kept.push(line);
    }
    return {
      ...p,
      title: leaks(p.title) ? stripTitle(p.title) || p.slug : p.title,
      body: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    };
  });
}

const BUSINESS_PAGE_BLUEPRINT: Array<{ slug: string; title: string; kind: string }> = [
  { slug: 'home', title: 'Home', kind: 'home' },
  { slug: 'services', title: 'Services', kind: 'services' },
  { slug: 'about', title: 'About us', kind: 'about' },
  { slug: 'pricing', title: 'Pricing', kind: 'pricing' },
  { slug: 'portfolio', title: 'Work', kind: 'portfolio' },
  { slug: 'faq', title: 'FAQ', kind: 'faq' },
  { slug: 'testimonials', title: 'Client feedback', kind: 'testimonials' },
  { slug: 'blog', title: 'Insights', kind: 'blog' },
  { slug: 'team', title: 'Team', kind: 'team' },
  { slug: 'contact', title: 'Contact', kind: 'contact' },
];

const PLACEHOLDER_BRAND =
  /^(system\s*admin(istrator)?|administrator|admin|omni(\s*group)?(\s*tech)?|root|test(\s*user)?|e-?commerce(\s+demo)?(\s+storefront)?|business\s+website|landing(\s*\+\s*copy)?|digital\s+presence|client|quick\s+setup|full\s+onboarding|custom\s+deploy)$/i;

/** True when a name is an internal/admin placeholder, not a client brand. */
export function isPlaceholderBrand(name?: string | null): boolean {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return true;
  if (PLACEHOLDER_BRAND.test(trimmed)) return true;
  if (/^(website-|landing|bundle-|setup-|support-)/i.test(trimmed)) return true;
  return false;
}

/** Strip Serbian parentheticals / slug noise → client-facing English niche. */
export function englishNicheLabel(input: {
  verticalPack?: VerticalDeliveryPack | null;
  industryCategory?: string | null;
}): string {
  const pack = input.verticalPack;
  if (pack?.subtype?.trim()) {
    return pack.subtype
      .split(/[-_]/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  if (pack?.displayName?.trim()) {
    const cleaned = pack.displayName.split('(')[0]?.trim() ?? pack.displayName.trim();
    if (cleaned && !/[ČĆŽŠĐčćžšđ]/.test(cleaned) && !/\b(pravo|usluge|usluga)\b/i.test(cleaned)) {
      return cleaned;
    }
  }
  if (pack?.category?.trim()) {
    return pack.category
      .replace(/_/g, ' ')
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  const raw = (input.industryCategory ?? '').trim();
  if (!raw) return 'professional services';
  return raw
    .replace(/_/g, ' ')
    .replace(/-/g, ' ')
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** Prefer company / real client brand; never System Admin, Omni, or package SKU titles. */
export function resolveClientBrandName(input: {
  clientName?: string | null;
  companyName?: string | null;
  title?: string | null;
  industryCategory?: string | null;
  verticalPack?: VerticalDeliveryPack | null;
}): string {
  const candidates = [input.companyName, input.clientName, input.title];
  for (const raw of candidates) {
    const trimmed = (raw ?? '').trim();
    if (trimmed && !isPlaceholderBrand(trimmed)) return trimmed;
  }
  const niche = englishNicheLabel({
    verticalPack: input.verticalPack,
    industryCategory: input.industryCategory,
  });
  if (niche && niche.toLowerCase() !== 'professional services') {
    const shopLike =
      /e-?commerce|retail|shop|store|marketplace/i.test(
        `${niche} ${input.industryCategory ?? ''} ${input.verticalPack?.category ?? ''}`,
      );
    // Always Title-Case the synthetic brand (avoid "marketing Studio").
    const nicheTitle = niche
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
    return `${nicheTitle} ${shopLike ? 'Store' : 'Studio'}`;
  }
  return 'Client Store';
}

/** @deprecated Use resolveClientBrandName */
export function resolveClientBrandTitle(input: {
  clientName?: string | null;
  companyName?: string | null;
  fallbackNiche?: string | null;
}): string {
  return resolveClientBrandName({
    clientName: input.clientName,
    companyName: input.companyName,
    industryCategory: input.fallbackNiche,
  });
}

export type SiteContentQuality = {
  ok: boolean;
  pageCount: number;
  minBodyChars: number;
  brandInHome: boolean;
  hasShopPage: boolean;
  omniChrome: boolean;
  thinPages: string[];
  awkwardEnglish: boolean;
};

const OMNI_CHROME_RE =
  /powered by Omni|Omni Group delivery|Omni Group package|Ask Omi|omnigrouptech\.com\/contact/i;
const AWKWARD_EN_RE = /Services\s*\([^)]+\)\s*services|Digital presence\s*[—-]/i;

/** Deterministic content gates for website packages (honest PASS, not template smoke). */
export function assessGeneratedSiteQuality(input: {
  pages: GeneratedSitePage[];
  brandName: string;
  deliverableId: string;
}): SiteContentQuality {
  const brand = input.brandName.trim();
  const pages = input.pages ?? [];
  const homeMin = input.deliverableId === 'landing' ? 480 : 400;
  const secondaryMin = 200;
  const thinPages = pages
    .filter((p) => {
      const isHome = p.kind === 'home' || p.slug === 'home';
      return (p.body?.trim().length ?? 0) < (isHome ? homeMin : secondaryMin);
    })
    .map((p) => p.slug);
  const home = pages.find((p) => p.kind === 'home' || p.slug === 'home');
  const joined = pages.map((p) => p.body).join('\n');
  const omniChrome = OMNI_CHROME_RE.test(joined);
  const awkwardEnglish = AWKWARD_EN_RE.test(joined);
  const brandInHome = Boolean(brand && home?.body && home.body.toLowerCase().includes(brand.toLowerCase()));
  const hasShopPage = pages.some((p) => p.slug === 'shop' || p.kind === 'shop');
  const needShop = input.deliverableId === 'website-ecommerce';
  const minPages =
    input.deliverableId === 'landing' ? 1 : input.deliverableId === 'website-ecommerce' ? 5 : 5;

  const ok =
    pages.length >= minPages &&
    thinPages.length === 0 &&
    brandInHome &&
    !omniChrome &&
    !awkwardEnglish &&
    (!needShop || hasShopPage);

  return {
    ok,
    pageCount: pages.length,
    minBodyChars: homeMin,
    brandInHome,
    hasShopPage,
    omniChrome,
    thinPages,
    awkwardEnglish,
  };
}

type NicheCopy = {
  services: string[];
  outcomes: string[];
  audience: string;
  proof: string;
  products: Array<{ name: string; description: string; priceEur: number }>;
};

function nicheCopyPack(niche: string, category?: string | null): NicheCopy {
  const key = (category ?? niche).toLowerCase().replace(/[\s-]+/g, '_');
  const packs: Record<string, NicheCopy> = {
    fitness: {
      services: [
        'Personal training programs with measurable milestones',
        'Group classes and hybrid online coaching',
        'Nutrition guidance and habit tracking',
        'Corporate wellness workshops',
      ],
      outcomes: ['visible progress', 'consistent training habits', 'coaching that fits your schedule'],
      audience: 'beginners, athletes, and busy professionals who want to train consistently',
      proof: 'Members see progress in the first 30 days — or we adjust the plan together.',
      products: [
        { name: 'Intro assessment', description: '60-minute movement screen + goal plan.', priceEur: 49 },
        { name: '4-week starter', description: 'Two sessions/week + habit checklist.', priceEur: 129 },
        { name: '8-week transform', description: 'Coaching, nutrition, and weekly check-ins.', priceEur: 249 },
        { name: 'Monthly membership', description: 'Unlimited class access + app tracking.', priceEur: 89 },
        { name: 'Online coaching', description: 'Remote programming with video form review.', priceEur: 119 },
        { name: 'Corporate wellness day', description: 'On-site workshop for teams (half day).', priceEur: 490 },
        { name: 'Nutrition block', description: 'Four-week meal framework with shopping lists.', priceEur: 99 },
        { name: 'Private PT package', description: '10 one-to-one sessions with progress report.', priceEur: 390 },
      ],
    },
    legal_services: {
      services: [
        'Contract drafting and review with plain-language summaries',
        'GDPR and compliance documentation packs',
        'Business formation and shareholder agreements',
        'Dispute triage and negotiation support',
      ],
      outcomes: ['fewer contract delays', 'audit-ready files', 'clear next steps'],
      audience: 'founders, SMEs, and teams that need reliable legal support without jargon',
      proof: 'Every engagement starts with a scoped brief and written timeline.',
      products: [
        { name: 'Contract review', description: 'Standard commercial agreement review (up to 15 pages).', priceEur: 199 },
        { name: 'Startup pack', description: 'NDA + service agreement + privacy notice.', priceEur: 490 },
        { name: 'GDPR starter', description: 'Processing register + policy templates.', priceEur: 390 },
        { name: 'Hourly counsel', description: 'Advisory block for ongoing questions.', priceEur: 149 },
        { name: 'Shareholder agreement', description: 'Founder agreement with vesting schedule.', priceEur: 790 },
        { name: 'Employment pack', description: 'Offer letter + contract + handbook basics.', priceEur: 349 },
        { name: 'Dispute triage', description: 'Written risk memo and recommended options.', priceEur: 299 },
        { name: 'Retainer (monthly)', description: 'Priority response and document queue.', priceEur: 590 },
      ],
    },
    legal: {
      services: [
        'Commercial contracts and negotiation support',
        'Compliance documentation for regulated work',
        'Fast matter intake with a written engagement letter',
        'Plain-language legal summaries for decision makers',
      ],
      outcomes: ['faster intake', 'cleaner documentation', 'lower review risk'],
      audience: 'businesses that need practical legal delivery, not theater',
      proof: 'Scoped engagements with clear deliverables and response SLAs.',
      products: [
        { name: 'Matter intake', description: 'Structured brief and conflict check.', priceEur: 99 },
        { name: 'Contract review', description: 'Commercial agreement markup + summary.', priceEur: 249 },
        { name: 'Compliance pack', description: 'Policy set tailored to your operations.', priceEur: 490 },
        { name: 'Advisory hour', description: 'Focused counsel on a defined question.', priceEur: 179 },
        { name: 'Template pack', description: 'Reusable NDA, MSA, and SOW templates.', priceEur: 320 },
        { name: 'Dispute memo', description: 'Options analysis with next-step plan.', priceEur: 390 },
        { name: 'Retainer light', description: 'Monthly document queue and Q&A.', priceEur: 690 },
        { name: 'Board briefing', description: 'One-page legal risk briefing for leadership.', priceEur: 220 },
      ],
    },
    ecommerce: {
      services: [
        'Curated catalog with clear EUR pricing',
        'Simple ordering with email confirmation',
        'Gift sets and wholesale orders on request',
        'Order support and returns help by email',
      ],
      outcomes: ['quick ordering', 'clear prices', 'reliable delivery'],
      audience: 'shoppers and trade buyers who want quality goods without the hassle',
      proof: 'Every order is confirmed by email with a reference you can quote if you need help.',
      products: [
        { name: 'Everyday essentials set', description: 'Curated daily-use goods ready to ship.', priceEur: 42 },
        { name: 'Signature product', description: 'Flagship SKU with care card included.', priceEur: 68 },
        { name: 'Home refill pack', description: 'Three-month supply of best movers.', priceEur: 96 },
        { name: 'Gift box', description: 'Presentation-ready selection for gifting.', priceEur: 79 },
        { name: 'Seasonal drop', description: 'Limited run with updated packaging.', priceEur: 54 },
        { name: 'Wholesale carton', description: 'Reseller case pack (12 units).', priceEur: 320 },
        { name: 'Care kit', description: 'Accessories and maintenance supplies.', priceEur: 36 },
        { name: 'Studio bundle', description: 'Multi-item set for professional buyers.', priceEur: 189 },
      ],
    },
    hospitality: {
      services: [
        'Seasonal menus and easy table reservations',
        'Event and private dining packages',
        'Group bookings with clear house rules',
        'Seasonal offers and special occasions',
      ],
      outcomes: ['easy reservations', 'clear menus and pricing', 'memorable occasions'],
      audience: 'guests, families, and teams looking for a place to eat, stay, or celebrate',
      proof: 'Offers, prices, and how to reserve are always stated upfront — no surprises on the bill.',
      products: [
        { name: 'Table for two', description: 'Standard dining reservation deposit.', priceEur: 40 },
        { name: 'Chef tasting', description: 'Five-course tasting menu for two.', priceEur: 129 },
        { name: 'Private dining', description: 'Private room package (up to 8 guests).', priceEur: 390 },
        { name: 'Weekend stay', description: 'Two-night stay with breakfast.', priceEur: 249 },
        { name: 'Event catering', description: 'Buffet package for 20 guests.', priceEur: 690 },
        { name: 'Wine pairing', description: 'Sommelier pairing add-on.', priceEur: 59 },
        { name: 'Brunch package', description: 'Weekend brunch for four.', priceEur: 99 },
        { name: 'Corporate lunch', description: 'Working lunch for 10 guests.', priceEur: 220 },
      ],
    },
    healthcare: {
      services: [
        'Initial consultations with a clear care plan',
        'Appointment requests answered within one business day',
        'Follow-up visits and telehealth sessions',
        'Aftercare guidance and answers to common questions',
      ],
      outcomes: ['clear care plans', 'short waiting times', 'follow-up you can rely on'],
      audience: 'patients and families who want calm, professional care',
      proof: 'Patients know what to expect before they book.',
      products: [
        { name: 'Initial consult', description: 'First visit assessment and care plan.', priceEur: 79 },
        { name: 'Follow-up visit', description: 'Progress review and adjustments.', priceEur: 59 },
        { name: 'Care package', description: 'Four-visit package with priority booking.', priceEur: 220 },
        { name: 'Telehealth session', description: 'Remote consult with written summary.', priceEur: 69 },
        { name: 'Diagnostics panel', description: 'Standard screening panel coordination.', priceEur: 149 },
        { name: 'Wellness plan', description: '8-week guided plan with check-ins.', priceEur: 290 },
        { name: 'Family package', description: 'Intake for up to three family members.', priceEur: 199 },
        { name: 'Corporate screening', description: 'On-site screening day for teams.', priceEur: 990 },
      ],
    },
    development_it: {
      services: [
        'Product discovery and technical scoping',
        'Web and API delivery with staged releases',
        'Integrations (CRM, payments, messaging)',
        'Maintenance retainers and incident response',
      ],
      outcomes: ['shipped increments', 'fewer integration surprises', 'documented handoff'],
      audience: 'operators who need working software, not slideware',
      proof: 'Every engagement ends with runnable delivery and a written runbook.',
      products: [
        { name: 'Discovery workshop', description: 'Half-day scope and architecture sketch.', priceEur: 490 },
        { name: 'Landing sprint', description: 'One-week marketing site delivery.', priceEur: 1290 },
        { name: 'Integration day', description: 'Single system integration + tests.', priceEur: 790 },
        { name: 'Bugfix block', description: '8-hour focused remediation block.', priceEur: 390 },
        { name: 'API starter', description: 'CRUD API with auth and docs.', priceEur: 1490 },
        { name: 'Retainer (monthly)', description: 'Ongoing fixes and small features.', priceEur: 990 },
        { name: 'Performance audit', description: 'Load and Core Web Vitals review.', priceEur: 590 },
        { name: 'Handoff pack', description: 'Runbook, credentials map, and training call.', priceEur: 320 },
      ],
    },
    marketing: {
      services: [
        'Positioning and offer messaging',
        'Landing pages and campaign assets',
        'Lead capture and CRM handoff',
        'Monthly performance reviews',
      ],
      outcomes: ['clearer messaging', 'qualified inquiries', 'repeatable campaigns'],
      audience: 'teams that need marketing that converts, not vanity metrics',
      proof: 'Every campaign has a defined CTA, tracking, and a weekly review loop.',
      products: [
        { name: 'Offer rewrite', description: 'Homepage and offer messaging pass.', priceEur: 390 },
        { name: 'Campaign pack', description: 'Landing + 5 creatives + tracking plan.', priceEur: 790 },
        { name: 'SEO sprint', description: 'Technical fixes + 10 page briefs.', priceEur: 690 },
        { name: 'Lead magnet', description: 'Guide + capture form + nurture emails.', priceEur: 490 },
        { name: 'Ads setup', description: 'Account structure and first campaigns.', priceEur: 590 },
        { name: 'Monthly retain', description: 'Content + reporting + iteration.', priceEur: 990 },
        { name: 'Brand kit', description: 'Voice, visuals, and usage rules.', priceEur: 450 },
        { name: 'Funnel audit', description: 'Conversion review with prioritized fixes.', priceEur: 320 },
      ],
    },
    construction: {
      services: [
        'Project scoping with clear milestones and site photos',
        'Estimate packages and change-order workflows',
        'Safety and compliance documentation packs',
        'Client update cadence during active builds',
      ],
      outcomes: ['fewer scope disputes', 'faster approvals', 'predictable handoffs'],
      audience: 'builders, contractors, and property owners who need clarity before work starts',
      proof: 'Every job starts with a written scope, timeline, and acceptance criteria.',
      products: [
        { name: 'Site walkthrough', description: 'On-site assessment with photo report.', priceEur: 149 },
        { name: 'Estimate package', description: 'Itemized quote with materials and labor.', priceEur: 290 },
        { name: 'Permit pack', description: 'Document checklist and filing support.', priceEur: 390 },
        { name: 'Renovation sprint', description: 'Focused one-week delivery block.', priceEur: 1490 },
        { name: 'Project retainer', description: 'Weekly updates and change-order control.', priceEur: 690 },
        { name: 'Safety briefing', description: 'Crew briefing pack for active sites.', priceEur: 180 },
        { name: 'Handoff walkthrough', description: 'Final inspection with punch list.', priceEur: 220 },
        { name: 'Maintenance plan', description: '12-month maintenance checklist.', priceEur: 320 },
      ],
    },
    finance: {
      services: [
        'Cash-flow and reporting clarity for operators',
        'Bookkeeping handoff with monthly close cadence',
        'Invoice and collections process design',
        'Board-ready financial summaries',
      ],
      outcomes: ['cleaner books', 'faster close', 'decision-ready numbers'],
      audience: 'founders and finance leads who need trustworthy numbers without the noise',
      proof: 'Reports arrive on a fixed cadence with explanations, not just exports.',
      products: [
        { name: 'Finance intake', description: 'Systems review and chart-of-accounts check.', priceEur: 190 },
        { name: 'Monthly close', description: 'Close package with variance notes.', priceEur: 490 },
        { name: 'Cash-flow map', description: '13-week cash forecast model.', priceEur: 390 },
        { name: 'Collections reset', description: 'Invoice and dunning workflow setup.', priceEur: 320 },
        { name: 'Board pack', description: 'One-page financial briefing for leadership.', priceEur: 290 },
        { name: 'Tax-ready folder', description: 'Year-end document organization.', priceEur: 450 },
        { name: 'Advisory hour', description: 'Focused session on a defined decision.', priceEur: 160 },
        { name: 'Retainer (monthly)', description: 'Ongoing bookkeeping support block.', priceEur: 890 },
      ],
    },
    education: {
      services: [
        'Programs with clear learning outcomes and schedules',
        'Simple enrollment and course inquiries',
        'Guidance for parents and students on policies and logistics',
        'Course catalog with transparent pricing',
      ],
      outcomes: ['clear learning outcomes', 'no surprises on schedules or fees', 'smooth enrollment'],
      audience: 'students, parents, and professionals who want structured, high-quality learning',
      proof: 'Outcomes, schedules, and fees are explained before you enroll.',
      products: [
        { name: 'Program consult', description: 'Outcome mapping for one course track.', priceEur: 120 },
        { name: 'Enrollment pack', description: 'Forms, FAQ, and confirmation emails.', priceEur: 390 },
        { name: 'Catalog rewrite', description: 'Course list with clear pricing tiers.', priceEur: 490 },
        { name: 'Open house kit', description: 'Landing + agenda + follow-up sequence.', priceEur: 320 },
        { name: 'Parent FAQ', description: 'Policy and logistics page set.', priceEur: 180 },
        { name: 'Cohort launch', description: 'Launch checklist for a new intake.', priceEur: 590 },
        { name: 'Tutor bundle', description: 'Profile pages for up to five instructors.', priceEur: 290 },
        { name: 'Monthly ops', description: 'Content and enrollment support retainer.', priceEur: 690 },
      ],
    },
    automotive: {
      services: [
        'Servicing and repairs with transparent pricing bands',
        'Easy booking and written estimates',
        'Fleet maintenance and warranty support',
        'Parts and accessories for common models',
      ],
      outcomes: ['clear estimates before work starts', 'on-time handovers', 'honest repair advice'],
      audience: 'drivers, families, and fleet operators who want their vehicles in safe hands',
      proof: 'You get a written estimate and our approval call before any extra work is done.',
      products: [
        { name: 'Diagnostic check', description: 'Standard inspection with written findings.', priceEur: 79 },
        { name: 'Oil + filter', description: 'Maintenance service with checklist.', priceEur: 89 },
        { name: 'Brake package', description: 'Front brake service estimate band.', priceEur: 249 },
        { name: 'Detailing day', description: 'Interior and exterior detail package.', priceEur: 190 },
        { name: 'Fleet inspection', description: 'Multi-vehicle inspection day.', priceEur: 690 },
        { name: 'Warranty review', description: 'Coverage summary and next steps.', priceEur: 120 },
        { name: 'Parts bundle', description: 'Common wear-item kit for one model.', priceEur: 160 },
        { name: 'Shop retainer', description: 'Priority booking block (monthly).', priceEur: 390 },
      ],
    },
    beauty: {
      services: [
        'Treatments with clear duration and pricing',
        'Packages for regular visits and special occasions',
        'Aftercare advice for every treatment',
        'Professional take-home products',
      ],
      outcomes: ['easy booking', 'clear package pricing', 'results that last'],
      audience: 'clients who want to look and feel their best with expert care',
      proof: 'Clients know what to book, what it costs, and how to prepare.',
      products: [
        { name: 'Signature cut', description: 'Cut and finish with consultation.', priceEur: 55 },
        { name: 'Color refresh', description: 'Root touch-up with aftercare kit.', priceEur: 95 },
        { name: 'Spa facial', description: '60-minute facial with skin plan.', priceEur: 79 },
        { name: 'Bridal trial', description: 'Trial look with photo notes.', priceEur: 120 },
        { name: 'Membership', description: 'Monthly services credit package.', priceEur: 149 },
        { name: 'Retail starter', description: 'Three take-home essentials.', priceEur: 68 },
        { name: 'Group package', description: 'Party booking for up to four guests.', priceEur: 290 },
        { name: 'Studio day', description: 'Private studio hire (half day).', priceEur: 390 },
      ],
    },
    agriculture: {
      services: [
        'Seasonal produce for households and trade buyers',
        'B2B ordering with fixed delivery windows',
        'Certified growing practices you can verify',
        'Wholesale inquiries and buyer samples',
      ],
      outcomes: ['fresh seasonal produce', 'reliable delivery windows', 'traceable provenance'],
      audience: 'households, restaurants, and retailers who care where their food comes from',
      proof: 'Buyers see what is in season, how to order, and delivery expectations upfront.',
      products: [
        { name: 'Seasonal box', description: 'Weekly produce box for households.', priceEur: 42 },
        { name: 'Wholesale crate', description: 'Trade crate for restaurants.', priceEur: 120 },
        { name: 'Soil consult', description: 'Field visit with written recommendations.', priceEur: 190 },
        { name: 'Sample pack', description: 'Buyer sample set with tasting notes.', priceEur: 65 },
        { name: 'Delivery route', description: 'Local delivery window (weekly).', priceEur: 35 },
        { name: 'Certification pack', description: 'Docs folder for retail onboarding.', priceEur: 220 },
        { name: 'Farm tour', description: 'Guided visit for partners or schools.', priceEur: 150 },
        { name: 'Season plan', description: 'Planting and sales calendar workshop.', priceEur: 390 },
      ],
    },
    home_services: {
      services: [
        'Job intake with photos and priority triage',
        'Fixed-scope packages for common repairs',
        'Recurring maintenance plans',
        'Before/after photos and a completion sign-off',
      ],
      outcomes: ['fast quotes', 'work done right the first time', 'clear arrival windows'],
      audience: 'homeowners and property managers who want reliable local service',
      proof: 'Every job has a written scope, arrival window, and completion checklist.',
      products: [
        { name: 'Diagnostic visit', description: 'On-site assessment with options.', priceEur: 69 },
        { name: 'Standard repair', description: 'Fixed-scope repair up to 2 hours.', priceEur: 149 },
        { name: 'Deep clean', description: 'Full-home clean package.', priceEur: 190 },
        { name: 'Seasonal tune-up', description: 'HVAC or appliance maintenance visit.', priceEur: 120 },
        { name: 'Emergency callout', description: 'Priority same-day response window.', priceEur: 220 },
        { name: 'Property plan', description: 'Monthly maintenance retainer.', priceEur: 290 },
        { name: 'Smart-home setup', description: 'Device install and handoff training.', priceEur: 180 },
        { name: 'Move-in checklist', description: 'Full property readiness walkthrough.', priceEur: 160 },
      ],
    },
  };

  const direct = packs[key];
  if (direct) return direct;

  for (const [k, v] of Object.entries(packs)) {
    if (key.includes(k) || niche.toLowerCase().includes(k.replace(/_/g, ' '))) return v;
  }

  const nicheLower = niche.toLowerCase();
  return {
    services: [
      `${niche} services scoped to your goals`,
      'A written plan agreed in the first week',
      'Regular check-ins with a single point of contact',
      'Ongoing support with response times agreed upfront',
    ],
    outcomes: ['faster decisions', 'fewer loose ends', 'work you can rely on'],
    audience: 'teams and organizations that want dependable help without the overhead',
    proof: 'Every engagement starts with a written brief, agreed milestones, and one accountable contact.',
    products: [
      { name: `${niche} consult`, description: `60-minute intake focused on ${nicheLower} priorities.`, priceEur: 79 },
      { name: `${niche} audit`, description: `Written review of current process and quick wins.`, priceEur: 190 },
      { name: 'Implementation sprint', description: 'One focused delivery week with acceptance criteria.', priceEur: 690 },
      { name: 'Playbook pack', description: 'SOPs and checklists your team can run without us.', priceEur: 249 },
      { name: 'Training session', description: 'Live team walkthrough with Q&A recording.', priceEur: 320 },
      { name: 'Monthly ops block', description: 'Retainer hours for iteration and support.', priceEur: 390 },
      { name: 'On-site day', description: 'Hands-on configuration and staff enablement.', priceEur: 590 },
      { name: 'Handoff kit', description: 'Credentials map, runbook, and go-live checklist.', priceEur: 180 },
    ],
  };
}

function shopPageBody(brand: string, niche: string, copy: NicheCopy): string {
  return [
    `# Shop — ${brand}`,
    '',
    `Browse ${niche.toLowerCase()} offers from ${brand}. Prices are in EUR. Add items to your cart and place an order — you pay by bank transfer using the payment reference shown with your order.`,
    '',
    '## Featured offers',
    ...copy.products.slice(0, 4).map((p) => `- **${p.name}** (EUR ${p.priceEur}) — ${p.description}`),
    '',
    '## How ordering works',
    '1. Choose quantities on this page',
    '2. Enter your name and email',
    '3. Place the order and complete payment with the reference you receive',
    '',
    `Questions about an order? Contact ${brand} and quote your payment reference — we reply within one business day.`,
  ].join('\n');
}

function landingHomeBody(
  brand: string,
  niche: string,
  copy: NicheCopy,
  prop: string,
): string {
  return [
    `# ${brand}`,
    '',
    prop,
    '',
    `## Why ${brand}`,
    `We specialize in ${niche.toLowerCase()} for ${copy.audience}. ${copy.proof}`,
    '',
    '## Services',
    ...copy.services.map((s) => `- ${s}`),
    '',
    '## What clients can expect',
    ...copy.outcomes.map((o) => `- ${o.charAt(0).toUpperCase() + o.slice(1)}`),
    '',
    '## How we work',
    '- A short conversation to understand what you need',
    '- A written quote and timeline before any paid work',
    '- One point of contact from the first call to the finished work',
    '',
    '## Our commitment',
    `Clear communication, honest timelines, and no surprise charges. Ask us for references from clients with similar ${niche.toLowerCase()} needs.`,
    '',
    '## Next step',
    `Get in touch with ${brand} to book an intro call or ask a question. We reply within one business day.`,
  ].join('\n');
}

function fallbackPages(
  brandName: string,
  clientName: string,
  pageCount: number,
  niche: string,
  category?: string | null,
  opts?: { includeShop?: boolean },
): GeneratedSitePage[] {
  const copy = nicheCopyPack(niche, category);
  const brand = brandName.trim() || clientName;
  const nicheLower = niche.toLowerCase();
  // verticalPack.valueProp is our own sales pitch for the niche, never the buyer's voice.
  const prop = `${brand} — ${nicheLower} you can rely on. Expect ${copy.outcomes.slice(0, 2).join(' and ')}.`;
  const teamName = /^the\s/i.test(brand) ? brand : `The ${brand}`;
  const outcomesTitle = copy.outcomes.map((o) => o.charAt(0).toUpperCase() + o.slice(1));

  const bodies: Record<string, string> = {
    home:
      pageCount <= 1
        ? landingHomeBody(brand, niche, copy, prop)
        : [
            `# ${brand}`,
            '',
            prop,
            '',
            `We specialize in ${nicheLower} for ${copy.audience}. Clear advice, transparent EUR pricing, and one point of contact from the first conversation. ${copy.proof}`,
            '',
            '## What you can expect',
            ...(opts?.includeShop
              ? [
                  '- Clear EUR prices on every product',
                  `- Outcomes that matter: ${outcomesTitle.join(', ')}`,
                  '- An email confirmation for every order',
                  `- A range chosen for ${nicheLower} buyers, not a one-size-fits-all catalog`,
                  '',
                  '## How it works',
                  '1. Browse the shop and choose what you need',
                  '2. Place your order — we confirm it by email',
                  '3. We prepare and dispatch your order and keep you updated',
                  '',
                  '## Next step',
                  `Visit the shop or send a question to ${brand} — we respond within one business day.`,
                ]
              : [
                  '- A clear plan and price agreed before work starts',
                  `- Outcomes that matter: ${outcomesTitle.join(', ')}`,
                  '- One named contact who knows your situation',
                  `- Service tailored to your ${nicheLower} needs, not a one-size-fits-all package`,
                  '',
                  '## How it works',
                  `1. Get in touch — tell us what you need in ${nicheLower}`,
                  '2. Plan — we agree scope, timeline, and price in writing',
                  '3. Delivery — we do the work and keep you updated at every step',
                  '',
                  '## Next step',
                  `Book an intro call or send a short message to ${brand} — we respond within one business day.`,
                ]),
          ].join('\n'),
    services: [
      `# Our ${niche} services`,
      '',
      `${brand} offers practical ${nicheLower} services for ${copy.audience}. What we typically help with:`,
      '',
      ...copy.services.map((s) => `- ${s}`),
      '',
      'Not sure which service fits? Get in touch and we will recommend a sensible starting point — no obligation.',
    ].join('\n'),
    about: [
      `# About ${brand}`,
      '',
      `At ${brand}, we focus on ${nicheLower} for ${copy.audience}.`,
      '',
      'Our approach is simple: listen first, agree a clear plan, keep you updated, and follow through on what we promise.',
      '',
      'We avoid one-size-fits-all answers — every client gets advice and service matched to their situation, with a clear next step at every stage.',
      '',
      copy.proof,
    ].join('\n'),
    pricing: [
      `# Pricing`,
      '',
      'Transparent packages — customize as needed:',
      '',
      `- **Starter** — a focused first step for a single priority (from EUR ${copy.products[0]?.priceEur ?? 99})`,
      `- **Growth** — a multi-week program with regular check-ins (from EUR ${copy.products[2]?.priceEur ?? 249})`,
      `- **Partner** — ongoing support with priority response (from EUR ${copy.products[5]?.priceEur ?? 299})`,
      '',
      'Final prices are confirmed in writing before we start. No surprise charges without your approval.',
    ].join('\n'),
    portfolio: [
      `# Our work`,
      '',
      `${brand} focuses on practical ${nicheLower} results for ${copy.audience}.`,
      '',
      '## How a typical engagement runs',
      '- A short discovery conversation about your goals',
      '- A written plan with timeline and price',
      '- Regular updates until the work is done, then a review together',
      '',
      '## Results clients look for',
      ...outcomesTitle.map((o) => `- ${o}`),
      '',
      'Ask us for examples relevant to your situation — we share anonymized case notes on request.',
    ].join('\n'),
    faq: [
      `# FAQ`,
      '',
      '**How fast can we start?** Usually within a few business days once we have agreed the plan.',
      '',
      '**What do you need from us?** A short description of what you need, your timeline, and the best way to reach you.',
      '',
      `**What do you specialize in?** ${brand} focuses on ${nicheLower}. If your request is outside that, we will tell you upfront and suggest who can help.`,
      '',
      opts?.includeShop
        ? '**How do I pay for a shop order?** By bank transfer, using the payment reference shown when you place your order. Prices are in EUR.'
        : '**How is pricing agreed?** You receive a written quote in EUR before any paid work starts — no hidden fees.',
    ].join('\n'),
    testimonials: [
      `# Client feedback`,
      '',
      `${brand} works with ${copy.audience}. We would rather earn feedback than publish slogans, so this page explains what working with us looks like and how to hear from clients directly.`,
      '',
      '## What clients can expect',
      '- A clear plan and timeline before work starts',
      '- One named contact who answers your questions',
      '- Regular, honest progress updates',
      '',
      '## Ask for a reference',
      `Would you like to speak with a client who had a similar ${nicheLower} need? Ask us when you get in touch and we will arrange an introduction, with their permission.`,
      '',
      '## Share your feedback',
      'Already working with us? Tell us what went well and what we could do better — we read every message.',
    ].join('\n'),
    blog: [
      `# Insights`,
      '',
      `## Choosing the right ${nicheLower} partner: five questions to ask`,
      'Ask about scope, timelines, who your day-to-day contact will be, how pricing works, and what happens if plans change.',
      '',
      `## Getting started with ${nicheLower}: a simple checklist`,
      'Clear goals, a realistic timeline, an agreed budget, and one decision-maker — everything else can be worked out together.',
      '',
      '## How we keep work on track',
      'Short check-ins, written updates, and a clear owner for every task mean fewer surprises for you.',
    ].join('\n'),
    team: [
      `# Team`,
      '',
      `${teamName} team brings together ${nicheLower} specialists for planning, day-to-day work, and ongoing support.`,
      '',
      'You always have one accountable contact. Specialists join when the work needs them — not as a committee.',
      '',
      'Ask who your named contact will be on your first call so you know who is looking after you day to day.',
    ].join('\n'),
    contact: [
      `# Contact ${brand}`,
      '',
      `Tell ${brand} what you need and the ${nicheLower} outcome you want in the next 30–60 days.`,
      '',
      '- Response within one business day',
      '- A written quote before any paid work',
      '- A friendly, no-obligation first conversation',
      '',
      'Prefer email or a short call — whichever is faster for you. Share your goals, your timeline, and the best way to reach you.',
    ].join('\n'),
    shop: shopPageBody(brand, niche, copy),
  };

  let blueprint =
    pageCount <= 1
      ? [{ slug: 'home', title: 'Home', kind: 'home' }]
      : pageCount <= 3
        ? BUSINESS_PAGE_BLUEPRINT.filter((p) => ['home', 'services', 'contact'].includes(p.slug))
        : BUSINESS_PAGE_BLUEPRINT.slice(0, Math.min(pageCount, BUSINESS_PAGE_BLUEPRINT.length));

  if (opts?.includeShop && !blueprint.some((p) => p.slug === 'shop')) {
    // Keep Shop early in the nav (right after Home) for storefront UX.
    const home = blueprint[0];
    const rest = blueprint.slice(1);
    blueprint = [
      ...(home ? [home] : []),
      { slug: 'shop', title: 'Shop', kind: 'shop' },
      ...rest.slice(0, Math.max(0, (home ? 6 : 7) - 1)),
    ];
  }

  return blueprint.map((p) => ({
    ...p,
    title: p.kind === 'home' ? brand : p.title,
    body: bodies[p.kind] ?? `${p.title} for ${brand} in ${niche}. ${prop}`,
  }));
}

function parsePagesJson(raw: string, expectedMin: number): GeneratedSitePage[] | null {
  try {
    const parsed = JSON.parse(raw) as { pages?: GeneratedSitePage[] };
    if (!Array.isArray(parsed.pages) || parsed.pages.length < expectedMin) return null;
    const valid = parsed.pages.every(
      (p) => typeof p.slug === 'string' && typeof p.title === 'string' && typeof p.body === 'string',
    );
    if (!valid) return null;
    return parsed.pages.map((p) => ({
      slug: p.slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-'),
      title: p.title.trim(),
      kind: (p.kind ?? p.slug).trim(),
      body: p.body.trim(),
    }));
  } catch {
    return null;
  }
}

export class DeliverableContentGeneratorService {
  async generateWebsitePages(input: {
    deliverableId: string;
    title: string;
    clientName: string;
    industryCategory?: string | null;
    deliverableDescription?: string;
    verticalPack?: VerticalDeliveryPack;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<GeneratedSitePage[]> {
    const deliverable = getDeliverable(input.deliverableId);
    const pageCount =
      input.deliverableId === 'landing'
        ? 1
        : input.deliverableId === 'website-ecommerce'
          ? 8
          : 10;

    const ai = getAiClient();
    const niche = englishNicheLabel({
      verticalPack: input.verticalPack,
      industryCategory: input.industryCategory,
    });
    const brandName = resolveClientBrandName({
      clientName: input.clientName,
      title: input.title,
      industryCategory: input.industryCategory,
      verticalPack: input.verticalPack,
    });
    const keywords = input.verticalPack?.keywords ?? [];
    const category = input.verticalPack?.category ?? input.industryCategory ?? null;

    const copy = nicheCopyPack(niche, category);
    const ensureShopPage = (pages: GeneratedSitePage[]): GeneratedSitePage[] => {
      if (input.deliverableId !== 'website-ecommerce') return pages;
      if (pages.some((p) => p.slug === 'shop' || p.kind === 'shop')) return pages;
      return [
        ...pages.slice(0, 1),
        {
          slug: 'shop',
          title: 'Shop',
          kind: 'shop',
          body: shopPageBody(brandName, niche, copy),
        },
        ...pages.slice(1),
      ];
    };

    const fallback = () =>
      ensureShopPage(
        fallbackPages(
          brandName,
          brandName,
          pageCount,
          niche,
          category,
          { includeShop: input.deliverableId === 'website-ecommerce' },
        ),
      );
    const orderIdentity = input.generationHints?.orderIdentity;

    if (!ai.isConfigured()) {
      return scrubOrderDataFromPages(fallback(), orderIdentity);
    }

    const blueprint =
      pageCount === 1
        ? [{ slug: 'home', title: 'Home', kind: 'home' }]
        : input.deliverableId === 'website-ecommerce'
          ? [
              ...BUSINESS_PAGE_BLUEPRINT.slice(0, Math.max(1, pageCount - 1)),
              { slug: 'shop', title: 'Shop', kind: 'shop' },
            ]
          : BUSINESS_PAGE_BLUEPRINT.slice(0, pageCount);

    const userPayload = mergeHintsIntoPayload(
      {
        businessName: brandName,
        clientName: input.clientName,
        industry: niche,
        package: deliverable?.name ?? input.deliverableId,
        requiredPages: blueprint,
        qualityGates: input.verticalPack?.qualityGates ?? [],
      },
      input.generationHints,
    );
    // Generic hints ask for the order ref in every section — wrong for a public site.
    delete userPayload.orderIdentity;
    if (userPayload.orderMustBeUnique) {
      userPayload.instruction =
        `Write copy unique to ${brandName} — offers, examples, and CTAs must not be interchangeable with another ${niche} business. ` +
        'Never print order numbers, payment ids, invoices, or delivery details: this is a public website for its customers.';
    }

    try {
      const chat = await ai.chatCompletions({
        maxTokens: 6000,
        temperature: orderIdentity ? 0.7 : 0.45,
        messages: [
          {
            role: 'system',
            content: `You are a senior agency copywriter for premium client websites.
Reply with JSON only: {"pages":[{"slug":"...","title":"...","kind":"...","body":"..."}]}
Rules:
- Brand name is "${brandName}" (client brand). Never use package SKU names as the site title.
- Niche: ${niche}. Write natural English — no Serbian labels in parentheses.
- Each body: 3–5 short paragraphs or markdown sections with headings and bullets.
- Include niche-specific services, social proof tone, clear CTAs, SEO-friendly phrasing.
- Keywords (use naturally): ${keywords.slice(0, 8).join(', ') || niche}.
- No lorem ipsum. No "Digital presence —". No Omni Group marketing speak on client pages.
- VOICE: write as ${brandName} speaking to its own customers about its own ${niche} services. Never mention website delivery, live URLs, handoff packs, templates, invoices or payments for the site build, order numbers, or the agency that built the site.
- HONESTY: do not invent testimonials, reviews, quotes, client names, awards, or statistics. A testimonials page should invite visitors to ask for references instead.
- Match EUR ${deliverable?.anchorEur ?? 2000}+ premium positioning.
- UNIQUENESS: write as if only ${brandName} will publish this site — examples, offers, and CTAs must not be interchangeable with another ${niche} competitor.`,
          },
          {
            role: 'user',
            content: JSON.stringify(userPayload),
          },
        ],
      });

      if (chat?.content) {
        const fromAi = parsePagesJson(chat.content, Math.min(1, pageCount));
        if (fromAi) {
          const pages = scrubOrderDataFromPages(ensureShopPage(fromAi), orderIdentity);
          const quality = assessGeneratedSiteQuality({
            pages,
            brandName,
            deliverableId: input.deliverableId,
          });
          if (quality.ok) return pages;
          logger.warn('AI website pages failed quality gate — using template fallback', {
            thinPages: quality.thinPages,
            brandInHome: quality.brandInHome,
            omniChrome: quality.omniChrome,
            awkwardEnglish: quality.awkwardEnglish,
          });
        }
      }
    } catch (err) {
      logger.warn('AI website page generation failed — using template fallback', {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    return scrubOrderDataFromPages(fallback(), orderIdentity);
  }

  async generateProjectBrief(input: {
    deliverableId: string;
    clientName: string;
    industryCategory?: string | null;
    verticalPack?: VerticalDeliveryPack;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<string> {
    const deliverable = getDeliverable(input.deliverableId);
    const niche = englishNicheLabel({
      verticalPack: input.verticalPack,
      industryCategory: input.industryCategory,
    });
    const base = deliverable?.description ?? input.deliverableId;
    const ai = getAiClient();
    if (!ai.isConfigured()) {
      return `${base} for ${input.clientName} (${niche}): scoped digital delivery with live site, documentation, and invoice trail.`;
    }

    try {
      const chat = await ai.chatCompletions({
        maxTokens: 800,
        temperature: 0.5,
        messages: [
          {
            role: 'system',
            content:
              'Write a concise English delivery brief (3–6 sentences) for an automated fulfillment system. Name the client brand and niche. No fluff.',
          },
          {
            role: 'user',
            content: JSON.stringify(
              mergeHintsIntoPayload(
                {
                  deliverable: deliverable?.name ?? input.deliverableId,
                  description: base,
                  clientName: input.clientName,
                  industry: niche,
                },
                input.generationHints,
              ),
            ),
          },
        ],
      });
      if (chat?.content?.trim()) return chat.content.trim();
    } catch {
      /* fallback below */
    }
    return `${base} for ${input.clientName} (${niche}): scoped digital delivery with live site, documentation, and invoice trail.`;
  }

  generateEcommerceCatalog(input: {
    clientName: string;
    industryCategory?: string | null;
    verticalPack?: VerticalDeliveryPack;
  }): Array<{
    id: string;
    name: string;
    description: string;
    priceEur: number;
    sku: string;
    stockQty: number;
  }> {
    const niche = englishNicheLabel({
      verticalPack: input.verticalPack,
      industryCategory: input.industryCategory,
    });
    const brand = resolveClientBrandName({
      clientName: input.clientName,
      industryCategory: input.industryCategory,
      verticalPack: input.verticalPack,
    });
    const category = input.verticalPack?.category ?? input.industryCategory ?? null;
    const copy = nicheCopyPack(niche, category);
    const prefix = niche
      .replace(/[^a-zA-Z0-9]+/g, '')
      .slice(0, 4)
      .toUpperCase() || 'PROD';

    return copy.products.slice(0, 8).map((p, i) => ({
      id: `sku-${i + 1}`,
      sku: `${prefix}-${1000 + i}`,
      name: p.name,
      description: `${p.description} Sold by ${brand}.`,
      priceEur: p.priceEur,
      // Simple per-SKU inventory — decremented when buyers place orders.
      stockQty: 20 + i * 5,
    }));
  }
}
