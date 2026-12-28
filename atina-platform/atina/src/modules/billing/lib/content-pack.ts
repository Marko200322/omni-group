/**
 * Monthly content pack — one paid month = one delivery of 4 blog articles, 8 social posts,
 * 4 Google Business Profile posts and a 4-week posting calendar.
 *
 * The client reviews and publishes the drafts; nothing here posts to their channels.
 * The template writer below is the no-AI path: it must stay publishable as-is
 * (no placeholders, English only) because client_text_hygiene scans every file.
 */
import { getIndustryCategory } from './category-pricing';

export const CONTENT_PACK_BASE_ID = 'content-pack';
export const CONTENT_PACK_ARTICLES = 4;
export const CONTENT_PACK_SOCIAL_POSTS = 8;
export const CONTENT_PACK_GBP_POSTS = 4;
export const CONTENT_PACK_MIN_ARTICLE_WORDS = 500;
const META_DESCRIPTION_MAX = 160;
const GBP_POST_MAX_CHARS = 1500;

export type ContentProfile = {
  /** Plural noun for the client's buyers, e.g. "patients". */
  audience: string;
  /** Singular noun for the kind of business, e.g. "dental or medical practice". */
  provider: string;
  /** What the buyer purchases, usable after "your", e.g. "treatment". */
  offer: string;
  /** The buyer's first contact, e.g. "first appointment". */
  firstStep: string;
  /** One question buyers in this industry ask before they decide. */
  question: string;
  /** Advice-sensitive industries: articles carry a general-information note. */
  regulated?: boolean;
  /** Donors give support instead of paying a price. */
  cause?: boolean;
};

const GENERIC_PROFILE: ContentProfile = {
  audience: 'clients',
  provider: 'service provider',
  offer: 'project',
  firstStep: 'first conversation',
  question: 'How soon can you start?',
};

const PROFILES: Record<string, ContentProfile> = {
  healthcare: { audience: 'patients', provider: 'medical or dental practice', offer: 'treatment', firstStep: 'first appointment', question: 'Can I book a check-up if I have not seen anyone in years?', regulated: true },
  legal: { audience: 'clients', provider: 'law firm', offer: 'legal matter', firstStep: 'first consultation', question: 'What does a first consultation cost?', regulated: true },
  retail: { audience: 'shoppers', provider: 'local shop', offer: 'purchase', firstStep: 'first visit', question: 'Can I reserve an item and pick it up later?' },
  hospitality: { audience: 'guests', provider: 'restaurant or venue', offer: 'booking', firstStep: 'first visit', question: 'Can you cater for dietary needs or a special occasion?' },
  construction: { audience: 'homeowners and businesses', provider: 'building contractor', offer: 'building project', firstStep: 'site visit', question: 'How long will my project take from quote to handover?' },
  education: { audience: 'families', provider: 'school', offer: 'enrolment', firstStep: 'open day', question: 'When does enrolment open and which documents do we need?' },
  finance: { audience: 'clients', provider: 'financial adviser', offer: 'financial plan', firstStep: 'first meeting', question: 'How are you paid for your advice?', regulated: true },
  logistics: { audience: 'shippers', provider: 'logistics partner', offer: 'shipment', firstStep: 'first quote', question: 'What information do you need to quote a shipment?' },
  beauty: { audience: 'clients', provider: 'salon', offer: 'appointment', firstStep: 'first appointment', question: 'How far in advance should I book?' },
  fitness: { audience: 'members', provider: 'gym or studio', offer: 'membership', firstStep: 'first session', question: 'Can I try a class before I sign up?' },
  agriculture: { audience: 'buyers', provider: 'farm', offer: 'order', firstStep: 'first order', question: 'Can I buy directly from the farm?' },
  automotive: { audience: 'drivers', provider: 'garage', offer: 'service or repair', firstStep: 'first visit', question: 'How long will my car be off the road?' },
  real_estate: { audience: 'buyers and sellers', provider: 'estate agent', offer: 'sale or purchase', firstStep: 'first valuation', question: 'How do you work out what my property is worth?' },
  manufacturing: { audience: 'buyers', provider: 'manufacturer', offer: 'production order', firstStep: 'first quote request', question: 'What is your minimum order quantity?' },
  technology: { audience: 'customers', provider: 'software provider', offer: 'rollout', firstStep: 'first demo', question: 'How long does it take to get set up?' },
  media: { audience: 'advertisers', provider: 'media company', offer: 'campaign', firstStep: 'first planning call', question: 'Who is your audience and how do you measure it?' },
  nonprofit: { audience: 'supporters', provider: 'charity', offer: 'support', firstStep: 'first donation or volunteer shift', question: 'How is my donation used?', cause: true },
  government: { audience: 'residents', provider: 'public office', offer: 'application', firstStep: 'first visit', question: 'Which documents do I need to bring?' },
  energy: { audience: 'homeowners and businesses', provider: 'energy installer', offer: 'installation', firstStep: 'site survey', question: 'How long does an installation take?' },
  travel: { audience: 'travellers', provider: 'travel company', offer: 'trip', firstStep: 'first planning call', question: 'What happens if I need to change my dates?' },
  professional: { audience: 'clients', provider: 'professional services firm', offer: 'engagement', firstStep: 'first meeting', question: 'How do you price your work?' },
  entertainment: { audience: 'guests', provider: 'events company', offer: 'event', firstStep: 'first planning call', question: 'How far ahead should we book?' },
  home_services: { audience: 'homeowners', provider: 'tradesperson', offer: 'job', firstStep: 'first visit', question: 'Do you charge for a quote?' },
  pets: { audience: 'pet owners', provider: 'vet or groomer', offer: 'visit', firstStep: 'first visit', question: 'What should I bring to the first visit?' },
  industrial: { audience: 'buyers', provider: 'industrial supplier', offer: 'order', firstStep: 'first quote request', question: 'Which certifications and standards do you work to?' },
  admin_support: { audience: 'business owners', provider: 'virtual assistant', offer: 'support work', firstStep: 'first call', question: 'How do you keep my information confidential?' },
  ai_data: { audience: 'teams', provider: 'data and AI specialist', offer: 'data project', firstStep: 'first call', question: 'What data do you need to get started?' },
  audio_music: { audience: 'artists and brands', provider: 'audio studio', offer: 'session', firstStep: 'first session', question: 'What should I bring to a session?' },
  business_consulting: { audience: 'business owners', provider: 'business consultant', offer: 'engagement', firstStep: 'first call', question: 'What does a typical engagement look like?' },
  community_moderation: { audience: 'community owners', provider: 'moderation team', offer: 'moderation service', firstStep: 'first call', question: 'Which hours and languages can you cover?' },
  creator_services: { audience: 'brands', provider: 'content creator', offer: 'collaboration', firstStep: 'first call', question: 'What does a sponsored post include?' },
  customer_service: { audience: 'businesses', provider: 'customer service team', offer: 'support contract', firstStep: 'first call', question: 'Which channels and hours can you cover?' },
  design_creative: { audience: 'clients', provider: 'designer', offer: 'design project', firstStep: 'first call', question: 'How many rounds of changes are included?' },
  development_it: { audience: 'businesses', provider: 'development partner', offer: 'software project', firstStep: 'first call', question: 'How do you estimate a project?' },
  ecommerce: { audience: 'shoppers', provider: 'online shop', offer: 'order', firstStep: 'first order', question: 'How long does delivery take and what does it cost?' },
  education_training: { audience: 'learners', provider: 'training provider', offer: 'course', firstStep: 'first lesson', question: 'Do I get a certificate at the end?' },
  engineering_architecture: { audience: 'clients', provider: 'architecture or engineering practice', offer: 'design project', firstStep: 'first meeting', question: 'Who takes care of permits and approvals?' },
  engineering_science: { audience: 'clients', provider: 'engineering consultancy', offer: 'technical project', firstStep: 'first meeting', question: 'How do you handle confidential data?' },
  finance_accounting: { audience: 'business owners', provider: 'accountant', offer: 'accounting work', firstStep: 'first meeting', question: 'Which records should I send before we meet?', regulated: true },
  hr_recruiting: { audience: 'employers', provider: 'recruitment agency', offer: 'hire', firstStep: 'first briefing', question: 'How are your fees calculated?' },
  legal_services: { audience: 'clients', provider: 'legal services provider', offer: 'legal matter', firstStep: 'first consultation', question: 'What does a first consultation cost?', regulated: true },
  localization: { audience: 'businesses', provider: 'translation agency', offer: 'translation', firstStep: 'first quote', question: 'Which languages do you cover?' },
  marketing: { audience: 'business owners', provider: 'marketing agency', offer: 'campaign', firstStep: 'first strategy call', question: 'How will we measure results?' },
  photography: { audience: 'clients', provider: 'photographer', offer: 'shoot', firstStep: 'first consultation', question: 'When will I receive my photos?' },
  product_project_management: { audience: 'teams', provider: 'project manager', offer: 'project', firstStep: 'first call', question: 'How do you report progress?' },
  real_estate_services: { audience: 'buyers and sellers', provider: 'property services firm', offer: 'property deal', firstStep: 'first meeting', question: 'What do you need from me to get started?' },
  sales: { audience: 'business owners', provider: 'sales partner', offer: 'sales engagement', firstStep: 'first call', question: 'How do you measure success?' },
  video_animation: { audience: 'brands', provider: 'video studio', offer: 'video', firstStep: 'first call', question: 'How long does a video take to make?' },
  web3: { audience: 'teams', provider: 'blockchain development team', offer: 'blockchain project', firstStep: 'first call', question: 'How do you approach security reviews?' },
  writing_translation: { audience: 'businesses', provider: 'writer', offer: 'writing project', firstStep: 'first brief', question: 'How do you match our tone of voice?' },
};

