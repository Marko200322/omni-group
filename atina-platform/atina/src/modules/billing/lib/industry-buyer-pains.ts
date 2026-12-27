/**
 * What each industry pays to fix (new customers, reviews, enquiries, follow-up, compliance),
 * and which packages genuinely address each problem. Feeds "Problems this package addresses",
 * checkout/quote context, and the package × industry matrix.
 *
 * Rules: no statistics, no promises of live sending (email/SMS/review requests/lead harvest
 * need client keys), no booking or phone answering — we do not deliver them. Accessibility problems
 * live only in industryAccessibilityPains (answered by the accessibility audit alone).
 * Keep in sync with apps/omnigroup-web/src/lib/industry-pains.json (texts only).
 */
import { isComboPartBaseId } from './custom-combo-checkout';

export type IndustryBuyerPain = {
  text: string;
  /** Base package ids that deliver something that fixes this problem. */
  packages: readonly string[];
};

const PRESENCE = ['landing', 'website-business', 'bundle-portal-presence', 'bundle-sales-launch', 'website-subscription'] as const;
const SITE = ['website-business', 'website-subscription'] as const;
const SEARCH = ['seo-audit'] as const;
const REVIEWS = ['reputation-management'] as const;
const FOLLOW_UP = ['email-marketing', 'setup-full', 'vertical-package'] as const;
const RETENTION = ['email-marketing'] as const;
const CLOSING = ['sales-enablement', 'bundle-sales-launch', 'email-marketing'] as const;
const PIPELINE = ['lead-gen-retainer', 'sales-enablement'] as const;
const QUESTIONS = ['ai-support-retainer'] as const;
const SHOP = ['website-ecommerce'] as const;
const CLIENT_INTAKE = ['setup-quick', 'workflow-design', 'vertical-package'] as const;
const SECURITY_REVIEW = ['audit', 'bundle-ops-clarity'] as const;
const PROCESS = ['workflow-design', 'bundle-ops-clarity'] as const;
const RESALE = ['white-label-setup'] as const;
/** Only local-search, Google profile and Google review problems of businesses that serve a local area. */
const LOCAL_GROWTH = ['local-growth', 'local-growth-plus'] as const;

function pain(text: string, ...groups: ReadonlyArray<readonly string[]>): IndustryBuyerPain {
  return { text, packages: [...new Set(groups.flat())] };
}

const LEGAL: IndustryBuyerPain[] = [
  pain(
    'New enquiries wait hours for a first reply and hire the firm that answers first',
    FOLLOW_UP,
  ),
  pain('People searching for a lawyer nearby find competing firms first', SEARCH, SITE, LOCAL_GROWTH),
  pain('Too few client reviews to win trust against nearby firms', REVIEWS, LOCAL_GROWTH),
  pain(
    'The website does not explain practice areas, fees or next steps, so visitors leave',
    PRESENCE,
  ),
  pain('Consultations that do not sign are never followed up', CLOSING),
];

const REAL_ESTATE: IndustryBuyerPain[] = [
  pain('Buyer and seller leads go cold before an agent replies', FOLLOW_UP),
  pain('Listings and leads depend on property portals that own the relationship', PRESENCE),
  pain('Fewer reviews than other agencies in the area', REVIEWS, LOCAL_GROWTH),
  pain('The agency does not show up when owners search to sell locally', SEARCH, LOCAL_GROWTH),
  pain('Valuation requests are not followed up', CLOSING),
];

export const GENERIC_BUYER_PAINS: IndustryBuyerPain[] = [
  pain('New customers cannot find the business when they search online', SEARCH, SITE),
  pain(
    'The website does not explain services and prices or make it easy to get in touch',
    PRESENCE,
  ),
  pain('Enquiries that do not buy straight away are never followed up', FOLLOW_UP),
  pain('Too few recent reviews to win trust against competitors', REVIEWS),
  pain('Customers ask the same questions by phone and email every day', QUESTIONS),
  pain('New business depends on referrals, with no steady pipeline', PIPELINE),
];

