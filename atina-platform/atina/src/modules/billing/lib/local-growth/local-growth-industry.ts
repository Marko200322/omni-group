/**
 * What local customers search for in each industry: the search term, services worth a profile
 * entry and a page, suggested Google Business Profile categories and practical tips for posts.
 * Covers all 50 catalog industries; unknown slugs fall back to `professional`.
 */
export type LocalGrowthIndustryProfile = {
  /** Noun a customer types before "near me" / the city, e.g. "plumber". */
  searchTerm: string;
  /** Who the business serves, plural. */
  customers: string;
  services: readonly string[];
  /** Suggested Google Business Profile categories, primary first. */
  categories: readonly string[];
  tips: readonly string[];
};

function profile(
  searchTerm: string,
  customers: string,
  services: string[],
  categories: string[],
  tips: string[],
): LocalGrowthIndustryProfile {
  return { searchTerm, customers, services, categories, tips };
}

const LEGAL = profile(
  'lawyer',
  'clients',
  ['Initial consultation', 'Contract review', 'Employment law advice', 'Family law advice'],
  ['Law firm', 'Lawyer', 'Legal services'],
  [
    'Bring every letter and contract you have received to the first meeting; it shortens the consultation.',
    'Write down the key dates of your matter before you call, so the first advice is specific.',
  ],
);

const REAL_ESTATE = profile(
  'real estate agency',
  'buyers and sellers',
  ['Property valuation', 'Selling your home', 'Letting and property management', 'Buyer search'],
  ['Real estate agency', 'Real estate agent', 'Property management company'],
  [
    'Fix small repairs and clear the entrance before photos; listings with clean first photos get more viewings.',
    'Ask for a written valuation with recent comparable sales, not just a number.',
  ],
);

