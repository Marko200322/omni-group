/**
 * Ready-to-use Local Growth content built from the buyer's intake, the measured Google profile and
 * the industry profile. Deterministic: the same order always yields the same pack, and each month
 * rotates angles, services and tips so consecutive packs differ.
 */
import type { LocalGrowthIndustryProfile } from './local-growth-industry';
import type { PlaceDetails, PlaceReview } from './google-places';

export type ProfilePost = {
  angle: string;
  title: string;
  body: string;
  button: string;
  photoIdea: string;
};

export type ContentContext = {
  businessName: string;
  city: string;
  industryLabel: string;
  profile: LocalGrowthIndustryProfile;
  /** 1-based paid month of this subscription. */
  monthNumber: number;
  /** YYYY-MM of the pack. */
  period: string;
  siteUrl: string | null;
};

const SEASONS: Record<number, { label: string; hook: string }> = {
  1: { label: 'New year', hook: 'Many people plan their year in January' },
  2: { label: 'Late winter', hook: 'Late winter is a good time to book before the spring rush' },
  3: { label: 'Spring', hook: 'Spring is when many people sort out what they put off over winter' },
  4: { label: 'Spring', hook: 'April brings longer days and busier diaries' },
  5: { label: 'Early summer', hook: 'May is the last calm month before the summer peak' },
  6: { label: 'Summer', hook: 'Summer schedules fill up quickly' },
  7: { label: 'Summer', hook: 'Holiday weeks change opening times and plans' },
  8: { label: 'Late summer', hook: 'Late summer is the time to prepare for September' },
  9: { label: 'Autumn', hook: 'September is back-to-routine month' },
  10: { label: 'Autumn', hook: 'October is the right time to prepare for winter' },
  11: { label: 'Late autumn', hook: 'November is the last chance to book before the year-end rush' },
  12: { label: 'Year end', hook: 'December diaries fill up fast' },
};

const ANGLES = [
  'service',
  'tip',
  'season',
  'question',
  'team',
  'area',
  'reviews',
  'getting-started',
] as const;

function at<T>(list: readonly T[], i: number): T {
  return list[((i % list.length) + list.length) % list.length]!;
}

function monthOf(period: string): number {
  const m = Number(period.slice(5, 7));
  return m >= 1 && m <= 12 ? m : 1;
}