export const INDUSTRY_BUYER_PAINS: Record<string, IndustryBuyerPain[]> = {
  // —— Launch priority ——
  home_services: [
    pain('Customers who cannot reach you by phone have nowhere online to request a quote', PRESENCE),
    pain('Fewer recent Google reviews than competitors, so searchers call them first', REVIEWS, LOCAL_GROWTH),
    pain('Competitors show up first in local Google results', SEARCH, LOCAL_GROWTH),
    pain('Quotes are sent but never followed up, so the job goes to whoever calls back', CLOSING, FOLLOW_UP),
    pain('Paying lead marketplaces for enquiries that could come directly', SITE, SEARCH),
    pain('Your Google Business Profile shows outdated hours, photos or services', REVIEWS, LOCAL_GROWTH),
  ],
  construction: [
    pain('Clients cannot find your past projects, services and service area online', PRESENCE),
    pain('Fewer reviews than other contractors in the area', REVIEWS, LOCAL_GROWTH),
    pain('Quotes go out and are never followed up', CLOSING, FOLLOW_UP),
    pain('Competitors appear first in local search', SEARCH, LOCAL_GROWTH),
    pain('Paying lead platforms for jobs that could come directly', SITE, SEARCH),
  ],
  healthcare: [
    pain('New patients choose practices with more and better Google reviews', REVIEWS, LOCAL_GROWTH),
    pain('The practice does not appear when nearby patients search for a treatment', SEARCH, SITE, LOCAL_GROWTH),
    pain(
      'Patients cannot find treatments, prices or how to get in touch on the website',
      PRESENCE,
    ),
    pain('Missed appointments leave empty slots because reminders are not sent', RETENTION),
    pain('Patients who enquire but do not book are never followed up', FOLLOW_UP),
    pain(
      'Reception answers the same questions about prices, insurance and opening hours all day',
      QUESTIONS,
    ),
  ],
  legal: LEGAL,
  legal_services: LEGAL,
  finance_accounting: [
    pain(
      'Owners facing Making Tax Digital or e-invoicing look for an accountant and find competitors first',
      SEARCH,
      PRESENCE,
    ),
    pain('Collecting records from clients before each deadline means chasing by email and phone', CLIENT_INTAKE),
    pain('Every deadline brings the same client questions again', QUESTIONS, RETENTION),
    pain('The website does not say which services, software and fixed fees you offer', PRESENCE),
    pain('Fewer client reviews than other firms, so new businesses pick them', REVIEWS),
  ],
  finance: [
    pain('Prospects cannot see what you advise on or what it costs before calling', PRESENCE),
    pain('Few new prospects find the firm online; growth depends on referrals', SEARCH, PIPELINE),
    pain('Prospects who ask for advice are not followed up consistently', FOLLOW_UP, CLOSING),
    pain('Little public proof of trust: few reviews or testimonials', REVIEWS),
    pain('Onboarding new clients drags on while documents arrive by email', CLIENT_INTAKE),
  ],
  ecommerce: [
    pain('Shoppers abandon carts and are never reminded', RETENTION),
    pain('Product pages load slowly on mobile and lose shoppers', SEARCH),
    pain('Products rank below competitors in Google', SEARCH),
    pain('One-time buyers never come back because there are no post-purchase emails', RETENTION),
    pain('Selling only on marketplaces, paying fees on every order with no store of your own', SHOP),
    pain('Customers email the same questions about shipping and returns', QUESTIONS),
  ],
  beauty: [
    pain('Booking platforms take a commission on clients who could find you directly', PRESENCE),
    pain('No-shows and last-minute cancellations leave empty chairs', RETENTION),
    pain('Clients do not rebook, so the diary depends on new walk-ins', RETENTION),
    pain('Fewer Google reviews than the salon down the street', REVIEWS, LOCAL_GROWTH),
    pain('The salon does not show up in "near me" searches', SEARCH, LOCAL_GROWTH),
    pain('Instagram followers have no page with services, prices and contact details', PRESENCE),
  ],
  development_it: [
    pain('Cannot take on more client websites or SEO audits without hiring', RESALE),
    pain('New clients depend on referrals and marketplaces', PIPELINE),
    pain('Proposals go out without case studies and stall', CLOSING),
    pain('The website does not show past work or the services you sell', PRESENCE),
    pain('Prospects ask about security practices and there is no written review to share', SECURITY_REVIEW),
  ],
  marketing: [
    pain('Cannot add websites, landing pages or SEO audits to the offer without hiring', RESALE),
    pain('New clients depend on referrals, with no steady pipeline', PIPELINE),
    pain('Leads from campaign spikes are not followed up in time', FOLLOW_UP),
    pain("The agency's own site does not rank for the services it sells", SEARCH, SITE),
    pain('Pitches lack a clear offer and case studies, so deals stall', CLOSING),
  ],

  // —— Freelance platform categories ——
  admin_support: [
    pain('Winning clients depends on marketplaces that undercut on price', PRESENCE),
    pain('Prospects who ask for a quote are not followed up', CLOSING),
    pain('Few public reviews or testimonials to show new clients', REVIEWS),
    pain('New clients come only from referrals, with no steady pipeline', PIPELINE),
  ],
  ai_data: [
    pain('Buyers cannot see proof of results: case studies, demos and references', SITE, CLOSING),
    pain('Pipeline depends on referrals and a few large clients', PIPELINE),
    pain('Demos impress but deals stall without a clear proposal and follow-up', CLOSING),
    pain('Prospects ask about data security and there is no written review to share', SECURITY_REVIEW),
    pain('Specialist services do not show up when buyers search', SEARCH),
  ],
  audio_music: [
    pain('Artists and brands cannot hear your work or see rates in one place', PRESENCE),
    pain('Bookings come only through word of mouth', SEARCH),
    pain('Session enquiries are not followed up', RETENTION),
    pain('Few public reviews from clients', REVIEWS),
    pain('Rates and packages are explained over and over in messages', QUESTIONS),
  ],
  business_consulting: [
    pain('Prospects cannot see your expertise and results before the first call', PRESENCE),
    pain('New work depends on a few referral relationships', PIPELINE),
    pain('Proposals go out and stall without structured follow-up', CLOSING),
    pain('Your expertise does not show up when buyers search for the problem you solve', SEARCH),
    pain('Few published client testimonials or reviews', REVIEWS),
  ],
  community_moderation: [
    pain('Platforms and brands do not find your moderation service', PRESENCE, SEARCH),
    pain('Proposals lack clear coverage, response times and pricing', CLOSING),
    pain('Contracts depend on one or two clients', PIPELINE),
    pain("Clients' members wait too long for answers to routine questions", QUESTIONS),
    pain('Few public references or reviews', REVIEWS),
  ],
  creator_services: [
    pain('Brands cannot find a media kit with audience, rates and past work', PRESENCE),
    pain('Sponsorship enquiries are answered late and go cold', CLOSING),
    pain('Income depends on platform reach, with no email list of your own', RETENTION),
    pain('Few public testimonials from brands', REVIEWS),
  ],
  customer_service: [
    pain('Buyers cannot see coverage, languages and service levels on your site', PRESENCE),
    pain('New contracts come from a few referrals and tenders', PIPELINE),
    pain('Proposals stall without a clear demo and follow-up', CLOSING),
    pain("Clients' customers repeat questions a knowledge base could answer", QUESTIONS),
    pain('Few public client references or reviews', REVIEWS),
  ],
  design_creative: [
    pain('Prospects cannot see a portfolio, services and prices in one place', PRESENCE),
    pain('Work comes mainly through marketplaces that compete on price', SEARCH, PIPELINE),
    pain('Proposals are sent and never followed up', CLOSING),
    pain('Few public reviews from past clients', REVIEWS),
    pain('The same questions about process and pricing arrive by email every week', QUESTIONS),
  ],
  education_training: [
    pain('Course enquiries do not turn into enrolments', CLOSING),
    pain('No clear page explaining the course, outcomes and price', PRESENCE),
    pain('Courses do not show up when learners search for the topic', SEARCH),
    pain('Few reviews from past learners', REVIEWS),
    pain('Learners ask the same questions about dates, access and payment', QUESTIONS),
  ],
  engineering_architecture: [
    pain('Clients cannot see a portfolio of completed projects', PRESENCE),
    pain('Work depends on repeat clients and tenders, with few new enquiries', SEARCH, PIPELINE),
    pain('Proposals and fee quotes are not followed up', CLOSING),
    pain('Few public reviews or client references', REVIEWS),
  ],
  engineering_science: [
    pain('Industrial clients cannot see your capabilities, methods and past results', PRESENCE),
    pain('New projects depend on conferences and personal contacts', PIPELINE, SEARCH),
    pain('Proposals stall without a clear scope and follow-up', CLOSING),
    pain('Clients ask about data handling and security and there is no written review', SECURITY_REVIEW),
  ],
  hr_recruiting: [
    pain('Hiring companies do not find the agency when they search', SEARCH, SITE),
    pain('Client pipeline depends on a few accounts', PIPELINE),
    pain('Candidates and clients wait too long for replies and go elsewhere', FOLLOW_UP),
    pain('Few reviews from candidates and clients', REVIEWS),
    pain('Pitches to hiring managers lack proof of placements', CLOSING),
  ],
  localization: [
    pain('Companies looking for translation do not find you, so marketplaces set the price', SEARCH, SITE),
    pain('The site does not show languages, specialisms and turnaround', PRESENCE),
    pain('Quote requests are not followed up', CLOSING),
    pain('Few client reviews or references', REVIEWS),
    pain('New business clients come only from referrals', PIPELINE),
  ],
  photography: [
    pain('Clients cannot see portfolio, packages and prices in one place', PRESENCE),
    pain('You do not show up in local searches for a photographer', SEARCH, LOCAL_GROWTH),
    pain('Date enquiries are not followed up and book someone else', CLOSING),
    pain('Fewer reviews than other photographers nearby', REVIEWS, LOCAL_GROWTH),
    pain('The same questions about packages and availability arrive every day', QUESTIONS),
  ],
  product_project_management: [
    pain('Clients cannot see what you deliver or results from past projects', PRESENCE),
    pain('New engagements depend on referrals', PIPELINE),
    pain('Proposals stall without follow-up', CLOSING),
    pain('Few public client references', REVIEWS),
    pain('Clients expect documented processes and a rollout plan from day one', PROCESS),
  ],
  real_estate_services: REAL_ESTATE,
  sales: [
    pain('Deals die after the demo without structured follow-up', CLOSING),
    pain('Pipeline is thin and depends on a few referral sources', PIPELINE),
    pain('Reps pitch differently and close rates vary', ['sales-enablement']),
    pain('Prospects cannot find a clear offer or proof of results online', PRESENCE),
    pain('Leads are logged late or not at all, so follow-ups are missed', ['setup-full', 'vertical-package']),
  ],
  video_animation: [
    pain('Brands cannot see a showreel, packages and prices', PRESENCE),
    pain('Work comes through marketplaces that compete on price', SEARCH, PIPELINE),
    pain('Quote requests are not followed up', CLOSING),
    pain('Few reviews or testimonials from clients', REVIEWS),
  ],
  web3: [
    pain('Partners ask about security practices and there is no written review to share', SECURITY_REVIEW),
    pain('The project site does not explain the product clearly', PRESENCE),
    pain('The community asks the same questions in every channel', QUESTIONS),
    pain('Partnerships stall without a clear pitch', CLOSING),
  ],
  writing_translation: [
    pain('Clients cannot see samples, specialisms and rates', PRESENCE),
    pain('Work depends on marketplaces that set the price', SEARCH, PIPELINE),
    pain('Quote requests go cold without follow-up', CLOSING),
    pain('Few public client reviews', REVIEWS),
  ],

  // —— SMB verticals ——
  retail: [
    pain('Local shoppers do not find the shop on Google Maps or in search', REVIEWS, SEARCH, LOCAL_GROWTH),
    pain('Fewer Google reviews than nearby shops', REVIEWS, LOCAL_GROWTH),
    pain('No online shop, so sales stop when the doors close', SHOP),
    pain('One-time shoppers never hear from you again', RETENTION),
    pain('The website does not show products, opening hours or location', PRESENCE),
  ],
  hospitality: [
    pain('Guests find you only on booking platforms that take a commission', PRESENCE),
    pain('Few or unanswered reviews push guests to competitors', REVIEWS, LOCAL_GROWTH),
    pain('Past guests never hear from you, so they do not come back', RETENTION),
    pain('Reservation no-shows leave tables and rooms empty', RETENTION),
    pain('The venue does not show up in local searches', SEARCH, LOCAL_GROWTH),
    pain('Staff answer the same questions about menus, hours and parking', QUESTIONS),
  ],
  education: [
    pain('Families cannot find programmes, fees and enrolment steps on the website', PRESENCE),
    pain('Family enquiries are not followed up before the enrolment deadline', FOLLOW_UP),
    pain('The school does not appear when parents search locally', SEARCH, LOCAL_GROWTH),
    pain('Fewer reviews from parents than nearby schools', REVIEWS, LOCAL_GROWTH),
    pain('The office answers the same questions about dates, fees and documents', QUESTIONS),
  ],
  logistics: [
    pain('Shippers cannot easily request a quote, so they ask another carrier', PRESENCE),
    pain('New contracts depend on a few large customers', PIPELINE),
    pain('Quotes are sent and not followed up', CLOSING),
    pain('Customers ask the same questions about rates, coverage and documents', QUESTIONS),
    pain('Few reviews or references from shippers', REVIEWS),
  ],
  fitness: [
    pain('Trial visitors do not turn into members', CLOSING),
    pain('Members cancel quietly, with no win-back', RETENTION),
    pain('The gym does not show up in "near me" searches', SEARCH, LOCAL_GROWTH),
    pain('Fewer Google reviews than other gyms nearby', REVIEWS, LOCAL_GROWTH),
    pain('No clear page with classes, prices and how to start', PRESENCE),
  ],
  agriculture: [
    pain('Buyers and retailers do not find the farm or its products online', PRESENCE, SEARCH),
    pain('Selling only through middlemen, with no direct online orders', SHOP),
    pain('Direct customers buy once and never hear from you again', RETENTION),
    pain('Few public reviews from buyers', REVIEWS),
  ],
  automotive: [
    pain('Drivers searching for a garage nearby find competitors first', SEARCH, LOCAL_GROWTH),
    pain('Fewer or older Google reviews than other garages', REVIEWS, LOCAL_GROWTH),
    pain('Customers cannot see services, prices or how to get in touch online', PRESENCE),
    pain('Customers forget service intervals and do not come back', RETENTION),
    pain('Staff answer the same questions about prices and opening hours all day', QUESTIONS),
  ],
  real_estate: REAL_ESTATE,
  manufacturing: [
    pain('Export buyers cannot find capabilities, certifications or a way to request a quote', PRESENCE),
    pain('New business buyers depend on trade fairs', PIPELINE),
    pain('Quote requests are answered slowly and lost to faster suppliers', CLOSING, ['setup-full', 'vertical-package']),
    pain('The company does not appear when buyers search for its products', SEARCH),
  ],
  technology: [
    pain('Trial users and demo requests are not followed up', CLOSING),
    pain('The product site does not explain the value clearly, so visitors leave', PRESENCE),
    pain('Search brings little traffic compared with competitors', SEARCH),
    pain('Larger prospects ask about security practices and there is no written review', SECURITY_REVIEW),
    pain('Customers wait for answers to routine support questions', QUESTIONS),
    pain('Pipeline depends on the founders’ networks', PIPELINE),
  ],
  media: [
    pain('Audience growth depends on social platforms, with no email list of your own', RETENTION),
    pain('Articles and episodes do not rank in search', SEARCH),
    pain('Advertisers cannot find a media kit with audience and rates', PRESENCE),
    pain('Ad and sponsorship sales stall without a clear pitch', CLOSING),
  ],
  nonprofit: [
    pain('Donors give once and never give again', RETENTION),
    pain('Supporters cannot easily see your impact and how to give or volunteer', PRESENCE),
    pain('The organisation does not show up when people search for the cause', SEARCH),
    pain('Volunteers and donors ask the same questions again and again', QUESTIONS),
  ],
  government: [
    pain('Citizens cannot find information online and call or visit for routine questions', QUESTIONS, SITE),
    pain('The public website is slow on mobile and hard to navigate', SEARCH),
    pain('Procurement asks about IT security and stack risks before approving changes', SECURITY_REVIEW),
    pain('Routine requests take too long because the process is not written down', PROCESS),
  ],
  energy: [
    pain('Paying lead marketplaces for installation leads that could come directly', SITE, SEARCH),
    pain('Installation quote requests are not followed up', CLOSING, ['setup-full']),
    pain('Fewer reviews than other installers in the area', REVIEWS, LOCAL_GROWTH),
    pain('Homeowners ask the same questions about costs, subsidies and timelines', QUESTIONS),
    pain('Homeowners cannot see systems, prices and how to request a site visit', PRESENCE),
  ],
  travel: [
    pain('Travellers book through platforms that take a commission instead of contacting you', PRESENCE),
    pain('Past travellers never hear from you again', RETENTION),
    pain('Fewer recent reviews than competitors', REVIEWS),
    pain('Trip enquiries are not followed up', CLOSING),
    pain('Travellers ask the same questions about itineraries, visas and payments', QUESTIONS),
  ],
  professional: [
    pain('Prospects cannot see services, fees and how to start', PRESENCE),
    pain('New clients depend on referrals', PIPELINE),
    pain('Enquiries wait too long for a reply', FOLLOW_UP),
    pain('Few client reviews', REVIEWS),
    pain('The firm does not appear when buyers search for the service', SEARCH),
    pain('Onboarding new clients drags on while documents arrive by email', CLIENT_INTAKE),
  ],
  entertainment: [
    pain('Event pages do not make dates, prices and where to buy easy to find', PRESENCE),
    pain('Past attendees never hear about the next event', RETENTION),
    pain('The venue or act does not show up in local searches', SEARCH, LOCAL_GROWTH),
    pain('Fewer reviews than other venues', REVIEWS, LOCAL_GROWTH),
    pain('Bookers and sponsors stall without a clear pitch', CLOSING),
  ],
  pets: [
    pain('Pet owners searching nearby find other vets or groomers first', SEARCH, LOCAL_GROWTH),
    pain('Fewer Google reviews than nearby competitors', REVIEWS, LOCAL_GROWTH),
    pain('Clients forget vaccinations and grooming visits without reminders', RETENTION),
    pain('No clear page with services, prices and how to get in touch', PRESENCE),
    pain('Staff answer the same questions about prices and opening hours', QUESTIONS),
  ],
  industrial: [
    pain('Buyers cannot find capabilities or an easy way to request a quote', PRESENCE),
    pain('New contracts depend on trade fairs and a few accounts', ['sales-enablement'], SITE),
    pain('Quote requests are answered slowly and lost', CLOSING, ['setup-full', 'vertical-package']),
    pain('The company does not appear when buyers search for the product or service', SEARCH),
  ],
};