function profileKey(industryCategory?: string | null): string {
  return (industryCategory ?? '').trim().toLowerCase().replace(/-/g, '_');
}

export function contentProfileFor(industryCategory?: string | null): ContentProfile {
  return PROFILES[profileKey(industryCategory)] ?? GENERIC_PROFILE;
}

export function hasContentProfile(industryCategory?: string | null): boolean {
  return profileKey(industryCategory) in PROFILES;
}

export function contentIndustryLabel(industryCategory?: string | null): string {
  return getIndustryCategory(industryCategory ?? '')?.name ?? 'your industry';
}

function withArticle(noun: string): string {
  return /^[aeiou]/i.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function hashtag(label: string): string {
  return `#${label
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map(capitalize)
    .join('')}`;
}

export function slugify(title: string, maxLength = 80): string {
  const full = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (full.length <= maxLength) return full;
  const cut = full.slice(0, maxLength + 1);
  const atWord = cut.lastIndexOf('-');
  return (atWord > maxLength / 2 ? cut.slice(0, atWord) : cut.slice(0, maxLength)).replace(/-+$/g, '');
}

export function countWords(text: string): number {
  const words = text
    .replace(/[#>*_`|-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w));
  return words.length;
}

export function clampMetaDescription(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= META_DESCRIPTION_MAX) return clean;
  const cut = clean.slice(0, META_DESCRIPTION_MAX - 1);
  const atSpace = cut.lastIndexOf(' ');
  return `${(atSpace > 80 ? cut.slice(0, atSpace) : cut).replace(/[\s,.;:]+$/, '')}…`;
}

type WriterCtx = {
  client: string;
  industry: string;
  p: ContentProfile;
  aud: string;
  Aud: string;
  prov: string;
  aProv: string;
};

type TopicSection = { heading: string; paragraphs: string[] };

export type ContentTopic = {
  key: string;
  title: (w: WriterCtx) => string;
  meta: (w: WriterCtx) => string;
  /** Question-style opener for social posts. */
  hook: (w: WriterCtx) => string;
  /** One practical takeaway, used in posts. */
  tip: (w: WriterCtx) => string;
  /** "In this article we explain …" */
  explains: (w: WriterCtx) => string;
  tag: string;
  intro: (w: WriterCtx) => string;
  sections: (w: WriterCtx) => TopicSection[];
};

const TOPICS: ContentTopic[] = [
  {
    key: 'choose-provider',
    title: (w) => `How to choose the right ${w.prov}: questions to ask before you decide`,
    meta: (w) => `The questions that separate one ${w.prov} from another, so ${w.aud} can choose with confidence.`,
    hook: (w) => `Not sure how to compare one ${w.prov} with another?`,
    tip: () => 'Ask every option the same questions and write the answers down; comparing answers beats comparing websites.',
    explains: (w) => `the questions worth asking before you choose ${w.aProv}`,
    tag: '#Tips',
    intro: (w) =>
      `Most ${w.aud} only look for ${w.aProv} a few times, so it is hard to know what good looks like. Websites, prices and reviews can all look alike at first glance, and the real differences only show once the work has started. This guide walks through the questions that actually separate one ${w.prov} from another, so you can decide with confidence, whether you end up working with ${w.client} or with someone else.`,
    sections: (w) => [
      {
        heading: 'Start with what you need',
        paragraphs: [
          `Before you compare anyone, write down what you need help with, by when, and what a good result would look like for you. ${w.Aud} who start with a short written brief get more accurate answers and fewer surprises later. If you are not sure yet what you need, say so openly. A good ${w.prov} will help you shape the brief instead of pushing you towards the biggest option on the list.`,
        ],
      },
      {
        heading: 'Ask how they handle situations like yours',
        paragraphs: [
          `Ask for examples of a similar ${w.p.offer} they have handled recently, and what the outcome was. Listen for specifics: how long it took, what did not go to plan and how they dealt with it. Vague answers such as "we do everything" are a warning sign. At ${w.client}, we are happy to explain how we would approach your situation before you commit to anything.`,
        ],
      },
      {
        heading: w.p.cause ? 'Understand where the money goes' : 'Understand the price before you agree',
        paragraphs: [
          w.p.cause
            ? `Ask how support is used, how much reaches the people it is meant for, and how results are reported back to ${w.aud}. A clear, written answer is a good sign. Be careful with appeals that cannot explain what a gift achieves; trust is built on openness, not on urgency.`
            : `Ask what is included, what is not, and what could change the price along the way. A written quote that lists the steps protects both sides and makes it easy to compare offers fairly. Be careful with offers that look much cheaper than everyone else's; the difference often shows up later as extra charges, delays or rushed work.`,
        ],
      },
      {
        heading: 'Pay attention to communication',
        paragraphs: [
          `How quickly did they reply to your first message? Did they answer your actual question, or send a generic brochure? The way ${w.aProv} communicates before you sign is the best predictor of how they will communicate afterwards. Ask who your contact person will be, how you will hear about progress, and what happens if you need to reach someone urgently.`,
        ],
      },
      {
        heading: 'Questions to bring to your first conversation',
        paragraphs: [
          [
            '1. What would you recommend in my situation, and why?',
            w.p.cause
              ? '2. How is support used, and how do you report on it?'
              : '2. What exactly is included, and what would cost extra?',
            '3. How long will it take, and what could cause a delay?',
            '4. Who will I be dealing with day to day?',
            `5. ${w.p.question}`,
            '6. What happens if I am not happy with the result?',
          ].join('\n'),
          'Write the answers down. Comparing answers side by side makes the decision much easier than comparing websites or adverts.',
        ],
      },
      {
        heading: 'How to read reviews and recommendations',
        paragraphs: [
          `Reviews are useful, but read them for patterns rather than for the star rating alone. Look at how problems were handled, not only at praise. A recommendation from someone you trust, who had a similar ${w.p.offer}, is often worth more than many anonymous reviews.`,
        ],
      },
      {
        heading: 'The short version',
        paragraphs: [
          `Choose the ${w.prov} that understands your situation, explains the costs clearly and communicates well from the very first message. Price matters, but clarity and trust matter more over time. If you would like to talk it through, get in touch with ${w.client} and ask us the questions above. We will give you straight answers, even when the honest answer is that we are not the right fit for you.`,
        ],
      },
    ],
  },
  {
    key: 'price-factors',
    title: (w) =>
      w.p.cause ? `Where your support goes: how ${w.client} puts every gift to work` : `What affects the cost of your ${w.p.offer}, and how to plan for it`,
    meta: (w) =>
      w.p.cause
        ? `How ${w.client} uses donations and volunteer time, and how supporters can see the difference they make.`
        : `The main factors behind the cost of a ${w.p.offer}, and practical ways for ${w.aud} to plan a realistic budget.`,
    hook: (w) => (w.p.cause ? 'Ever wondered what happens after you give?' : `Why do two quotes for the same ${w.p.offer} look so different?`),
    tip: (w) =>
      w.p.cause
        ? 'Ask any charity how it reports on results; a clear answer is a good sign.'
        : `Ask for a written quote that lists each step of your ${w.p.offer}, so you can compare offers fairly.`,
    explains: (w) => (w.p.cause ? 'how support turns into results' : `what drives the cost of a ${w.p.offer}`),
    tag: '#Planning',
    intro: (w) =>
      w.p.cause
        ? `People who support ${w.client} often ask a simple question: what happens to my gift? It is a fair question, and you deserve a clear answer. This article explains how support is used, what it makes possible and how you can see the difference it makes over time.`
        : `"How much will it cost?" is usually the first question ${w.aud} ask, and the honest answer is that it depends. That can sound evasive, so this article explains what it actually depends on. Once you know the main factors, quotes become easier to compare and budgets become easier to plan.`,
    sections: (w) =>
      w.p.cause
        ? [
            {
              heading: 'What your support makes possible',
              paragraphs: [
                `Every donation and every volunteer hour goes into work that would not happen otherwise. Some support covers direct help for the people we serve. Some covers the things that keep that help running: training, equipment, transport and the basic costs of an organisation. Both matter, and we are open about the balance between them.`,
              ],
            },
            {
              heading: 'Why regular support matters',
              paragraphs: [
                `One-off gifts are welcome and valuable. Regular support, even a small amount, helps ${w.client} plan ahead, commit to longer projects and say yes to people who need help next month as well as today. If you are able to give regularly, it makes planning far more reliable.`,
              ],
            },
            {
              heading: 'Giving time instead of money',
              paragraphs: [
                `Not everyone can give money, and that is fine. Volunteering, sharing our updates and telling friends about the work all make a real difference. Many supporters start with a single volunteer shift and stay involved for years because they see the results first hand.`,
              ],
            },
            {
              heading: 'How we report back',
              paragraphs: [
                `Supporters should never have to guess what happened to their gift. We share regular updates on what was achieved, what it cost and what comes next. If you ever want more detail, ask us directly and we will answer as clearly as we can.`,
              ],
            },
            {
              heading: 'A short checklist before you give to any charity',
              paragraphs: [
                [
                  '1. Is it clear what the organisation does and for whom?',
                  '2. Does it explain how support is used?',
                  '3. Does it publish updates or results?',
                  '4. Can you reach a real person with questions?',
                  `5. ${w.p.question}`,
                ].join('\n'),
                `If the answers are clear, you can give with confidence. If they are not, it is fine to ask more questions first.`,
              ],
            },
            {
              heading: 'Small amounts add up',
              paragraphs: [
                `It is easy to think a small gift will not matter. In practice, most of the work ${w.client} does is funded by many people giving modest amounts. Together, those gifts cover the steady, everyday costs that keep help available, and they give us the confidence to plan beyond the next few weeks.`,
              ],
            },
            {
              heading: 'Why running costs are part of the work',
              paragraphs: [
                `Some people prefer their gift to go only to direct help. We understand that, but training volunteers, keeping records and planning ahead are what make direct help safe and reliable. A charity that spends nothing on running itself usually cannot sustain its work for long.`,
              ],
            },
            {
              heading: 'Questions supporters often ask',
              paragraphs: [
                `People often ask whether they can choose what their gift supports, whether they can change or stop a regular gift, and how they will hear about results. The answer to all three is that you should always be able to ask, and get a clear reply. We would rather explain our choices openly than have supporters wonder.`,
              ],
            },
            {
              heading: 'Get involved',
              paragraphs: [
                `If you would like to support ${w.client}, by giving, volunteering or simply spreading the word, get in touch. We are always glad to explain how your help will be used and to answer any questions before you decide.`,
              ],
            },
          ]
        : [
            {
              heading: 'Scope: what exactly needs to be done',
              paragraphs: [
                `The biggest factor is almost always scope. A small, clearly defined ${w.p.offer} costs less than one where the details are still open. The clearer you are about what you need, the more accurate the quote will be. If parts are uncertain, ask for those to be priced separately so you can see where the risk sits.`,
              ],
            },
            {
              heading: 'Time and urgency',
              paragraphs: [
                `Work that has to happen quickly, outside normal hours or in a busy season often costs more, because it means moving other commitments. If your timing is flexible, say so; it may open cheaper options. If it is not, it is better to know the effect on price up front than to be surprised later.`,
              ],
            },
            {
              heading: 'Experience and quality of materials or tools',
              paragraphs: [
                `An experienced ${w.prov} may charge more per hour but finish faster and with fewer problems. The same goes for materials, tools and equipment: the cheapest option is not always the cheapest over its lifetime. Ask what is behind the price, and what you would give up by choosing a lower one.`,
              ],
            },
            {
              heading: 'What is included, and what is not',
              paragraphs: [
                `Two quotes can look very different simply because they include different things. Check whether follow-up, changes, travel, documents or aftercare are part of the price. When you compare offers, compare like with like. A slightly higher quote that includes everything can be the better deal.`,
              ],
            },
            {
              heading: 'Changes along the way',
              paragraphs: [
                `Plans change, and some changes affect the price. Adding something halfway through, changing your mind on an earlier decision or discovering something unexpected can all add cost. Ask up front how changes are handled and priced, and agree that nothing extra is done without your approval. That single agreement prevents most billing disputes.`,
              ],
            },
            {
              heading: 'Location and access',
              paragraphs: [
                `Where the work happens can matter too. Travel time, access, parking, delivery or remote coordination all take time, and time is part of the price. If anything about your location or situation makes the work easier or harder, mention it early so the quote reflects reality.`,
              ],
            },
            {
              heading: 'Cheaper is not always cheaper',
              paragraphs: [
                `A lower price today can mean higher costs later if the work has to be redone, does not last or needs more follow-up. When you compare options, think about the whole life of your ${w.p.offer}, not only the first payment. Ask what usually goes wrong with cheaper approaches, and how likely that is in your case.`,
              ],
            },
            {
              heading: 'How to plan a realistic budget',
              paragraphs: [
                [
                  `1. Write down what you need and what a good result looks like.`,
                  '2. Ask for a written quote with the steps listed.',
                  '3. Ask which parts could change the price, and by how much.',
                  '4. Keep a small reserve for the unexpected.',
                  `5. ${w.p.question}`,
                ].join('\n'),
                `At ${w.client}, we explain our pricing before any work starts, and we tell you straight away if something changes. If you would like a quote, get in touch and tell us a little about your situation.`,
              ],
            },
          ],
  },
  {
    key: 'first-step',
    title: (w) => `Your ${w.p.firstStep} with ${w.client}: what to expect, step by step`,
    meta: (w) => `What happens at your ${w.p.firstStep} with ${w.client}, how long it takes and how to get the most out of it.`,
    hook: (w) => `Wondering what actually happens at your ${w.p.firstStep}?`,
    tip: (w) => `Bring your questions written down to your ${w.p.firstStep}; it is easy to forget them on the day.`,
    explains: (w) => `what happens at your ${w.p.firstStep}, step by step`,
    tag: '#WhatToExpect',
    intro: (w) =>
      `Doing something for the first time is easier when you know what is coming. Many ${w.aud} tell us they put off getting in touch simply because they did not know what the ${w.p.firstStep} would involve. This article walks you through it step by step, so you can arrive prepared and relaxed.`,
    sections: (w) => [
      {
        heading: 'Before: getting in touch',
        paragraphs: [
          `It starts with a short message or call. We will ask a few questions about your situation and what you are hoping for, and we will suggest a time that suits you. If anything needs to be prepared in advance, we will tell you then, so there are no surprises on the day.`,
        ],
      },
      {
        heading: `During: your ${w.p.firstStep}`,
        paragraphs: [
          `We begin by listening. You explain what you need, in your own words, and we ask questions to understand the details. Then we explain what we would recommend, what the options are and what each would involve. There is no pressure to decide on the spot; the goal is that you leave with a clear picture.`,
          `If something is not a good fit for us, we will say so and, where we can, point you to someone better suited. That honesty saves everyone time.`,
        ],
      },
      {
        heading: 'After: next steps in writing',
        paragraphs: [
          `After your ${w.p.firstStep}, you receive a short written summary: what we discussed, what we recommend, what it would cost and how long it would take. You can take your time to read it, ask follow-up questions and decide when you are ready.`,
        ],
      },
      {
        heading: 'How long it takes',
        paragraphs: [
          `Most of the time goes into understanding your situation properly, so plan for a relaxed conversation rather than a rushed one. If we need more information before we can recommend anything, we will tell you what is missing and how to get it. You will never be left guessing about what happens next.`,
        ],
      },
      {
        heading: 'Who you will meet',
        paragraphs: [
          `You will speak with someone who will actually be involved in your ${w.p.offer}, not a salesperson who disappears afterwards. That way, what you explain at the start is not lost along the way, and you know exactly who to contact with questions later.`,
        ],
      },
      {
        heading: 'How to get the most out of it',
        paragraphs: [
          [
            '1. Write down your questions in advance.',
            '2. Bring any documents, photos or examples that explain your situation.',
            '3. Think about your timing and your budget, even roughly.',
            `4. Ask us directly: ${w.p.question}`,
            '5. Take notes, or ask us to send the key points afterwards.',
          ].join('\n'),
        ],
      },
      {
        heading: 'Common worries, answered',
        paragraphs: [
          `"Will I be pushed into something?" No. You decide in your own time. "Is it a problem if I do not know exactly what I need?" Not at all; working that out together is part of the ${w.p.firstStep}. "What if my situation is unusual?" Tell us anyway. Even when the answer is that someone else is better placed to help, you will leave knowing more than when you arrived.`,
        ],
      },
      {
        heading: 'Ready when you are',
        paragraphs: [
          `If you have been putting it off, this is your sign to take the first step. Contact ${w.client}, tell us briefly what you need, and we will take it from there at a pace that suits you.`,
        ],
      },
    ],
  },
  {
    key: 'faq',
    title: (w) => `Answers to the questions ${w.aud} ask us most`,
    meta: (w) => `Straight answers from ${w.client} to the questions ${w.aud} ask most often, from cost and timing to what to prepare.`,
    hook: (w) => `Got a question about your ${w.p.offer}? You are probably not the only one.`,
    tip: () => 'If a question is holding you back, ask it; there is no such thing as a silly question before you commit.',
    explains: () => 'the questions we hear most, with straight answers',
    tag: '#FAQ',
    intro: (w) =>
      `Over time, the same questions come up again and again. That is a good thing: it means they matter to ${w.aud}. We have gathered the most common ones here, with straight answers. If your question is not on the list, contact ${w.client} and ask; we would rather answer it than have you wonder.`,
    sections: (w) => [
      {
        heading: w.p.question,
        paragraphs: [
          `It is one of the first things people ask, and the answer depends on your situation. When you get in touch, tell us a little about what you need and we will give you a clear answer for your case, in writing if you prefer. We would rather be precise than give a general answer that turns out not to apply to you.`,
        ],
      },
      {
        heading: w.p.cause ? 'How can I help if I cannot give money?' : 'How much will it cost?',
        paragraphs: [
          w.p.cause
            ? `There are many ways to help. You can volunteer, share our updates with friends or tell people about the work we do. Every one of those makes a difference, and many of our most committed supporters started exactly that way.`
            : `It depends mainly on the scope of your ${w.p.offer}, the timing and what needs to be included. We always explain the price before any work starts, and we tell you straight away if anything changes. No one should be surprised by a bill.`,
        ],
      },
      {
        heading: 'How long does it take?',
        paragraphs: [
          `Timing depends on what you need and on how busy the season is. We will give you a realistic timeline at the start and keep you updated as things move. If something could cause a delay, we will tell you early, together with what we are doing about it.`,
        ],
      },
      {
        heading: 'What do I need to prepare?',
        paragraphs: [
          `Usually very little. A short description of your situation, any relevant documents or photos, and an idea of your timing is enough to start. If we need anything else, we will ask for it clearly and explain why.`,
        ],
      },
      {
        heading: 'What if I am not happy with something?',
        paragraphs: [
          `Tell us as soon as possible. Most problems are easy to solve when they are raised early. We take feedback seriously and we would always rather fix something than have you leave unhappy.`,
        ],
      },
      {
        heading: 'Do you work with people in my situation?',
        paragraphs: [
          `Probably, but the best way to find out is to tell us about it. We work with many different ${w.aud}, and if your situation is outside what we do well, we will say so honestly and, where we can, suggest someone who is a better fit.`,
        ],
      },
      {
        heading: 'Will I always deal with the same person?',
        paragraphs: [
          `We do our best to keep one main contact for you from start to finish, so you do not have to repeat your story. If someone else needs to step in, for example during holidays, they will be briefed before they contact you.`,
        ],
      },
      {
        heading: 'Can I change my mind?',
        paragraphs: [
          `Yes. Until you approve a plan, nothing is fixed, and even afterwards we will talk through any change you want to make. Some changes affect the timing or the price; if so, we explain how before anything is done, so you can decide with the full picture.`,
        ],
      },
      {
        heading: 'How do I get started?',
        paragraphs: [
          `Contact ${w.client} by phone, email or through our website. Tell us briefly what you need, and we will suggest a next step, usually a ${w.p.firstStep}. There is no obligation, and you can ask as many questions as you like before you decide.`,
        ],
      },
      {
        heading: 'A quick summary',
        paragraphs: [
          [
            '1. Ask your questions early; nothing is too small.',
            '2. Expect a clear price and timeline before work starts.',
            '3. Prepare a short description of your situation.',
            '4. Raise any concern as soon as it comes up.',
          ].join('\n'),
        ],
      },
    ],
  },
  {
    key: 'mistakes',
    title: (w) => `Common mistakes ${w.aud} make, and how to avoid them`,
    meta: (w) => `The mistakes we see ${w.aud} make most often, and simple ways to avoid them and save time, money and stress.`,
    hook: (w) => `What do most ${w.aud} wish they had known sooner?`,
    tip: () => 'The most expensive mistake is usually waiting too long to ask for help.',
    explains: (w) => `the most common mistakes ${w.aud} make and how to avoid them`,
    tag: '#Advice',
    intro: (w) =>
      `After working with many ${w.aud}, we see the same mistakes come up again and again. None of them are about intelligence; they come from not having done this often before. Here are the most common ones, and simple ways to avoid them.`,
    sections: (w) => [
      {
        heading: 'Waiting too long',
        paragraphs: [
          `Small issues rarely stay small. Waiting until something becomes urgent usually means fewer options, higher costs and more stress. If something is on your mind, ask early. A short conversation now can save a lot of trouble later, even if the answer is that nothing needs to happen yet.`,
        ],
      },
      {
        heading: 'Choosing on price alone',
        paragraphs: [
          w.p.cause
            ? `When choosing where to give time or money, it is tempting to go with whoever asks loudest. A better question is who explains most clearly what your help achieves. Transparency matters more than urgency.`
            :           `The cheapest offer is tempting, but it often leaves things out that you will need anyway. Compare what is included, not just the final number. A slightly higher quote that covers everything is frequently the better deal over time.`,
        ],
      },
      {
        heading: 'Trying to decide everything at once',
        paragraphs: [
          `Big decisions feel overwhelming when every detail has to be settled on day one. Break the decision into steps: what needs to be decided now, what can wait and what depends on information you do not have yet. Taking it one step at a time leads to better choices and far less stress.`,
        ],
      },
      {
        heading: 'Relying on guesswork',
        paragraphs: [
          `Advice from friends, forums and search results can be a useful start, but it rarely fits your exact situation. Details that seem small can change the right answer completely. Use what you read to prepare good questions, then check the answers with someone who can see the whole picture.`,
        ],
      },
      {
        heading: 'Not explaining the full picture',
        paragraphs: [
          `It is natural to keep things short, but missing details lead to wrong assumptions. Share the background, the constraints and what you have already tried. The more ${w.aProv} knows, the better the advice and the fewer surprises along the way.`,
        ],
      },
      {
        heading: 'Skipping the written summary',
        paragraphs: [
          `Agreements made in conversation are easy to remember differently later. Ask for the key points in writing: what will be done, by when and for how much. It protects both sides and makes it easy to check progress.`,
        ],
      },
      {
        heading: 'Leaving no room for changes',
        paragraphs: [
          `Plans that only work if everything goes perfectly tend to break. Leave a little room in your timing and your budget for the unexpected. It costs nothing if all goes well, and it saves a lot of stress if something does change along the way.`,
        ],
      },
      {
        heading: 'Forgetting about what comes after',
        paragraphs: [
          `It is easy to focus only on getting the ${w.p.offer} done and forget about what follows: upkeep, follow-up questions or the next step. Ask about aftercare before you start, so you know what to expect and who to call once the main work is finished.`,
        ],
      },
      {
        heading: 'Not asking questions',
        paragraphs: [
          `Many ${w.aud} worry that a question will sound silly. It will not. Questions are how misunderstandings are caught early. A good ${w.prov} welcomes them and answers them patiently. One question we hear often: "${w.p.question}" If you have wondered the same, just ask.`,
        ],
      },
      {
        heading: 'A checklist to keep you on track',
        paragraphs: [
          [
            '1. Ask early, before small issues become urgent.',
            '2. Compare what is included, not only the price.',
            '3. Share the full picture, including constraints.',
            '4. Get the key points in writing.',
            '5. Keep asking questions until you are comfortable.',
          ].join('\n'),
          `If you would like a second opinion on your situation, contact ${w.client}. We are happy to help you avoid these mistakes, whether or not you end up working with us.`,
        ],
      },
    ],
  },
  {
    key: 'prepare',
    title: (w) => `How to prepare before you contact ${w.aProv}`,
    meta: (w) => `A short preparation guide for ${w.aud}: what to gather and decide before you contact ${w.aProv}, so the first talk is useful.`,
    hook: () => 'Ten minutes of preparation can save you weeks of back and forth.',
    tip: () => 'Before you get in touch, write down what you need, by when and roughly what you want to spend.',
    explains: (w) => `what to prepare before you contact ${w.aProv}`,
    tag: '#Preparation',
    intro: (w) =>
      `A little preparation makes the first conversation far more useful. You get better answers, clearer quotes and a faster start. This guide lists what to gather and think about before you contact ${w.aProv}, whether that is ${w.client} or anyone else.`,
    sections: (w) => [
      {
        heading: 'Describe your situation in a few sentences',
        paragraphs: [
          `Write down what is happening, what you need and why now. Keep it short and plain; there is no need for technical words. Three or four sentences are enough to give ${w.aProv} a clear starting point and to help you notice what matters most to you.`,
        ],
      },
      {
        heading: 'Gather what you already have',
        paragraphs: [
          `Documents, photos, previous quotes, notes from earlier conversations: anything that shows your situation saves time. You do not need everything, but the more context you share, the more precise the answer you get back.`,
        ],
      },
      {
        heading: 'Decide on timing',
        paragraphs: [
          `Is there a deadline, or is your timing flexible? Knowing this changes which options make sense and, often, what they cost. If there is a hard date, say so at the start, so everyone plans around it.`,
        ],
      },
      {
        heading: 'Know what matters most to you',
        paragraphs: [
          `Is speed most important, or cost, or the quality of the result? Most of the time you cannot have the best of all three, so it helps to know your priority before you start. Ranking them in advance makes every later decision quicker, because you already know which trade-off you are willing to make.`,
        ],
      },
      {
        heading: 'Decide who else needs to be involved',
        paragraphs: [
          `If a partner, colleague or family member will share the decision, involve them early. Decisions stall when someone important hears about the plan for the first time at the end. Agree who decides what, and who will be the main contact, so the conversation stays clear for everyone.`,
        ],
      },
      {
        heading: 'Choose how you prefer to communicate',
        paragraphs: [
          `Do you prefer phone calls, emails or meetings in person? Is there a time of day that suits you best? Saying so at the start makes the whole process smoother. It also helps ${w.aProv} send information in a form you will actually read, rather than in a format that gets lost.`,
        ],
      },
      {
        heading: 'Note what you have already tried',
        paragraphs: [
          `If you have already tried to solve the problem, write down what you did and what happened. It saves time, avoids repeating something that did not work and often points straight to the real cause. Even attempts that failed are useful information.`,
        ],
      },
      {
        heading: w.p.cause ? 'Think about how you want to help' : 'Think about your budget',
        paragraphs: [
          w.p.cause
            ? `Would you rather give money, time or skills? Once or regularly? There is no wrong answer; knowing your preference simply helps us suggest the way your support will have the most effect.`
            : `You do not need an exact figure, but a rough range helps ${w.aProv} suggest options that fit. It also avoids wasting time on proposals that were never realistic for you. A good ${w.prov} will be honest about what is possible within your range.`,
        ],
      },
      {
        heading: 'Prepare your questions',
        paragraphs: [
          [
            '1. What would you recommend, and why?',
            '2. What are the alternatives?',
            '3. How long will it take?',
            `4. ${w.p.question}`,
            '5. What do you need from me?',
          ].join('\n'),
          'Bring the list with you and tick the questions off as they are answered.',
        ],
      },
      {
        heading: 'Then get in touch',
        paragraphs: [
          `With these notes in hand, your first conversation will be shorter, clearer and more useful. When you are ready, contact ${w.client}; we will read your notes, ask anything that is missing and suggest a sensible next step.`,
        ],
      },
    ],
  },
  {
    key: 'how-we-work',
    title: (w) => `How we work at ${w.client}: a look behind the scenes`,
    meta: (w) => `How ${w.client} works with ${w.aud}, from the first message to the finished ${w.p.offer}, and what we care about.`,
    hook: (w) => `Ever wondered what happens behind the scenes at ${w.client}?`,
    tip: () => 'A clear process is a good sign; ask any provider to walk you through theirs.',
    explains: (w) => `how ${w.client} works, from first message to the finished ${w.p.offer}`,
    tag: '#BehindTheScenes',
    intro: (w) =>
      `People like to know who they are dealing with. So instead of another list of services, this article explains how we actually work at ${w.client}: what happens after you get in touch, how we keep you informed and what we care about most.`,
    sections: (w) => [
      {
        heading: 'It starts with listening',
        paragraphs: [
          `Every ${w.p.offer} is different, so we start by understanding yours. We ask about your situation, your timing and what a good result looks like for you. Only then do we suggest what to do. That way our advice fits your situation rather than a standard package.`,
        ],
      },
      {
        heading: 'A clear plan before anything starts',
        paragraphs: [
          `Before any work begins, you receive a clear plan: what will happen, in what order, by when and at what cost. If something is uncertain, we say so and explain how we will handle it. You approve the plan; nothing starts without your agreement.`,
        ],
      },
      {
        heading: 'Keeping you informed',
        paragraphs: [
          `You should never have to chase us for an update. We tell you when a step is done, when something needs your input and when anything changes. If there is a problem, you hear it from us first, together with what we propose to do about it.`,
        ],
      },
      {
        heading: 'When things do not go to plan',
        paragraphs: [
          `Even with careful planning, surprises happen. When they do, we stop, explain what we found and set out the options, including what each would cost and how long it would take. You decide how to proceed. We never add work or cost without your agreement, and we do not hide problems in the hope that nobody notices.`,
        ],
      },
      {
        heading: 'The people behind the work',
        paragraphs: [
          `Behind every ${w.p.offer} is a small team that takes pride in getting the details right. We keep learning, compare notes on what worked and what did not, and use that experience on the next job. When you work with ${w.client}, you benefit from everything we have learned with ${w.aud} before you.`,
        ],
      },
      {
        heading: 'Respecting your time and information',
        paragraphs: [
          `We keep appointments, reply when we say we will and treat anything you share with us as confidential. These are basic courtesies, but they matter, and they are part of how we want every ${w.p.offer} to feel.`,
        ],
      },
      {
        heading: 'How we use your feedback',
        paragraphs: [
          `At the end of each ${w.p.offer}, we ask what went well and what could have been better. That feedback is not a formality: it is how we decide what to change in the way we work. If you ever have a suggestion, we would genuinely like to hear it.`,
        ],
      },
      {
        heading: 'What we care about',
        paragraphs: [
          [
            '1. Honest advice, even when it means recommending less.',
            '2. Clear prices and no surprises.',
            '3. Doing the job properly rather than quickly.',
            '4. Being easy to reach when you need us.',
          ].join('\n'),
          `These are simple principles, but they shape every ${w.p.offer} we take on.`,
        ],
      },
      {
        heading: 'After the work is done',
        paragraphs: [
          `Our job does not end at the last step. We check that everything works as it should, answer follow-up questions and make sure you know what to do next. Many ${w.aud} come back to us later, and we want that to feel easy.`,
        ],
      },
      {
        heading: 'Talk to us',
        paragraphs: [
          `If this sounds like the way you would like to work, contact ${w.client}. Tell us briefly what you need. A common first question is "${w.p.question}" Ask it, or any other, and we will answer clearly.`,
        ],
      },
    ],
  },
  {
    key: 'after-care',
    title: (w) => (w.p.cause ? `After you give: staying involved with ${w.client}` : `After your ${w.p.offer}: how to get the most out of it`),
    meta: (w) =>
      w.p.cause
        ? `How supporters can stay involved with ${w.client} after a first gift or volunteer shift, and see what their help achieves.`
        : `What to do after your ${w.p.offer} so the result lasts: follow-up, simple checks and when to get back in touch.`,
    hook: (w) => (w.p.cause ? 'Your first gift is the start, not the end.' : `What happens after your ${w.p.offer} matters as much as the work itself.`),
    tip: () => 'Keep the written summary of what was done; it makes any follow-up faster and easier.',
    explains: (w) => (w.p.cause ? 'how to stay involved after your first gift' : `how to get the most out of your ${w.p.offer} afterwards`),
    tag: '#Aftercare',
    intro: (w) =>
      w.p.cause
        ? `Many people first support ${w.client} once and then wonder how to stay involved. This article explains the ways you can keep in touch, see what your help achieved and, if you wish, do more.`
        : `A good result is not only about the work itself; it is also about what happens afterwards. A few simple habits help ${w.aud} keep the benefit for longer and spot any issue early. Here is what we recommend after your ${w.p.offer}.`,
    sections: (w) => [
      {
        heading: 'Keep the paperwork',
        paragraphs: [
          w.p.cause
            ? `Keep the confirmation of your gift. It is useful for your own records and makes it easy for us to help if you have a question later.`
            : `Keep the written summary, invoices and any instructions you received. If something needs attention later, these make it much faster to understand what was done and what to do next.`,
          `If anything in the paperwork is unclear, ask ${w.client} to explain it. It is much easier to clear up a question now than months later.`,
        ],
      },
      {
        heading: 'Check in after a few weeks',
        paragraphs: [
          w.p.cause
            ? `After a few weeks, look at our updates to see what has happened since you gave. If you would like more detail on a particular project, just ask.`
            : `After a few weeks, take a moment to check that everything is as it should be. Small issues are easiest to fix early. If anything does not feel right, contact us; there is no need to wait until it becomes a bigger problem.`,
        ],
      },
      {
        heading: w.p.cause ? 'Follow the work over time' : 'Simple habits that make results last',
        paragraphs: [
          w.p.cause
            ? `Real change takes time. Following our updates over several months gives you a much clearer picture of what your support achieves than any single report. If a particular part of our work matters to you, tell us and we will make sure you hear about it.`
            : `Most results last longer with a little attention. Follow any care instructions you received, keep an eye out for early warning signs and write down anything unusual, with the date. Those notes make it much easier to diagnose a problem quickly if one ever appears.`,
        ],
      },
      {
        heading: 'Keep your contact details up to date',
        paragraphs: [
          `If your phone number, email or address changes, let us know. It sounds minor, but it is how we reach you with follow-up information, reminders or answers to questions you asked. Up-to-date details also make it much quicker to help you if anything needs attention later.`,
        ],
      },
      {
        heading: 'Tell us what changed',
        paragraphs: [
          w.p.cause
            ? `If your circumstances change, for example you can give more time, less money or want to support a different part of our work, just tell us. Support that fits your life is support that lasts, and we would much rather adjust than lose touch.`
            : `Situations change: new needs, new people involved, new deadlines. If something changes after your ${w.p.offer}, tell us early. It may make no difference at all, or it may mean a small adjustment now that avoids a bigger problem later.`,
        ],
      },
      {
        heading: 'Ask your questions while they are fresh',
        paragraphs: [
          `Questions often come up a few days after the work is finished, once you have had time to think. Write them down and send them together. There is no such thing as a question that comes too late, and a quick answer now can prevent a bigger misunderstanding later.`,
        ],
      },
      {
        heading: 'Know when to get back in touch',
        paragraphs: [
          [
            '1. When something changes or stops working as expected.',
            '2. When your situation changes and the original plan may no longer fit.',
            '3. When you have a question you did not think of at the time.',
            `4. When you are asking yourself: ${w.p.question}`,
          ].join('\n'),
        ],
      },
      {
        heading: 'Share your experience',
        paragraphs: [
          `If you were happy with how things went, a short review or a recommendation to a friend helps other ${w.aud} find us, and it means a lot to our team. If something could have gone better, tell us directly; we use that feedback to improve.`,
        ],
      },
      {
        heading: 'Plan the next step',
        paragraphs: [
          w.p.cause
            ? `Some supporters choose to give regularly, some volunteer, some help by spreading the word. Whatever suits you, we are grateful, and we will always keep you informed about what your help achieves.`
            : `Many ${w.aud} have a follow-up in mind: maintenance, a next phase or a related ${w.p.offer}. Planning it early usually means better timing and fewer surprises. We are happy to talk it through whenever you are ready.`,
        ],
      },
      {
        heading: 'We are here when you need us',
        paragraphs: [
          `Our relationship with ${w.aud} does not end when the work is done. Contact ${w.client} any time with questions, follow-ups or new plans, and we will help you take the next step with confidence.`,
        ],
      },
    ],
  },
  {
    key: 'signs-time',
    title: (w) => `Five signs it is time to talk to ${w.aProv}`,
    meta: (w) => `How ${w.aud} can tell it is time to talk to ${w.aProv}, and why acting early usually costs less than waiting.`,
    hook: (w) => `Not sure whether it is time to call ${w.aProv}?`,
    tip: () => 'If you have been thinking about it for weeks, that alone is a good reason to ask.',
    explains: (w) => `the signs that it is time to talk to ${w.aProv}`,
    tag: '#GoodToKnow',
    intro: (w) =>
      `It is not always obvious when to ask for help. Many ${w.aud} wait, hoping things will sort themselves out, and only get in touch when the situation has become urgent. Here are five signs that it is a good moment to talk to ${w.aProv}, before small issues turn into bigger ones.`,
    sections: (w) => [
      {
        heading: '1. You keep putting it off',
        paragraphs: [
          `If something has been on your to-do list for weeks, it is usually because it feels unclear or overwhelming. A short conversation can turn it into a simple plan with clear next steps. That alone often takes a weight off your mind.`,
        ],
      },
      {
        heading: '2. The same problem keeps coming back',
        paragraphs: [
          `Quick fixes that do not last are a sign that the underlying cause has not been addressed. ${capitalize(withArticle(w.prov))} can look at the bigger picture and suggest a solution that holds, rather than another temporary patch.`,
        ],
      },
      {
        heading: '3. You are not sure what your options are',
        paragraphs: [
          `When you do not know what is possible, it is hard to make a good decision. Talking to someone who deals with this every day gives you a clear view of the options, what each one involves and which fits your situation.`,
        ],
      },
      {
        heading: '4. Something has changed',
        paragraphs: [
          `A new situation, a new requirement or a change in plans can make an old arrangement unsuitable. It is worth checking whether what worked before still works now, ideally before the change catches up with you.`,
        ],
      },
      {
        heading: '5. You have a question you cannot answer',
        paragraphs: [
          `Sometimes it is one specific question, such as "${w.p.question}" If you cannot find a clear answer, ask someone who can give one. It takes minutes and can save a lot of guesswork.`,
        ],
      },
      {
        heading: 'A bonus sign: you are spending too much of your own time on it',
        paragraphs: [
          `If a task keeps taking hours you would rather spend elsewhere, that is a sign in itself. Your time has value. Handing the work to someone who does it every day often costs less than it seems once you count the evenings and weekends it would otherwise take.`,
        ],
      },
      {
        heading: 'Why waiting rarely helps',
        paragraphs: [
          `Waiting feels safe, but it usually narrows your options. Problems tend to grow, good dates get booked and decisions made under pressure are rarely the best ones. Talking early does not commit you to anything; it simply means that when you do decide, you decide with time on your side and the full picture in front of you.`,
        ],
      },
      {
        heading: 'What a first conversation is like',
        paragraphs: [
          `A first conversation is short and informal. You explain what is on your mind, we ask a few questions, and you get an honest view of whether anything needs to happen now, later or not at all. Sometimes the most useful outcome is simply knowing that everything is fine.`,
        ],
      },
      {
        heading: 'What to do next',
        paragraphs: [
          [
            '1. Write down what is on your mind in a few sentences.',
            '2. Note any deadline or timing that matters to you.',
            '3. Get in touch and ask for a short first conversation.',
          ].join('\n'),
          `If any of these signs sound familiar, contact ${w.client}. We will listen, give you an honest view and suggest a sensible next step, with no obligation.`,
        ],
      },
    ],
  },
  {
    key: 'diy-vs-pro',
    title: (w) => `Doing it yourself or working with ${w.aProv}: an honest comparison`,
    meta: (w) => `When it makes sense for ${w.aud} to handle things themselves, and when working with ${w.aProv} saves time and risk.`,
    hook: () => 'Should you do it yourself or bring in help? Here is an honest answer.',
    tip: () => 'Count your own time honestly; it is the cost most people forget.',
    explains: () => 'when doing it yourself makes sense and when it does not',
    tag: '#HonestAdvice',
    intro: (w) =>
      `Not everything needs a professional. Some ${w.aud} handle parts of their ${w.p.offer} themselves, and that can be the right choice. Other times, trying to do it alone costs more in time, stress and mistakes than it saves. This article offers an honest comparison so you can decide what makes sense for you.`,
    sections: (w) => [
      {
        heading: 'When doing it yourself can work',
        paragraphs: [
          `If the task is small, low-risk and you have the time and the information you need, doing it yourself can be perfectly reasonable. Many people enjoy learning something new. The key is being honest about the risk if something goes wrong, and about how much of your own time it will take.`,
        ],
      },
      {
        heading: 'When working with a professional pays off',
        paragraphs: [
          `If mistakes are expensive, rules apply, or the work needs experience you do not have, working with ${w.aProv} usually pays off. You gain speed, fewer surprises and someone to ask when something is unclear. You also get your own time back for things only you can do.`,
        ],
      },
      {
        heading: 'The hidden costs on both sides',
        paragraphs: [
          `Doing it yourself has hidden costs: your time, tools you may need to buy, and the risk of having to fix a mistake later. Working with a professional has a visible cost, but often fewer hidden ones. Comparing both honestly helps you see which is really cheaper in your case.`,
        ],
      },
      {
        heading: 'Be honest about your own time',
        paragraphs: [
          `Time spent learning, buying tools and fixing mistakes is time not spent on your work, your family or your rest. Estimate how many hours a task will really take you, then double it, because first attempts always take longer. Compare that with the cost of help. The answer is often clearer than you expect.`,
        ],
      },
      {
        heading: 'Rules, safety and responsibility',
        paragraphs: [
          `Some tasks come with rules, safety risks or responsibilities that are easy to overlook. If something goes wrong, who is responsible, and are you covered? When the answer is unclear, it is worth at least asking a professional before you start, even if you decide to do most of the work yourself.`,
        ],
      },
      {
        heading: 'Think about the long run',
        paragraphs: [
          `A result that lasts is usually worth more than one that was cheap at the start. Ask yourself how long the result needs to last and what it would cost to redo it. Sometimes doing it yourself is fine for a short-term fix, while a lasting solution is better left to someone who does it every day.`,
        ],
      },
      {
        heading: 'A middle way',
        paragraphs: [
          `It does not have to be all or nothing. Some ${w.aud} ask a professional to plan or check the work and do the rest themselves. Others do the simple parts and leave the tricky ones to an expert. Ask ${w.client} whether a split like this would work for your situation.`,
        ],
      },
      {
        heading: 'Questions to help you decide',
        paragraphs: [
          [
            '1. What happens if it goes wrong, and how costly would that be?',
            '2. How much of my own time will it really take?',
            '3. Do I have the information and tools I need?',
            `4. ${w.p.question}`,
          ].join('\n'),
          'If the honest answers make you hesitate, that is a useful signal.',
        ],
      },
      {
        heading: 'Our honest advice',
        paragraphs: [
          `If you can do it safely yourself, we will tell you so. If you cannot, we will explain why and what we would suggest instead. Contact ${w.client}, describe what you have in mind, and we will give you a straight answer.`,
        ],
      },
    ],
  },
  {
    key: 'seasonal-plan',
    title: (w) => `Planning ahead: a simple calendar for ${w.aud}`,
    meta: (w) => `A simple way for ${w.aud} to plan the year ahead, avoid busy-season delays and get things done at the right time.`,
    hook: () => 'Planning a few months ahead is the easiest way to avoid last-minute stress.',
    tip: () => 'Book the busy-season dates early; good slots go first.',
    explains: (w) => `how ${w.aud} can plan ahead and avoid busy-season delays`,
    tag: '#PlanAhead',
    intro: (w) =>
      `Many problems ${w.aud} run into are really timing problems: everyone wants the same thing at the same moment, and options shrink. A simple plan for the year ahead avoids most of that stress. Here is how to put one together in an afternoon.`,
    sections: (w) => [
      {
        heading: 'Know your busy and quiet seasons',
        paragraphs: [
          `Most businesses, including ours, have busier and quieter times of year. Asking about them is a smart move: in quiet periods, scheduling is easier and there is more time for detail. In busy periods, booking early becomes much more important.`,
        ],
      },
      {
        heading: 'Put the fixed dates in first',
        paragraphs: [
          `Start with what cannot move: deadlines, renewals, events and holidays. Then work backwards and note when you need to start each item to finish comfortably on time. This simple step prevents most last-minute rushes.`,
        ],
      },
      {
        heading: 'Spread the work out',
        paragraphs: [
          `If several things are due around the same time, see which can be done earlier. Spreading work across the year makes it easier to manage, easier on your budget and less stressful for everyone involved.`,
        ],
      },
      {
        heading: 'A simple quarterly checklist',
        paragraphs: [
          [
            '1. Review what is coming up in the next three months.',
            '2. Book anything that depends on busy-season availability.',
            '3. Check that earlier work is still in good shape.',
            `4. Note any question to ask your ${w.prov}, such as: ${w.p.question}`,
          ].join('\n'),
        ],
      },
      {
        heading: 'Leave room for the unexpected',
        paragraphs: [
          `No plan survives every surprise. Leave some slack in your calendar and your budget, so an unexpected issue does not knock everything else off course. A plan with breathing room is far more useful than a perfect one that breaks at the first change.`,
        ],
      },
      {
        heading: 'Plan your budget alongside your calendar',
        paragraphs: [
          `Timing and money are linked. When you know what is coming, you can spread costs across the year instead of facing several large bills at once. Note roughly what each planned item will cost next to its date, and you will see early whether anything needs to move.`,
        ],
      },
      {
        heading: 'Use the quiet months well',
        paragraphs: [
          `Quiet months are the best time for the jobs that keep slipping: reviewing what worked last year, tidying up paperwork and planning the next busy period. A few hours spent then can save days of rushing later. It is also when providers usually have the most time to talk through your plans in detail.`,
        ],
      },
      {
        heading: 'Review the plan regularly',
        paragraphs: [
          `A plan is only useful if it stays current. Set a short reminder every few months to look at it again: cross off what is done, move what has slipped and add anything new. Ten minutes each quarter keeps the whole year under control without turning planning into a chore.`,
        ],
      },
      {
        heading: 'Keep everything in one place',
        paragraphs: [
          `Dates, quotes, contacts and notes are much more useful when they are kept together. A single calendar or a simple shared document is enough. When something comes up, you will know at a glance what is already planned and who to call.`,
        ],
      },
      {
        heading: 'Let us help you plan',
        paragraphs: [
          `If you would like help planning the months ahead, contact ${w.client}. Tell us what is coming up, and we will suggest good timing for your ${w.p.offer} and anything else we can help with. A short conversation now can make the rest of the year much smoother.`,
        ],
      },
    ],
  },
  {
    key: 'myths',
    title: (w) => `Myths about ${w.p.cause ? 'giving' : `your ${w.p.offer}`} that cost ${w.aud} time and money`,
    meta: (w) => `Common myths ${w.aud} believe, why they are misleading and what is actually true, explained plainly by ${w.client}.`,
    hook: () => 'Some of the most common beliefs in this area are simply not true.',
    tip: () => 'When something sounds too good to be true, ask for the details in writing.',
    explains: (w) => `the myths that cost ${w.aud} time and money`,
    tag: '#MythBusting',
    intro: (w) =>
      `Every field has its myths: things everyone seems to know that turn out not to be true. Believing them can cost ${w.aud} time, money and peace of mind. Here are some of the most common ones we hear, and what is actually true.`,
    sections: (w) => [
      {
        heading: 'Myth: the cheapest option saves the most',
        paragraphs: [
          w.p.cause
            ? `Lower overheads sound good, but an organisation that cannot afford training, planning or reporting often achieves less with every gift. What matters is what your support actually achieves.`
            : `A low price can be genuine, but it often means something is missing: experience, materials, follow-up or time. Look at what is included and what it will cost over time, not just the first number on the quote.`,
        ],
      },
      {
        heading: 'Myth: it can always wait',
        paragraphs: [
          `Some things can wait, but many get harder and more expensive over time. Asking early does not commit you to anything; it simply tells you whether waiting is safe in your case.`,
        ],
      },
      {
        heading: 'Myth: you need to know exactly what you want first',
        paragraphs: [
          `You do not. Working out the right approach is part of what a good ${w.prov} does. Come with your situation and your questions; the plan can be shaped together.`,
        ],
      },
      {
        heading: 'Myth: asking questions makes you look inexperienced',
        paragraphs: [
          `The opposite is true. Good questions lead to better results and fewer misunderstandings. One we hear often is "${w.p.question}" It is a sensible question, and you deserve a clear answer to it.`,
        ],
      },
      {
        heading: 'Myth: all providers are basically the same',
        paragraphs: [
          `They are not. Experience, communication, honesty about costs and care after the work is done vary a lot. Those differences matter far more than they appear to at the start.`,
        ],
      },
      {
        heading: 'Myth: once it is done, you can forget about it',
        paragraphs: [
          `Very little stays perfect without any attention. A short check now and then, and a quick question when something seems off, keep small issues from growing. Knowing what to look out for after your ${w.p.offer} is part of a good result, and any good provider will tell you what that is.`,
        ],
      },
      {
        heading: 'Myth: the fastest option is always the best',
        paragraphs: [
          `Speed matters, but rushing can lead to mistakes that take longer to fix than doing it properly in the first place. Ask what a realistic timeline looks like and what would be cut to go faster. Then decide whether the trade-off is worth it for you.`,
        ],
      },
      {
        heading: 'Myth: online advice is always enough',
        paragraphs: [
          `Articles and forums, including this one, are a good starting point, but they cannot see your situation. General advice is written for the average case, and few situations are truly average. Use what you read to ask better questions, then get advice that fits your circumstances.`,
        ],
      },
      {
        heading: 'Myth: a professional will just sell you more',
        paragraphs: [
          `A good ${w.prov} earns trust by recommending what you actually need, which is sometimes less than you expected. If you ever feel pushed towards something, ask why it is needed and what would happen without it. A clear, patient answer is a good sign; pressure is not.`,
        ],
      },
      {
        heading: 'How to tell fact from myth',
        paragraphs: [
          [
            '1. Ask for the reasoning, not just the conclusion.',
            '2. Get important details in writing.',
            '3. Compare what is included, not just the price.',
            '4. Be wary of anything that sounds too good to be true.',
          ].join('\n'),
          `If you have heard something and are not sure whether it is true, ask ${w.client}. We will give you an honest answer, even when it is not the one you expected.`,
        ],
      },
    ],
  },
];

export const CONTENT_TOPIC_KEYS: readonly string[] = TOPICS.map((t) => t.key);

function writerCtx(clientName: string, industryCategory?: string | null): WriterCtx {
  const p = contentProfileFor(industryCategory);
  return {
    client: clientName.trim() || 'our team',
    industry: contentIndustryLabel(industryCategory),
    p,
    aud: p.audience,
    Aud: capitalize(p.audience),
    prov: p.provider,
    aProv: withArticle(p.provider),
  };
}

export type ContentArticle = {
  topicKey: string;
  title: string;
  slug: string;
  metaDescription: string;
  /** Markdown body without the H1 title. */
  body: string;
  wordCount: number;
  source: 'ai' | 'template';
};

export type ContentPostChannel = 'LinkedIn / Facebook' | 'Instagram' | 'Google Business Profile';

export type ContentPost = {
  week: number;
  date: string;
  channel: ContentPostChannel;
  text: string;
  articleSlug: string;
};

export type ContentCalendarEntry = {
  week: number;
  date: string;
  channel: 'Blog' | ContentPostChannel;
  item: string;
};

const REGULATED_NOTE =
  'This article is general information, not professional advice for your situation. Please get in touch so we can look at your circumstances properly.';

/** Topics not yet used for this client, in a stable order that varies by industry. */
export function pickFallbackTopics(
  industryCategory: string | null | undefined,
  usedTopicKeys: Iterable<string>,
  count = CONTENT_PACK_ARTICLES,
): ContentTopic[] {
  const used = new Set(usedTopicKeys);
  const seed = profileKey(industryCategory)
    .split('')
    .reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const offset = seed % TOPICS.length;
  const rotated = [...TOPICS.slice(offset), ...TOPICS.slice(0, offset)];
  return rotated.filter((t) => !used.has(t.key)).slice(0, count);
}

export function topicByKey(key: string): ContentTopic | undefined {
  return TOPICS.find((t) => t.key === key);
}

export function writeTemplateArticle(
  topic: ContentTopic,
  clientName: string,
  industryCategory?: string | null,
): ContentArticle {
  const w = writerCtx(clientName, industryCategory);
  const title = topic.title(w);
  const parts = [topic.intro(w), ''];
  for (const s of topic.sections(w)) {
    parts.push(`## ${s.heading}`, '', ...s.paragraphs.flatMap((p) => [p, '']));
  }
  if (w.p.regulated) parts.push(`_${REGULATED_NOTE}_`, '');
  const body = parts.join('\n').trim();
  return {
    topicKey: topic.key,
    title,
    slug: slugify(title),
    metaDescription: clampMetaDescription(topic.meta(w)),
    body,
    wordCount: countWords(body),
    source: 'template',
  };
}

/** Week k (1–4) starts on the first Monday after `from`. */
export function contentWeekStarts(from: Date): Date[] {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const dow = d.getUTCDay();
  const toMonday = ((8 - dow) % 7) || 7;
  d.setUTCDate(d.getUTCDate() + toMonday);
  return [0, 1, 2, 3].map((i) => new Date(d.getTime() + i * 7 * 86400000));
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86400000);
}

export function readableDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function topicForArticle(article: ContentArticle): ContentTopic | undefined {
  return topicByKey(article.topicKey);
}

function firstSentence(text: string): string {
  const plain = text.replace(/[#_*`>]/g, '').replace(/\s+/g, ' ').trim();
  const m = plain.match(/^(.{40,220}?[.!?])\s/);
  return (m ? m[1] : plain.slice(0, 200)).trim();
}

export function buildTemplatePosts(input: {
  clientName: string;
  industryCategory?: string | null;
  articles: ContentArticle[];
  weekStarts: Date[];
}): { social: ContentPost[]; gbp: ContentPost[] } {
  const w = writerCtx(input.clientName, input.industryCategory);
  const industryTag = hashtag(w.industry === 'your industry' ? 'SmallBusiness' : w.industry);
  const social: ContentPost[] = [];
  const gbp: ContentPost[] = [];
  input.articles.forEach((article, i) => {
    const week = i + 1;
    const start = input.weekStarts[i] ?? input.weekStarts[input.weekStarts.length - 1];
    const topic = topicForArticle(article);
    const hook = topic ? topic.hook(w) : firstSentence(article.metaDescription);
    const tip = topic ? topic.tip(w) : firstSentence(article.body);
    const explains = topic ? topic.explains(w) : article.title.toLowerCase();
    const topicTag = topic?.tag ?? '#Tips';
    social.push({
      week,
      date: isoDate(addDays(start, 2)),
      channel: 'LinkedIn / Facebook',
      text: `${hook} Our new article has practical answers for ${w.aud}: "${article.title}". ${tip} Read the full article on our website. ${industryTag} ${topicTag}`,
      articleSlug: article.slug,
    });
    social.push({
      week,
      date: isoDate(addDays(start, 4)),
      channel: 'Instagram',
      text: `${tip}\n\nNew on our blog: ${article.title}. Link in bio.\n\n${industryTag} ${topicTag} #SmallBusiness`,
      articleSlug: article.slug,
    });
    const gbpText = `${hook} ${tip} Our latest article explains ${explains}, with practical steps for ${w.aud}. Read "${article.title}" on our website, or contact ${w.client} with your questions.`;
    gbp.push({
      week,
      date: isoDate(addDays(start, 3)),
      channel: 'Google Business Profile',
      text: gbpText.slice(0, GBP_POST_MAX_CHARS),
      articleSlug: article.slug,
    });
  });
  return { social, gbp };
}

export function buildContentCalendar(input: {
  articles: ContentArticle[];
  social: ContentPost[];
  gbp: ContentPost[];
  weekStarts: Date[];
}): ContentCalendarEntry[] {
  const entries: ContentCalendarEntry[] = [];
  input.articles.forEach((a, i) => {
    const start = input.weekStarts[i] ?? input.weekStarts[input.weekStarts.length - 1];
    entries.push({ week: i + 1, date: isoDate(addDays(start, 1)), channel: 'Blog', item: a.title });
  });
  for (const p of [...input.social, ...input.gbp]) {
    const article = input.articles.find((a) => a.slug === p.articleSlug);
    entries.push({
      week: p.week,
      date: p.date,
      channel: p.channel,
      item: `Post about "${article?.title ?? p.articleSlug}"`,
    });
  }
  return entries.sort((a, b) => (a.date === b.date ? a.channel.localeCompare(b.channel) : a.date.localeCompare(b.date)));
}

function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildPostsCsv(posts: ContentPost[]): string {
  const header = ['week', 'suggested_date', 'channel', 'text', 'links_to_article'];
  const rows = [...posts]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((p) => [p.week, p.date, p.channel, p.text, p.articleSlug].map(csvCell).join(','));
  return `${[header.join(','), ...rows].join('\n')}\n`;
}

export function articleMarkdown(article: ContentArticle): string {
  return [
    '---',
    `title: ${JSON.stringify(article.title)}`,
    `slug: ${article.slug}`,
    `meta_description: ${JSON.stringify(article.metaDescription)}`,
    '---',
    '',
    `# ${article.title}`,
    '',
    article.body,
    '',
  ].join('\n');
}

/** Article body for the PDF, which prints text as-is: headings and emphasis without Markdown marks. */
export function articlePlainText(body: string): string {
  return body
    .replace(/^#{1,6}\s+(.+)$/gm, (_m, h: string) => h.toUpperCase())
    .replace(/^_(.+)_$/gm, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,;:!?]|$)/g, '$1$2');
}

/** Normalised title key used to detect repeats across months. */
export function titleKey(title: string): string {
  return slugify(title).replace(/-/g, '');
}

export type ContentPackHistory = {
  /** Count of earlier paid months already delivered for this client. */
  previousMonths: number;
  usedTopicKeys: string[];
  previousTitles: string[];
};

export const EMPTY_CONTENT_HISTORY: ContentPackHistory = {
  previousMonths: 0,
  usedTopicKeys: [],
  previousTitles: [],
};

/** Reads earlier months from completed fulfillment results (metadata.contentPack). */
export function contentHistoryFromResults(
  results: Array<{ paymentId: string; metadata?: Record<string, unknown> | null }>,
  currentPaymentId: string,
): ContentPackHistory {
  const usedTopicKeys = new Set<string>();
  const previousTitles: string[] = [];
  let previousMonths = 0;
  for (const r of results) {
    if (r.paymentId === currentPaymentId) continue;
    const pack = r.metadata?.contentPack as
      | { articleTitles?: unknown; topicKeys?: unknown }
      | undefined;
    if (!pack) continue;
    previousMonths += 1;
    if (Array.isArray(pack.topicKeys)) {
      for (const k of pack.topicKeys) if (typeof k === 'string') usedTopicKeys.add(k);
    }
    if (Array.isArray(pack.articleTitles)) {
      for (const t of pack.articleTitles) if (typeof t === 'string') previousTitles.push(t);
    }
  }
  return { previousMonths, usedTopicKeys: [...usedTopicKeys], previousTitles };
}
