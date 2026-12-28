/**
 * Client-facing problem lists (5–10 per SKU). Keep in sync with
 * atina-platform/atina/src/modules/billing/lib/package-industry-problems.ts
 */
export type WebPackageProblemSpec = {
  primary: string;
  secondary: string[];
};

export const PACKAGE_PROBLEM_SPECS_WEB: Record<string, WebPackageProblemSpec> = {
  'setup-quick': {
    primary: 'Manual client onboarding and scattered billing',
    secondary: [
      'Clients have no single place to see invoices, updates and next steps',
      'Clients chase you by phone and email for status updates',
      'Clients cannot see what they owe or what has been paid',
      'New clients get a different welcome each time, so onboarding feels disorganised',
      'Tasks for each new client are tracked from memory',
      'Unclear custom-domain DNS steps (client keeps DNS)',
    ],
  },
  'setup-full': {
    primary: 'Operations run on spreadsheets instead of CRM and automations',
    secondary: [
      'Leads and deals are tracked in spreadsheets, so follow-ups slip',
      'Nobody can see which deals are close to closing',
      'Pipeline stages do not match how your industry sells',
      'Follow-up steps are repeated by hand for every lead',
      'Moving data out of old tools feels risky, so the switch keeps being postponed',
      'The team was never trained, so a new system goes unused',
      'No one to ask for help in the first weeks after switching',
    ],
  },
  'setup-custom': {
    primary: 'Need production-grade deploy without rebuilding the stack',
    secondary: [
      'Your IT team has no step-by-step plan to take the system live on your own servers',
      'Backups, SSL and monitoring are not planned before go-live',
      'Nobody has written down who does what on go-live day',
      'The customer database starts empty on day one',
      'Clients ask how their data is hosted and there is no written answer',
      'Admins have no runbook for day-to-day upkeep',
    ],
  },
  audit: {
    primary: 'No clear picture of security, stack debt, and ROI priorities',
    secondary: [
      'Unknown technical and security risks in the tools you rely on',
      'No prioritised 90-day plan for what to fix first',
      'Competitor blind spots',
      'Clients or partners ask about security practices and there is no written answer',
      'Money goes to software that overlaps or is barely used',
      'No security self-check before a client or insurer asks',
    ],
  },
  'custom-combo': {
    primary: 'Needs several one-time deliverables with one honest combined checkout',
    secondary: [
      'Buying packages separately duplicates onboarding',
      'No single quote for portal + landing + audit',
      'Afraid of a made-up bundle discount',
      'Needs line-item prices that match the catalog',
      'Wants maintenance only after delivery',
      'Unclear which packages can be delivered together',
      'No written list of what is not included',
    ],
  },
  'custom-scoped': {
    primary: 'Needs a fixed-scope technical pack — not an open-ended build contract',
    secondary: [
      'Custom requests grow without limit and the bill keeps rising',
      'No written cap on how many workflows or connections are included',
      'Your developers lack one blueprint for the connection or workflow',
      'Work starts before anyone agrees what is in scope',
      'Unclear what a bounded custom job should cost',
      'No exclusion list for certification or pentest',
      'Nobody owns upkeep after go-live',
    ],
  },
  integration: {
    primary: 'Tools do not talk to each other — data is copied manually',
    secondary: [
      'Customer and order details are retyped between tools, causing delays and mistakes',
      'Your developer has no map of which tool should send what, and where',
      'Connections between tools fail silently until a customer complains',
      'Logins and API keys for third-party tools are not documented',
      'Every new tool means starting the connection work from scratch',
      'No onboarding checklist when adding API keys',
    ],
  },
  'workflow-design': {
    primary: 'Processes live in people’s heads, not documented workflows',
    secondary: [
      'Each person does the same job differently, so clients get uneven service',
      'Nobody is sure who owns each step when work changes hands',
      'Results are not measured, so nobody knows what to improve',
      'New staff have no written process to follow',
      'Unclear which steps to automate first',
      'Changes are rolled out without a plan',
    ],
  },
  'support-priority': {
    primary: 'Clients wait too long for support responses',
    secondary: [
      'Questions and issues get lost in email with no response target',
      'The same support questions are answered from scratch every time',
      'Nobody checks the health of your site and tools until something breaks',
      'Small fixes wait weeks because there is no one to ask',
      'Issues are not sorted by type, so urgent ones wait',
      'No useful first answer while a person looks into the issue',
      'Nobody notices when the site goes down or a backup is missing',
      'Search and AI-search visibility slips after launch because nobody re-checks the site',
    ],
  },
  'support-dedicated': {
    primary: 'Need faster dedicated support without hiring in-house',
    secondary: [
      'Urgent issues wait a day or more for a reply',
      'Escalation to a person happens ad hoc',
      'Complex problems are hard to explain by email',
      'No monthly review of what keeps going wrong',
      'Hiring in-house support staff costs too much for the volume',
    ],
  },
  landing: {
    primary: 'Weak online presence — leads bounce before contact',
    secondary: [
      'No page that turns visitors into enquiries',
      'Generic copy that does not speak to your niche',
      'Visitors have no easy way to get in touch',
      'Links shared on social media show no image or title',
      'You cannot tell how many visitors arrive or where from',
      'Ads have no dedicated page to send people to',
    ],
  },
  'website-business': {
    primary: 'Business looks amateur online — services and pricing unclear',
    secondary: [
      'A single page cannot explain all your services',
      'Search engines struggle to find and index your pages',
      'Visitors cannot find services, prices or how to contact you',
      'Google Business Profile is not set up',
      'The site looks dated next to competitors',
      'No plan for keeping the content fresh',
    ],
  },
  'website-ecommerce': {
    primary: 'Cannot sell products online with a credible shop',
    secondary: [
      'No online shop, so customers can only buy in person or by phone',
      'Products are not listed online with photos, prices and stock',
      'Customers cannot add items to a cart and order online',
      'Stock, tax and shipping are worked out by hand for each order',
      'Marketplace fees on every sale with no store of your own',
      'Card payments on your own merchant account are not included',
    ],
  },
  'white-label-setup': {
    primary: 'Partners need resale-ready branding and packaging',
    secondary: [
      'You cannot offer websites or audits under your own brand without hiring',
      'No branded page to show prospects what you resell',
      'Brand assets are scattered across files and people',
      'The resale offer is hard to explain to your clients',
      'Demos to your clients show someone else\'s brand',
    ],
  },
  'sales-enablement': {
    primary: 'Sales team lacks scripts, hooks, and closing consistency',
    secondary: [
      'Every salesperson demos differently, so results vary',
      'Common objections get a different answer each time',
      'No ready messages for first contact and follow-up',
      'Deals stall because nobody checks the closing steps',
      'Pitches do not speak to your industry\'s buyers',
    ],
  },
  'vertical-package': {
    primary: 'Need CRM, automation, and billing tuned to the vertical',
    secondary: [
      'Pipeline stages do not match how your industry sells',
      'Industry follow-up steps are rebuilt from scratch',
      'Answers to common industry questions are not written down',
      'Billing is set up separately from the client pipeline',
      'Generic software needs weeks of setup before it fits your industry',
      'Nobody keeps the setup current month to month',
    ],
  },
  'lead-gen-retainer': {
    primary: 'Pipeline is empty — outbound and lead research are manual',
    secondary: [
      'Prospecting happens only when someone has spare time',
      'No pipeline stages or message templates for outbound',
      'No weekly plan for which prospects to contact next',
      'Unclear which lead channels are actually connected and working',
      'Lead vendors report numbers that cannot be verified',
    ],
  },
  'ai-support-retainer': {
    primary: 'Clients expect AI support but building RAG + avatar in-house is expensive',
    secondary: [
      'Customers ask the same questions again and again',
      'Answers live in people\'s heads instead of a knowledge base',
      'Customer questions have no queue, so some are never answered',
      'First replies are slow outside working hours',
      'The knowledge base goes out of date after launch',
    ],
  },
  'custom-software': {
    primary: 'Need a software foundation but full custom build is over budget',
    secondary: [
      'Off-the-shelf software does not fit how you work',
      'A full custom build is over budget',
      'Developers start from an empty folder and spend weeks on basics',
      'No tests or documentation, so the next developer is stuck',
      'Unclear how to run and deploy the code',
      'Hand-over from the developer is unclear',
    ],
  },
  'bundle-portal-presence': {
    primary: 'Lose leads online while onboarding stays manual',
    secondary: [
      'No live page for your niche',
      'Website and client area come from different vendors and do not match',
      'Two agencies cost more than one',
      'New clients get no clear onboarding',
      'Clients cannot see invoices and updates in one place',
      'Visitors have no easy way to get in touch from the page',
    ],
  },
  'bundle-sales-launch': {
    primary: 'Generic pages without scripts — sales and marketing do not convert',
    secondary: [
      'Page copy does not convince visitors',
      'No demo script for sales calls',
      'Campaigns have no live page to send people to',
      'Answers to common sales questions are inconsistent',
      'The page and the sales pitch say different things',
    ],
  },
  'bundle-ops-clarity': {
    primary: 'No shared picture of tech debt, process gaps, and what to fix first',
    secondary: [
      'Audit and process work bought from different consultants',
      'No 90-day plan linked to how work actually gets done',
      'Consultants charge a lot for the basics',
      'Security and tool risks are not written down',
      'Roles and success measures are unclear',
    ],
  },
  'seo-audit': {
    primary: 'Organic traffic loses to competitors because technical SEO issues go undiagnosed',
    secondary: [
      'Core Web Vitals failing on mobile devices',
      'Keyword opportunities missed to competitors',
      'No structured data or schema markup',
      'Thin content pages not meeting search intent',
      'Broken links and error pages nobody has found yet',
      'Missing or duplicate titles and meta descriptions',
    ],
  },
  'email-marketing': {
    primary: 'Teams send emails without segmentation, sequences, or compliance — leads go cold',
    secondary: [
      'No welcome sequence for new leads',
      'Email list unsegmented by lifecycle stage',
      'SMS campaigns missing for high-intent triggers',
      'CAN-SPAM / GDPR compliance gaps',
      'No re-engagement flow for inactive contacts',
      'Open and click rates untracked',
    ],
  },
  'reputation-management': {
    primary: 'Negative reviews go unanswered and positive ones are never requested',
    secondary: [
      'Google Business Profile incomplete or outdated',
      'No system for requesting reviews after service',
      'Negative reviews sit unanswered for days',
      'Competitor has more reviews and higher rating',
      'No response templates for different review types',
      'Review monitoring is manual and inconsistent',
    ],
  },
  'content-pack': {
    primary: 'Nobody has time to write blog posts, social posts and Google updates, so the business goes quiet online',
    secondary: [
      'No time to write blog articles every week',
      'Social media pages go weeks without a new post',
      'Google Business Profile shows no recent updates',
      'Common customer questions are not answered anywhere on the website',
      'Posting happens ad hoc, with no plan for the month',
      'Agency content retainers cost more than a small business can justify',
    ],
  },
  'website-subscription': {
    primary: 'Business needs a professional website but cannot justify a large upfront build',
    secondary: [
      'The current site lives on a borrowed address instead of your own domain',
      'Visitors cannot find services, prices or how to contact you',
      'Nobody owns hosting, security updates or the yearly domain renewal',
      'Small text and price changes wait weeks because there is no one to ask',
      'The site looks dated next to competitors',
    ],
  },
  'accessibility-audit': {
    primary: 'Nobody knows where the website fails WCAG, while the European Accessibility Act and ADA complaints raise the stakes',
    secondary: [
      'Images and buttons have no text for screen reader users',
      'Text contrast too low to read on phones or for low-vision visitors',
      'Contact and booking forms have fields without labels',
      'Pages block zooming or break at large text sizes',
      'No accessibility statement on the site',
      'Nobody knows which fixes matter most or what to tell the web developer',
    ],
  },
  'local-growth': {
    primary: 'Nearby customers searching Google find competitors first because the local profile is thin and quiet',
    secondary: [
      'Google Business Profile has gaps: description, categories, services or hours',
      'No fresh Google Business Profile posts for months',
      'Review count trails the businesses customers compare it with on Google',
      'Reviews go unanswered on the Google profile',
      'Nobody checks where the business shows up on Google Maps for its main search phrases',
      'Website lacks local business markup, a clear phone number or a map link',
    ],
  },
  'local-growth-plus': {
    primary: 'Businesses in crowded local markets lose Google Maps visibility to nearby rivals with stronger profiles',
    secondary: [
      'Competing places outrank the business on Google Maps for the main search phrase',
      'No view of how nearby competitors compare on rating and review count',
      'Google Business Profile posting is irregular',
      'Website has no dedicated pages for each service in the city',
      'Reviews go unanswered on the Google profile',
      'Local search positions are never tracked month to month',
    ],
  },
};

/** Primary + up to 6 secondaries for offer cards (5–7 problems shown). */
export function getOfferProblems(deliverableId: string): string[] {
  const spec = PACKAGE_PROBLEM_SPECS_WEB[deliverableId];
  if (!spec) return [];
  return [spec.primary, ...spec.secondary].slice(0, 7);
}