/** Who each industry serves; used to phrase the upkeep, tooling and hosting problems below. */
const INDUSTRY_AUDIENCE: Record<string, string> = {
  home_services: 'customers',
  construction: 'clients',
  healthcare: 'patients',
  legal: 'clients',
  legal_services: 'clients',
  finance_accounting: 'clients',
  finance: 'clients',
  ecommerce: 'shoppers',
  beauty: 'clients',
  development_it: 'clients',
  marketing: 'clients',
  admin_support: 'clients',
  ai_data: 'clients',
  audio_music: 'clients',
  business_consulting: 'clients',
  community_moderation: 'members',
  creator_services: 'fans',
  customer_service: 'customers',
  design_creative: 'clients',
  education_training: 'learners',
  engineering_architecture: 'clients',
  engineering_science: 'clients',
  hr_recruiting: 'candidates',
  localization: 'clients',
  photography: 'clients',
  product_project_management: 'clients',
  real_estate_services: 'clients',
  sales: 'prospects',
  video_animation: 'clients',
  writing_translation: 'clients',
  retail: 'shoppers',
  hospitality: 'guests',
  education: 'families',
  logistics: 'shippers',
  fitness: 'members',
  agriculture: 'buyers',
  automotive: 'customers',
  real_estate: 'clients',
  manufacturing: 'buyers',
  technology: 'customers',
  media: 'readers',
  nonprofit: 'supporters',
  government: 'citizens',
  energy: 'customers',
  travel: 'travellers',
  professional: 'clients',
  entertainment: 'audiences',
  pets: 'pet owners',
  industrial: 'buyers',
};