function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 12)).trimEnd()}…`;
}

function lc(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function buildPost(ctx: ContentContext, angle: (typeof ANGLES)[number], i: number): ProfilePost {
  const { businessName: biz, city, profile: p } = ctx;
  const service = at(p.services, ctx.monthNumber + i);
  const season = SEASONS[monthOf(ctx.period)]!;
  const contact = ctx.siteUrl ? 'Tap the button to see details on our website or call us.' : 'Call us or send a message from this profile.';
  switch (angle) {
    case 'service':
      return {
        angle: 'Service spotlight',
        title: clip(`${service} in ${city}`, 58),
        body: `${service} is one of the services ${p.customers} in ${city} ask ${biz} about most. We explain the options, the time it takes and the price before any work starts, so there are no surprises. ${contact}`,
        button: ctx.siteUrl ? 'Learn more' : 'Call now',
        photoIdea: `A recent photo of ${lc(service)} work or the result, taken by your team (no stock photos).`,
      };
    case 'tip':
      return {
        angle: 'Practical tip',
        title: clip(`A quick tip from ${biz}`, 58),
        body: `${at(p.tips, ctx.monthNumber + i)} Questions about your own situation? ${biz} in ${city} is happy to help. ${contact}`,
        button: 'Call now',
        photoIdea: 'A team member showing the tip in practice, or a clear close-up that illustrates it.',
      };
    case 'season':
      return {
        angle: `${season.label} reminder`,
        title: clip(`${season.label} at ${biz}`, 58),
        body: `${season.hook}. If you need help with ${lc(service)}, now is a good moment to get in touch with ${biz} in ${city} and pick a time that suits you. ${contact}`,
        button: ctx.siteUrl ? 'Learn more' : 'Call now',
        photoIdea: `A seasonal photo from your premises or a recent ${lc(service)} job.`,
      };
    case 'question':
      return {
        angle: 'Question answered',
        title: clip(`How does ${lc(service)} work?`, 58),
        body: `${p.customers.charAt(0).toUpperCase() + p.customers.slice(1)} often ask us how ${lc(service)} works. At ${biz} it starts with a short conversation about what you need, then you get a clear plan and price, and we agree a time. If anything changes along the way, we tell you before it happens. ${contact}`,
        button: 'Call now',
        photoIdea: 'A photo of the first conversation or the workspace where it happens.',
      };
    case 'team':
      return {
        angle: 'Meet the team',
        title: clip(`The people behind ${biz}`, 58),
        body: `Behind every ${lc(service)} at ${biz} is a team that knows ${city} well. This month we want to say thank you to our ${p.customers} for their trust. Say hello next time you visit or call. ${contact}`,
        button: 'Call now',
        photoIdea: 'A natural photo of the team at work (ask everyone for consent before posting).',
      };
    case 'area':
      return {
        angle: 'Local area',
        title: clip(`Serving ${city} and nearby`, 58),
        body: `${biz} serves ${p.customers} across ${city} and the surrounding area. Whether you need ${lc(at(p.services, i))} or ${lc(at(p.services, i + 1))}, you get a local team that is easy to reach. ${contact}`,
        button: ctx.siteUrl ? 'Learn more' : 'Call now',
        photoIdea: `Your storefront, vehicle or a recognisable spot in ${city}.`,
      };
    case 'reviews':
      return {
        angle: 'Thank you for reviews',
        title: clip(`Thank you, ${city}`, 58),
        body: `Every review helps other ${p.customers} in ${city} choose with confidence. Thank you to everyone who shared their experience with ${biz}. If we have helped you recently, we would be grateful for a few honest words on Google.`,
        button: 'Learn more',
        photoIdea: 'A thank-you photo of the team or a screenshot of a recent review (with the reviewer’s first name only).',
      };
    default:
      return {
        angle: 'Getting started',
        title: clip(`Getting started with ${biz}`, 58),
        body: `New to ${biz}? Getting started is simple: 1. Call or message us with what you need. 2. We suggest the right option and give you a clear price. 3. We agree a time that suits you in ${city}. ${contact}`,
        button: 'Call now',
        photoIdea: 'Your entrance or reception, so first-time visitors recognise it.',
      };
  }
}

export function buildProfilePosts(ctx: ContentContext, count: number): ProfilePost[] {
  const offset = (ctx.monthNumber - 1) * count;
  return Array.from({ length: count }, (_, i) => buildPost(ctx, at(ANGLES, offset + i), offset + i));
}

export type ReviewReplyDraft = {
  rating: number;
  when: string;
  reviewer: string;
  reply: string;
};

const POSITIVE_REPLIES = [
  (name: string, biz: string, service: string) =>
    `Thank you${name ? `, ${name}` : ''}! We are glad you were happy with ${service}. It means a lot to the whole ${biz} team, and we look forward to seeing you again.`,
  (name: string, biz: string) =>
    `Thank you for taking the time to write this${name ? `, ${name}` : ''}. Reviews like yours help other people find ${biz}. See you next time!`,
  (name: string, biz: string, service: string) =>
    `${name ? `${name}, thank` : 'Thank'} you for the kind words. Our team works hard on every ${service} and your feedback made our day. — ${biz}`,
];

export function buildReviewReplies(
  reviews: readonly PlaceReview[],
  ctx: Pick<ContentContext, 'businessName' | 'profile' | 'monthNumber'>,
): ReviewReplyDraft[] {
  return reviews.slice(0, 5).map((r, i) => {
    const name = r.authorFirstName ?? '';
    const service = lc(at(ctx.profile.services, ctx.monthNumber + i));
    let reply: string;
    if (r.rating >= 4) {
      reply = at(POSITIVE_REPLIES, ctx.monthNumber + i)(name, ctx.businessName, service);
    } else if (r.rating === 3) {
      reply = `Thank you for your feedback${name ? `, ${name}` : ''}. We are glad parts of your visit went well and we want to get the rest right too. Please call or message ${ctx.businessName} so we can hear what we could have done better.`;
    } else {
      reply = `${name ? `${name}, we` : 'We'} are sorry your experience with ${ctx.businessName} did not meet your expectations. This is not the standard we aim for. Please contact us directly so we can understand what happened and put it right.`;
    }
    return {
      rating: r.rating,
      when: r.relativeTime ?? 'recently',
      reviewer: name || 'A Google user',
      reply,
    };
  });
}

export type ReviewRequestKit = {
  reviewLink: string | null;
  email: { subject: string; body: string };
  sms: string;
  messenger: string;
  counterCard: string;
  rules: string[];
  timing: string[];
};

export function buildReviewRequestKit(
  ctx: Pick<ContentContext, 'businessName' | 'city' | 'profile'>,
  reviewLink: string | null,
): ReviewRequestKit {
  const link = reviewLink ?? '(your Google review link)';
  const biz = ctx.businessName;
  return {
    reviewLink,
    email: {
      subject: `How was your experience with ${biz}?`,
      body: [
        'Hello,',
        '',
        `Thank you for choosing ${biz}. If you have a minute, we would be grateful if you shared your honest experience on Google. It helps other ${ctx.profile.customers} in ${ctx.city} find us.`,
        '',
        `Leave a review: ${link}`,
        '',
        `Thank you,`,
        `The ${biz} team`,
      ].join('\n'),
    },
    sms: clip(`Thanks for choosing ${biz}! Would you share your honest experience on Google? ${link}`, 300),
    messenger: `Hi! Thank you for choosing ${biz}. If you have a moment, an honest review on Google would really help us: ${link}`,
    counterCard: `Happy with ${biz}? Tell others on Google. Scan the code or visit ${link}`,
    rules: [
      'Ask every customer, not only the ones you expect to be happy (selective asking is review gating and breaks Google policy).',
      'Never offer discounts, gifts or prizes in exchange for a review.',
      'Do not write reviews for your own business or ask staff, friends or family to do so.',
      'Do not ask for reviews in bulk from a list of people who never used the service.',
      'Reply to every review, positive or negative, within a few days.',
    ],
    timing: [
      'Ask on the same day the work is finished or the visit ends, while the experience is fresh.',
      'Send one reminder after three to five days if there is no review; never more than one.',
      'Hand the counter card over at payment or pickup.',
    ],
  };
}

export type ProfileSheet = {
  description: string;
  categories: string[];
  services: Array<{ name: string; description: string }>;
  checklist: Array<{ item: string; done: boolean | null }>;
};

export function buildProfileSheet(ctx: ContentContext, place: PlaceDetails | null): ProfileSheet {
  const { businessName: biz, city, profile: p } = ctx;
  const description = clip(
    `${biz} is a local ${p.searchTerm} in ${city}, serving ${p.customers} with ${p.services
      .slice(0, 3)
      .map(lc)
      .join(', ')} and more. We explain options and prices before any work starts and keep you updated along the way. Call us, message us here or visit us in ${city}.`,
    750,
  );
  return {
    description,
    categories: [...p.categories],
    services: p.services.map((s) => ({
      name: s,
      description: clip(`${s} for ${p.customers} in ${city}, with a clear price agreed before we start.`, 300),
    })),
    checklist: [
      { item: 'Business name matches your signage exactly (no extra keywords)', done: null },
      { item: 'Primary category set to the closest match from the list above', done: null },
      { item: 'Opening hours filled in, including holiday hours', done: place ? place.hasOpeningHours : null },
      { item: 'Phone number on the profile', done: place ? Boolean(place.phone) : null },
      { item: 'Website link on the profile', done: place ? Boolean(place.websiteUri) : null },
      { item: 'At least 10 recent photos (outside, inside, team, work)', done: place ? place.photoCount >= 10 : null },
      { item: 'Business description filled in (use the draft above)', done: null },
      { item: 'Services list filled in (use the list above)', done: null },
    ],
  };
}

export type ServicePageDraft = {
  service: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  intro: string;
  sections: Array<{ heading: string; body: string }>;
  faq: Array<{ q: string; a: string }>;
  cta: string;
};

export function buildServicePageDrafts(ctx: ContentContext, count: number): ServicePageDraft[] {
  const { businessName: biz, city, profile: p } = ctx;
  const offset = (ctx.monthNumber - 1) * count;
  return Array.from({ length: count }, (_, i) => {
    const service = at(p.services, offset + i);
    const s = lc(service);
    return {
      service,
      metaTitle: clip(`${service} in ${city} | ${biz}`, 60),
      metaDescription: clip(
        `${service} in ${city} from ${biz}. Clear prices agreed before we start, a local team and an easy way to get in touch. Call or message us today.`,
        155,
      ),
      h1: `${service} in ${city}`,
      intro: `Looking for ${s} in ${city}? ${biz} helps ${p.customers} across ${city} and nearby with ${s}, explained in plain words and priced before any work starts.`,
      sections: [
        {
          heading: `What our ${s} includes`,
          body: `Describe in three to five short points what a customer gets with ${s} at ${biz}: what happens first, what is included in the price and what is extra. Use the words your customers use on the phone.`,
        },
        {
          heading: `Why ${p.customers} in ${city} choose ${biz}`,
          body: `Add two or three reasons that are true for your business (for example how quickly you respond, how long you have served ${city}, or a guarantee you really offer), and one short quote from a real Google review.`,
        },
        {
          heading: 'Areas we cover',
          body: `List ${city} and the neighbourhoods or nearby towns you really serve. Only list places you would travel to or where customers come from.`,
        },
      ],
      faq: [
        { q: `How much does ${s} cost in ${city}?`, a: `Give your real price range or what it depends on, and say that ${biz} confirms the price before starting.` },
        { q: `How soon can ${biz} help?`, a: 'State your usual lead time and whether you take urgent requests.' },
        { q: `Do you serve areas outside ${city}?`, a: 'List the nearby areas you cover, or say clearly that you do not.' },
      ],
      cta: `Call ${biz} or send a message to ask about ${s} in ${city}.`,
    };
  });
}