const PROFILES: Record<string, LocalGrowthIndustryProfile> = {
  admin_support: profile(
    'virtual assistant',
    'clients',
    ['Bookkeeping support', 'Inbox and calendar management', 'Data entry', 'Document preparation'],
    ['Secretarial service', 'Business management consultant', 'Bookkeeping service'],
    [
      'List your weekly recurring admin tasks before the first call; it makes the quote exact.',
      'Share one shared folder for documents instead of sending attachments by email.',
    ],
  ),
  ai_data: profile(
    'data consultant',
    'clients',
    ['Data analysis', 'Dashboard setup', 'AI workflow consulting', 'Data cleanup'],
    ['Data recovery service', 'Business management consultant', 'Software company'],
    [
      'Start with one report you rebuild by hand every week; it is usually the fastest win.',
      'Check who owns each data source before a project starts so access is not a blocker.',
    ],
  ),
  audio_music: profile(
    'recording studio',
    'artists and clients',
    ['Recording sessions', 'Mixing and mastering', 'Podcast production', 'Music lessons'],
    ['Recording studio', 'Music producer', 'Audio visual consultant'],
    [
      'Send reference tracks before a session so the sound is agreed before the clock starts.',
      'Book mixing time separately from recording to keep each session focused.',
    ],
  ),
  business_consulting: profile(
    'business consultant',
    'clients',
    ['Business plan review', 'Growth strategy session', 'Process review', 'Funding preparation'],
    ['Business management consultant', 'Business development service', 'Consultant'],
    [
      'Bring last year’s numbers to the first session; advice without numbers stays generic.',
      'Pick one goal for the next quarter before the strategy session.',
    ],
  ),
  community_moderation: profile(
    'community management agency',
    'clients',
    ['Community moderation', 'Social media management', 'Forum setup', 'Content guidelines'],
    ['Social media agency', 'Marketing agency', 'Internet marketing service'],
    [
      'Publish clear community rules before growth starts; moderating later is harder.',
      'Agree response times for comments and messages so members know what to expect.',
    ],
  ),
  creator_services: profile(
    'content creator studio',
    'brands and creators',
    ['Content production', 'Brand partnership packages', 'Short video editing', 'Channel management'],
    ['Video production service', 'Marketing agency', 'Social media agency'],
    [
      'Batch filming on one day a week saves hours compared with filming every day.',
      'Keep a simple media kit with audience numbers and past brand work ready to send.',
    ],
  ),
  customer_service: profile(
    'customer service agency',
    'clients',
    ['Outsourced support desk', 'Call handling', 'Email support', 'Support process review'],
    ['Call center', 'Business management consultant', 'Telemarketing service'],
    [
      'Write down your ten most common customer questions; they become the first support playbook.',
      'Agree a first-reply time target with your team and measure it weekly.',
    ],
  ),
  design_creative: profile(
    'graphic designer',
    'clients',
    ['Logo and brand identity', 'Print design', 'Website design', 'Packaging design'],
    ['Graphic designer', 'Design agency', 'Logo designer'],
    [
      'Collect three examples of designs you like before the brief; it saves revision rounds.',
      'Ask for files in both print and web formats at the end of every project.',
    ],
  ),
  development_it: profile(
    'IT services company',
    'clients',
    ['IT support', 'Website development', 'Network setup', 'Data backup'],
    ['Computer support and services', 'Website designer', 'Software company'],
    [
      'Test a restore from your backup once a quarter; a backup you cannot restore is not a backup.',
      'Keep a list of every admin login and who holds it.',
    ],
  ),
  ecommerce: profile(
    'online shop',
    'shoppers',
    ['Local pickup', 'Same-day delivery in town', 'Gift wrapping', 'Product advice'],
    ['Online store', 'Gift shop', 'Store'],
    [
      'Offer local pickup on your profile; nearby shoppers often prefer it to shipping.',
      'Show delivery times on every product page so shoppers do not have to ask.',
    ],
  ),
  education_training: profile(
    'training centre',
    'learners',
    ['Group courses', 'Private lessons', 'Exam preparation', 'Corporate training'],
    ['Training centre', 'Educational institution', 'Tutoring service'],
    [
      'Publish the course calendar for the next three months so learners can plan.',
      'Offer a short free trial lesson so learners can judge the teaching style.',
    ],
  ),
  engineering_architecture: profile(
    'architect',
    'clients',
    ['Building design', 'Planning applications', 'Renovation design', 'Structural surveys'],
    ['Architect', 'Architectural designer', 'Engineering consultant'],
    [
      'Check local planning rules before you fall in love with a design.',
      'Ask for a staged fee proposal so each design phase has a clear price.',
    ],
  ),
  engineering_science: profile(
    'engineering consultancy',
    'clients',
    ['Technical feasibility study', 'Lab testing', 'Prototype design', 'Compliance testing'],
    ['Engineering consultant', 'Laboratory', 'Research institute'],
    [
      'Agree the test standard in writing before work starts.',
      'Share existing drawings and data early; it shortens feasibility work.',
    ],
  ),
  finance_accounting: profile(
    'accountant',
    'business owners',
    ['Bookkeeping', 'Tax returns', 'Payroll', 'Annual accounts'],
    ['Accountant', 'Bookkeeping service', 'Tax preparation service'],
    [
      'Photograph receipts the day you get them; year-end goes faster and costs less.',
      'Keep business and personal spending on separate bank accounts.',
    ],
  ),
  hr_recruiting: profile(
    'recruitment agency',
    'employers and candidates',
    ['Permanent recruitment', 'Temporary staffing', 'HR advice', 'Interview support'],
    ['Employment agency', 'Recruiter', 'Human resource consulting'],
    [
      'Write the salary range into the job post; it brings more suitable applicants.',
      'Reply to every applicant, even with a short no; candidates talk about it.',
    ],
  ),
  legal_services: LEGAL,
  localization: profile(
    'translation agency',
    'clients',
    ['Certified translation', 'Website translation', 'Interpreting', 'Proofreading'],
    ['Translator', 'Translation service', 'Interpreter'],
    [
      'Send final texts for translation; changing the source later costs twice.',
      'Ask whether a document needs a certified translation before you order.',
    ],
  ),
  marketing: profile(
    'marketing agency',
    'clients',
    ['Social media management', 'Local search consulting', 'Advertising campaigns', 'Brand strategy'],
    ['Marketing agency', 'Internet marketing service', 'Advertising agency'],
    [
      'Pick one main goal per campaign; mixing goals makes results hard to read.',
      'Check that every campaign links to a page with a clear way to get in touch.',
    ],
  ),
  photography: profile(
    'photographer',
    'clients',
    ['Wedding photography', 'Portrait sessions', 'Product photography', 'Event photography'],
    ['Photographer', 'Wedding photographer', 'Portrait studio'],
    [
      'Book outdoor sessions for the hour after sunrise or before sunset for the softest light.',
      'Agree the number of edited photos and the delivery date before the shoot.',
    ],
  ),
  product_project_management: profile(
    'project management consultant',
    'clients',
    ['Project setup', 'Interim project management', 'Process review', 'Team workshops'],
    ['Business management consultant', 'Consultant', 'Corporate office'],
    [
      'Write down what done means for the project before planning the steps.',
      'Hold a short weekly review; small slips are cheaper to fix early.',
    ],
  ),
  real_estate_services: REAL_ESTATE,
  sales: profile(
    'sales consultant',
    'clients',
    ['Sales training', 'Sales process review', 'Lead follow-up setup', 'Outsourced sales'],
    ['Business management consultant', 'Sales and marketing consultant', 'Consultant'],
    [
      'Follow up every quote within two working days; most deals are lost to silence.',
      'Write down the three objections you hear most and agree one answer for each.',
    ],
  ),
  video_animation: profile(
    'video production company',
    'clients',
    ['Promotional videos', 'Animated explainers', 'Event filming', 'Video editing'],
    ['Video production service', 'Animation studio', 'Video editing service'],
    [
      'Write the one message the video must leave with viewers before filming.',
      'Ask for a square and a vertical cut as well; social platforms need both.',
    ],
  ),
  web3: profile(
    'blockchain consultancy',
    'clients',
    ['Blockchain consulting', 'Smart contract review', 'Wallet setup support', 'Token project advice'],
    ['Software company', 'Business management consultant', 'Consultant'],
    [
      'Have smart contracts reviewed by a second party before launch.',
      'Explain fees and risks in plain words on your website.',
    ],
  ),
  writing_translation: profile(
    'copywriter',
    'clients',
    ['Website copywriting', 'Blog articles', 'Proofreading', 'Translation'],
    ['Copywriting service', 'Translator', 'Editor'],
    [
      'Send a short list of words your customers use; copy in their language converts better.',
      'Agree the number of revision rounds before writing starts.',
    ],
  ),
  healthcare: profile(
    'clinic',
    'patients',
    ['General check-ups', 'Dental cleaning', 'Physiotherapy', 'Specialist consultations'],
    ['Medical clinic', 'Dental clinic', 'Physiotherapy center'],
    [
      'Bring a list of current medicines to every first appointment.',
      'Call ahead if you need to cancel so another patient can take the slot.',
    ],
  ),
  legal: LEGAL,
  retail: profile(
    'shop',
    'shoppers',
    ['In-store advice', 'Click and collect', 'Gift vouchers', 'Product repairs'],
    ['Store', 'Gift shop', 'Clothing store'],
    [
      'Keep your opening hours on Google up to date, including holidays.',
      'Post new arrivals with a photo each week so regular shoppers have a reason to come back.',
    ],
  ),
  hospitality: profile(
    'restaurant',
    'guests',
    ['Dine-in', 'Takeaway', 'Private events', 'Seasonal menu'],
    ['Restaurant', 'Cafe', 'Hotel'],
    [
      'Upload the current menu as photos and text; guests check it before choosing.',
      'Mark busy hours and quiet hours so guests can plan their visit.',
    ],
  ),
  construction: profile(
    'builder',
    'homeowners',
    ['Home renovation', 'Extensions', 'Roofing', 'Kitchen and bathroom fitting'],
    ['General contractor', 'Construction company', 'Home builder'],
    [
      'Ask for a written quote with materials and labour listed separately.',
      'Agree a payment schedule tied to finished stages, not dates.',
    ],
  ),
  education: profile(
    'school',
    'parents',
    ['Enrolment', 'After-school programmes', 'Tutoring', 'Open days'],
    ['School', 'Private school', 'Tutoring service'],
    [
      'Publish open day dates early; parents plan school visits months ahead.',
      'Answer the questions parents ask most on your website: fees, hours and meals.',
    ],
  ),
  finance: profile(
    'financial adviser',
    'clients',
    ['Financial planning', 'Pension advice', 'Mortgage advice', 'Insurance review'],
    ['Financial planner', 'Financial consultant', 'Insurance agency'],
    [
      'Review insurance and pension contributions once a year, not only when something changes.',
      'Bring recent statements to the first meeting so advice starts from real numbers.',
    ],
  ),
  logistics: profile(
    'courier company',
    'shippers',
    ['Same-day courier', 'Pallet delivery', 'Warehousing', 'Removals'],
    ['Courier service', 'Logistics service', 'Moving company'],
    [
      'Label every parcel with a phone number for the recipient; failed deliveries drop.',
      'Book regular collections on fixed days for a better rate.',
    ],
  ),
  beauty: profile(
    'beauty salon',
    'clients',
    ['Haircuts and colouring', 'Manicure and pedicure', 'Facials', 'Bridal makeup'],
    ['Beauty salon', 'Hair salon', 'Nail salon'],
    [
      'Book colour appointments every six to eight weeks to keep roots tidy.',
      'Bring a photo of the look you want; it avoids surprises.',
    ],
  ),
  fitness: profile(
    'gym',
    'members',
    ['Personal training', 'Group classes', 'Trial pass', 'Nutrition advice'],
    ['Gym', 'Fitness center', 'Personal trainer'],
    [
      'Start with three short sessions a week; consistency beats long sessions.',
      'Book a trial class before signing up to check the atmosphere.',
    ],
  ),
  agriculture: profile(
    'farm shop',
    'buyers',
    ['Farm shop sales', 'Seasonal produce boxes', 'Wholesale supply', 'Farm visits'],
    ['Farm shop', 'Farm', 'Produce market'],
    [
      'Post what is in season each week so buyers know when to visit.',
      'Show opening days for the farm shop clearly; many are not open daily.',
    ],
  ),
  automotive: profile(
    'car garage',
    'drivers',
    ['Car service', 'MOT and inspections', 'Tyre fitting', 'Brake repair'],
    ['Auto repair shop', 'Car service station', 'Tire shop'],
    [
      'Check tyre pressure once a month; it saves fuel and tyre wear.',
      'Book a service before long trips, not after a warning light comes on.',
    ],
  ),
  'real-estate': REAL_ESTATE,
  manufacturing: profile(
    'manufacturer',
    'buyers',
    ['Custom manufacturing', 'Small batch production', 'Prototyping', 'Trade counter sales'],
    ['Manufacturer', 'Factory', 'Wholesaler'],
    [
      'Send drawings with tolerances marked; quotes come back faster and more accurate.',
      'Ask for a sample run before a large order.',
    ],
  ),
  technology: profile(
    'computer repair shop',
    'customers',
    ['Computer repair', 'Phone screen repair', 'Data recovery', 'Business IT setup'],
    ['Computer repair service', 'Computer support and services', 'Software company'],
    [
      'Back up photos and files before handing in any device for repair.',
      'Keep receipts for devices; warranty repairs need them.',
    ],
  ),
  media: profile(
    'media production company',
    'audiences and advertisers',
    ['Advertising packages', 'Podcast production', 'Event coverage', 'Sponsored content'],
    ['Media company', 'Video production service', 'Advertising agency'],
    [
      'Share audience numbers by region; local advertisers care about local reach.',
      'Publish a clear rate card for advertisers on your website.',
    ],
  ),
  nonprofit: profile(
    'charity',
    'supporters',
    ['Volunteering', 'Donations', 'Community programmes', 'Events'],
    ['Non-profit organization', 'Charity', 'Community center'],
    [
      'Thank every donor within a week; a quick thank-you brings repeat support.',
      'List volunteer roles with the hours each one needs.',
    ],
  ),
  government: profile(
    'public service office',
    'citizens',
    ['Citizen services', 'Permits and applications', 'Information desk', 'Appointments'],
    ['Government office', 'City government office', 'Public services'],
    [
      'Publish the documents needed for each service so citizens come prepared.',
      'Keep holiday closures up to date on Google.',
    ],
  ),
  energy: profile(
    'solar installer',
    'homeowners',
    ['Solar panel installation', 'Heat pump installation', 'Battery storage', 'Energy assessment'],
    ['Solar energy company', 'Solar energy equipment supplier', 'Heating contractor'],
    [
      'Have your roof condition checked before a solar quote; repairs after installation cost more.',
      'Compare quotes on panel output and warranty length, not only price.',
    ],
  ),
  travel: profile(
    'travel agency',
    'travellers',
    ['Package holidays', 'Group trips', 'City breaks', 'Travel insurance'],
    ['Travel agency', 'Tour operator', 'Tour agency'],
    [
      'Check passport expiry dates before booking; many countries need six months left.',
      'Book school-holiday trips early for the best choice.',
    ],
  ),
  professional: profile(
    'consultant',
    'clients',
    ['Initial consultation', 'Advisory services', 'Document review', 'Ongoing support'],
    ['Consultant', 'Business management consultant', 'Professional services'],
    [
      'Send background documents before the first meeting so it starts with answers.',
      'Agree the scope and fee in writing before work starts.',
    ],
  ),
  entertainment: profile(
    'event venue',
    'audiences',
    ['Live events', 'Private hire', 'Party packages', 'Corporate events'],
    ['Event venue', 'Live music venue', 'Entertainment agency'],
    [
      'Post the event calendar for the month ahead every week.',
      'Show capacity, parking and step-free access details so organisers can plan.',
    ],
  ),
  home_services: profile(
    'plumber',
    'homeowners',
    ['Emergency repairs', 'Boiler service', 'Bathroom installation', 'Leak detection'],
    ['Plumber', 'Heating contractor', 'Handyman'],
    [
      'Know where your main water valve is before a leak happens.',
      'Book a boiler service before winter, when engineers are less busy.',
    ],
  ),
  pets: profile(
    'vet',
    'pet owners',
    ['Vaccinations', 'Health check-ups', 'Grooming', 'Dental care for pets'],
    ['Veterinarian', 'Pet groomer', 'Animal hospital'],
    [
      'Keep a record of vaccinations and bring it to every visit.',
      'Book grooming every six to eight weeks for long-haired breeds.',
    ],
  ),
  industrial: profile(
    'industrial supplier',
    'buyers',
    ['Equipment supply', 'Maintenance service', 'Spare parts', 'Installation'],
    ['Industrial equipment supplier', 'Wholesaler', 'Machine shop'],
    [
      'Keep a list of critical spare parts and reorder before stock runs out.',
      'Schedule maintenance during planned downtime, not after a breakdown.',
    ],
  ),
};

export function localGrowthIndustryProfile(industryCategory?: string | null): LocalGrowthIndustryProfile {
  const raw = (industryCategory ?? '').trim().toLowerCase();
  return PROFILES[raw] ?? PROFILES[raw.replace(/-/g, '_')] ?? PROFILES[raw.replace(/_/g, '-')] ?? PROFILES.professional;
}

export function hasLocalGrowthIndustryProfile(industryCategory: string): boolean {
  const raw = industryCategory.trim().toLowerCase();
  return Boolean(PROFILES[raw] ?? PROFILES[raw.replace(/-/g, '_')] ?? PROFILES[raw.replace(/_/g, '-')]);
}

/** Default search phrases for the city when the buyer gave none. */
export function defaultSearchPhrases(industryCategory: string | null | undefined, city: string): string[] {
  const p = localGrowthIndustryProfile(industryCategory);
  return [
    `${p.searchTerm} ${city}`,
    `${p.services[0]!.toLowerCase()} ${city}`,
    `${p.services[1]!.toLowerCase()} ${city}`,
    `best ${p.searchTerm} ${city}`,
    `${p.services[2]!.toLowerCase()} ${city}`,
  ];
}