const UPKEEP = ['support-priority', 'support-dedicated'] as const;
/** Monitoring, backups and search checks are in the Care plan only, not in Dedicated support. */
const CARE = ['support-priority'] as const;
const CONNECTED_TOOLS = ['integration', 'custom-scoped'] as const;
const CUSTOM_BUILD = ['custom-software', 'custom-scoped'] as const;
const SELF_HOSTING = ['setup-custom'] as const;

/**
 * Problems solved by the support, integration, hosting and custom packages, phrased for the
 * industry's audience. Kept apart from INDUSTRY_BUYER_PAINS so landing pages and the top
 * industry pain points stay focused on winning and keeping customers.
 */
export function industryPlatformPains(industryCategory?: string | null): IndustryBuyerPain[] {
  const key = normalizeIndustryKey(industryCategory);
  const audience = INDUSTRY_AUDIENCE[key] ?? 'customers';
  return [
    pain(`When your website breaks, there is no one to call and ${audience} keep seeing errors`, UPKEEP),
    pain(`Small website fixes for ${audience} wait weeks because nobody owns them`, UPKEEP),
    pain(`Nobody checks that the site ${audience} use still loads, is backed up and shows up in search`, CARE),
    pain(`Details from ${audience} are retyped in every tool, so replies are slow and mistakes creep in`, CONNECTED_TOOLS),
    pain(`Ready-made software does not fit how you serve ${audience}, and a full build costs too much`, CUSTOM_BUILD),
    pain(`Self-hosting puts data about ${audience} at risk because backups and monitoring are not planned`, SELF_HOSTING),
  ];
}

const CONTENT = ['content-pack'] as const;

/**
 * Problems the monthly content pack solves, phrased for the industry's audience. Kept apart
 * from INDUSTRY_BUYER_PAINS so the landing-page lists and their web mirrors stay unchanged.
 */
export function industryContentPains(industryCategory?: string | null): IndustryBuyerPain[] {
  const audience = INDUSTRY_AUDIENCE[normalizeIndustryKey(industryCategory)] ?? 'customers';
  return [
    pain(`The blog and social pages have not changed in months, so ${audience} assume you are inactive`, CONTENT),
    pain(`There is never time to write posts, so ${audience} hear more from competitors than from you`, CONTENT),
  ];
}

const ACCESSIBILITY = ['accessibility-audit'] as const;

/**
 * Website accessibility problems, answered only by the accessibility audit (measured WCAG checks,
 * fix list, statement draft — not fixes or legal advice). Kept out of INDUSTRY_BUYER_PAINS and the
 * web pain mirrors so other packages never inherit an accessibility claim.
 */
export function industryAccessibilityPains(industryCategory?: string | null): IndustryBuyerPain[] {
  const key = normalizeIndustryKey(industryCategory);
  const audience = INDUSTRY_AUDIENCE[key] ?? 'customers';
  return [
    pain(`Some ${audience} use screen readers or only a keyboard and get stuck on the website`, ACCESSIBILITY),
    pain('Nobody has checked the website against WCAG, so the risk under accessibility laws is unknown', ACCESSIBILITY),
  ];
}

const BUYER_PAIN_ALIASES: Record<string, string> = {
  e_commerce: 'ecommerce',
};

function normalizeIndustryKey(industryCategory?: string | null): string {
  const key = (industryCategory ?? '').trim().toLowerCase().replace(/-/g, '_');
  return BUYER_PAIN_ALIASES[key] ?? key;
}

export function resolveIndustryBuyerPains(industryCategory?: string | null): IndustryBuyerPain[] {
  return INDUSTRY_BUYER_PAINS[normalizeIndustryKey(industryCategory)] ?? GENERIC_BUYER_PAINS;
}

/**
 * Industry problems that the given base package genuinely addresses, in priority order.
 * A custom combo addresses whatever its parts address, so it inherits their problems.
 */
export function industryBuyerPainsForPackage(
  industryCategory: string | null | undefined,
  baseDeliverableId: string,
): string[] {
  const addresses = (p: IndustryBuyerPain) =>
    baseDeliverableId === 'custom-combo'
      ? p.packages.some(isComboPartBaseId)
      : p.packages.includes(baseDeliverableId);
  return [
    ...resolveIndustryBuyerPains(industryCategory),
    ...industryPlatformPains(industryCategory),
    ...industryContentPains(industryCategory),
    ...industryAccessibilityPains(industryCategory),
  ]
    .filter(addresses)
    .map((p) => p.text);
}
