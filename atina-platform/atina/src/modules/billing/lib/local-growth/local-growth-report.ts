import type { StructuredDeliverableDoc } from '../../service/deliverable-document-generator.service';
import { googleReviewLink } from './google-places';
import {
  buildProfilePosts,
  buildProfileSheet,
  buildReviewReplies,
  buildReviewRequestKit,
  buildServicePageDrafts,
  type ContentContext,
  type ProfilePost,
} from './local-growth-content';
import { localGrowthIndustryProfile } from './local-growth-industry';
import {
  SITE_SIGNAL_TOTAL,
  siteSignalCount,
  type LocalGrowthMeasurement,
  type LocalGrowthSnapshot,
} from './local-growth-measurement';
import type { LocalGrowthPlan } from './local-growth-plans';

export type LocalGrowthReportInput = {
  clientName: string;
  industryLabel: string;
  industryCategory?: string | null;
  plan: LocalGrowthPlan;
  measurement: LocalGrowthMeasurement;
  monthNumber: number;
  previous: LocalGrowthSnapshot | null;
  /** Order reference printed on the pack (binds the document to this payment). */
  orderRef?: string | null;
};

export type LocalGrowthReport = {
  doc: StructuredDeliverableDoc;
  period: string;
  posts: ProfilePost[];
  postsMarkdown: string;
};

const bullets = (items: string[]) => items.map((i) => `- ${i}`).join('\n');
const numbered = (items: string[]) => items.map((i, n) => `${n + 1}. ${i}`).join('\n');
const box = (done: boolean | null) => (done === true ? '[x]' : '[ ]');

export function periodOf(measuredAt: string): string {
  return measuredAt.slice(0, 7);
}

function fmtRating(r: number | null): string {
  return r == null ? 'no rating yet' : `${r.toFixed(1)} / 5`;
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

function positionLabel(p: number | null, checked: number): string {
  return p == null ? `not in the top ${checked || 20}` : `#${p}`;
}

function profileSection(m: LocalGrowthMeasurement, biz: string, city: string): string {
  if (m.status !== 'measured') {
    return [
      `Google did not answer our profile lookup for ${biz} this time, so this pack does not include profile numbers yet.`,
      'We re-run the measurement before this pack is released to you; if Google still does not answer, the pack is held and our team contacts you through the kickoff ticket.',
    ].join('\n');
  }
  const p = m.place;
  if (!p) {
    return [
      `We could not find a Google Business Profile for ${biz} in ${city}.`,
      m.candidates.length
        ? `Closest listings Google returned:\n${bullets(m.candidates.map((c) => `${c.name}${c.address ? ` — ${c.address}` : ''}`))}\nIf one of these is your business under another name, reply on the kickoff ticket and we will measure that listing next month.`
        : 'Google returned no similar listing.',
      '',
      'Without a profile you do not appear on Google Maps. Next steps:',
      numbered([
        'Go to business.google.com and search for your business name; claim it if it exists, otherwise create it.',
        'Choose the primary category from the optimization sheet in this pack.',
        'Verify the profile (Google offers video, phone or postcard verification depending on the business).',
        'Add hours, phone, website and at least 10 photos.',
        'Tell us on the kickoff ticket once it is live; next month we measure it.',
      ]),
    ].join('\n');
  }
  const rows: Array<[string, string]> = [
    ['Listing', `${p.name}${p.address ? `, ${p.address}` : ''}`],
    ['Rating', fmtRating(p.rating)],
    ['Reviews', String(p.reviewCount)],
    ['Phone on profile', p.phone ?? 'missing'],
    ['Website link', p.websiteUri ?? 'missing'],
    ['Opening hours', p.hasOpeningHours ? 'set' : 'missing'],
    ['Photos', p.photoCount >= 10 ? '10 or more' : String(p.photoCount)],
    ['Status', p.businessStatus === 'OPERATIONAL' || !p.businessStatus ? 'open' : p.businessStatus.toLowerCase().replace(/_/g, ' ')],
  ];
  const gaps = [
    !p.phone && 'add a phone number',
    !p.websiteUri && 'add your website link',
    !p.hasOpeningHours && 'add opening hours',
    p.photoCount < 10 && 'upload more recent photos (aim for at least 10)',
    p.reviewCount < 20 && 'collect more reviews with the request kit',
  ].filter(Boolean) as string[];
  return [
    `Measured on ${m.measuredAt.slice(0, 10)} from Google's public listing data.`,
    '',
    ...rows.map(([k, v]) => `- ${k}: ${v}`),
    '',
    gaps.length ? `Gaps to fix this month: ${gaps.join('; ')}.` : 'No basic profile gaps found. Keep posting and replying to reviews to stay active.',
    p.mapsUri ? `Your listing on Google Maps: ${p.mapsUri}` : '',
  ]
    .filter((l, i, a) => l !== '' || a[i - 1] !== '')
    .join('\n');
}

function rankingSection(m: LocalGrowthMeasurement, biz: string, city: string): string {
  if (m.status !== 'measured' || !m.rankings.length) {
    return `Google Maps positions for ${biz} could not be measured this time; they are re-run before release.`;
  }
  return [
    `Where ${biz} appears among Google's place results for each local search phrase in ${city}, checked on ${m.measuredAt.slice(0, 10)}:`,
    '',
    ...m.rankings.map(
      (r) =>
        `- "${r.phrase}": ${positionLabel(r.position, r.resultsChecked)}${
          r.leader ? ` (first other result: ${r.leader.name}, ${fmtRating(r.leader.rating)}, ${r.leader.reviewCount} reviews)` : ''
        }`,
    ),
    '',
    'How to read this: we use Google’s own place search for the phrase and city. Results a customer sees on a phone also depend on where they stand, so treat these as a consistent monthly benchmark rather than the exact position every customer sees.',
  ].join('\n');
}

function changesSection(m: LocalGrowthMeasurement, previous: LocalGrowthSnapshot | null, monthNumber: number): string {
  if (monthNumber <= 1 || !previous) {
    return [
      monthNumber <= 1
        ? 'This is your first month, so these numbers are your baseline.'
        : 'We did not find last month’s measurement, so these numbers are a new baseline.',
      'From the next paid month each pack compares rating, review count, photos, Google Maps positions and website signals with the previous month, so you can see what the posts, replies and review requests changed.',
    ].join(' ');
  }
  const p = m.place;
  const lines: string[] = [`Compared with ${previous.period} (month ${previous.monthNumber}):`];
  if (p && previous.found) {
    if (previous.reviewCount != null) lines.push(`- Reviews: ${previous.reviewCount} → ${p.reviewCount} (${signed(p.reviewCount - previous.reviewCount)})`);
    if (previous.rating != null && p.rating != null) lines.push(`- Rating: ${previous.rating.toFixed(1)} → ${p.rating.toFixed(1)}`);
    if (previous.photoCount != null && previous.photoCount < 10) lines.push(`- Photos: ${previous.photoCount} → ${p.photoCount >= 10 ? '10 or more' : p.photoCount}`);
  } else if (p && !previous.found) {
    lines.push('- Your Google profile is now found; last month it was not.');
  } else if (!p && previous.found) {
    lines.push('- Your Google profile was not found this month; please check it is still published.');
  }
  for (const r of m.rankings) {
    const before = previous.rankings.find((x) => x.phrase.toLowerCase() === r.phrase.toLowerCase());
    if (!before) continue;
    const a = before.position == null ? 'not in top 20' : `#${before.position}`;
    const b = r.position == null ? 'not in top 20' : `#${r.position}`;
    lines.push(`- "${r.phrase}": ${a} → ${b}`);
  }
  const site = siteSignalCount(m.site);
  if (site != null && previous.siteSignals != null) {
    lines.push(`- Website local signals: ${previous.siteSignals}/${SITE_SIGNAL_TOTAL} → ${site}/${SITE_SIGNAL_TOTAL}`);
  }
  if (lines.length === 1) lines.push('- No comparable numbers changed this month.');
  lines.push('', 'Changes on Google usually show after several weeks of steady posting and new reviews, so look at the trend over two to three months.');
  return lines.join('\n');
}

function siteSection(m: LocalGrowthMeasurement, biz: string, city: string): string {
  const s = m.site;
  if (!s) {
    return [
      `No website was given for ${biz} and the Google profile has no website link, so there was nothing to check.`,
      'A simple page with your services, phone, address and a map link helps both customers and Google. If you add a website later, tell us on the kickoff ticket and we check it next month.',
    ].join('\n');
  }
  if (!s.reachable) {
    return `We could not open ${s.url} this month, so the website checks were skipped. Please make sure the site is online; next month we check it again.`;
  }
  const items: Array<[boolean | null, string, string]> = [
    [s.localBusinessMarkup, 'Local business markup (schema.org) on the site', 'Add LocalBusiness structured data with your name, address, phone and opening hours.'],
    [s.phoneLink, 'Tap-to-call phone link', 'Make the phone number a tap-to-call link on every page.'],
    [s.phoneMatchesProfile, 'Phone number matches your Google profile', 'Use exactly the same phone number on the site and on Google.'],
    [s.addressMatchesProfile, 'Address matches your Google profile', 'Show the same street address as on Google, written the same way.'],
    [s.cityOnPage, `${city} mentioned on the site`, `Mention ${city} and the areas you serve in the text.`],
    [s.cityInTitle, `${city} in the homepage title`, `Put your main service and ${city} in the homepage title tag.`],
    [s.mapLink, 'Google Maps link or map on the site', 'Embed a Google map or link to your listing on the contact page.'],
    [s.reviewLink, 'Link that invites Google reviews', 'Add a "Review us on Google" link with the review link from this pack.'],
  ];
  const lines = items.filter(([ok]) => ok !== null).map(([ok, label]) => `${box(ok)} ${label}`);
  const fixes = items.filter(([ok]) => ok === false).map(([, , fix]) => fix);
  return [
    `Checked ${s.pagesChecked.length} page(s) of ${s.url}:`,
    ...lines,
    '',
    fixes.length ? `What to fix:\n${numbered(fixes)}` : 'All local signals we check are in place.',
  ].join('\n');
}

function postsSection(posts: ProfilePost[]): string {
  return [
    'Publish one post a week in your Google Business Profile (Add update). Each post is ready to copy; add a real photo from your business.',
    '',
    ...posts.map((p, i) =>
      [`Post ${i + 1} — ${p.angle}`, `Title: ${p.title}`, p.body, `Button: ${p.button}`, `Photo idea: ${p.photoIdea}`, ''].join('\n'),
    ),
  ]
    .join('\n')
    .trimEnd();
}

function postsMarkdown(posts: ProfilePost[], biz: string, period: string): string {
  return [
    `# Google Business Profile posts — ${biz} — ${period}`,
    '',
    'Copy each post into your profile (Add update). Publish one a week and add a real photo.',
    '',
    ...posts.map((p, i) =>
      [`## Post ${i + 1}: ${p.angle}`, '', `**Title:** ${p.title}`, '', p.body, '', `**Button:** ${p.button}`, '', `**Photo idea:** ${p.photoIdea}`, ''].join('\n'),
    ),
  ].join('\n');
}

export function buildLocalGrowthReport(input: LocalGrowthReportInput): LocalGrowthReport {
  const { measurement: m, plan, monthNumber } = input;
  const biz = m.intake.businessName;
  const city = m.intake.city;
  const period = periodOf(m.measuredAt);
  const profile = localGrowthIndustryProfile(input.industryCategory);
  const ctx: ContentContext = {
    businessName: biz,
    city,
    industryLabel: input.industryLabel,
    profile,
    monthNumber,
    period,
    siteUrl: m.intake.siteUrl ?? m.place?.websiteUri ?? null,
  };
  const posts = buildProfilePosts(ctx, plan.postsPerMonth);
  const replies = m.place ? buildReviewReplies(m.place.reviews, ctx) : [];
  const reviewLink = m.place ? googleReviewLink(m.place.id) : null;
  const ref = input.orderRef ? ` Order reference ${input.orderRef}.` : '';

  const actions: string[] = [];
  if (m.status === 'measured' && !m.place) actions.push('Claim or create your Google Business Profile (steps in the profile snapshot).');
  if (monthNumber <= 1) actions.push('Update your Google profile with the optimization sheet: description, categories and services.');
  actions.push(`Publish the ${posts.length} posts in this pack, one a week.`);
  if (replies.length) actions.push(`Reply to your ${replies.length} newest reviews using the drafts below (edit them to sound like you).`);
  actions.push(`Ask every customer this month for a Google review${monthNumber <= 1 ? ' using the review request kit' : ''}.`);
  const siteFixes = m.site?.reachable
    ? [m.site.localBusinessMarkup, m.site.phoneLink, m.site.cityInTitle, m.site.mapLink].filter((x) => x === false).length
    : 0;
  if (siteFixes) actions.push(`Fix the ${siteFixes} website item(s) marked [ ] in the website check.`);
  if (plan.servicePageDrafts) actions.push(`Publish the ${plan.servicePageDrafts} service page drafts on your website.`);
  actions.push('Reply on the kickoff ticket with any change to your hours, services or phone number.');

  const sections: StructuredDeliverableDoc['sections'] = [
    {
      heading: 'Your month at a glance',
      body: [
        `${plan.name} pack for ${biz} (${input.industryLabel}) in ${city}, month ${monthNumber}, period ${period}.${ref}`,
        '',
        m.place
          ? `Google profile: ${fmtRating(m.place.rating)} from ${m.place.reviewCount} reviews. Google Maps positions checked for ${m.rankings.length} phrase(s).`
          : m.status === 'measured'
            ? 'Google profile: not found on Google yet — the first job is to claim or create it.'
            : 'Google profile: measurement pending (re-run before release).',
        '',
        'Your action checklist for this month:',
        numbered(actions),
      ].join('\n'),
    },
    { heading: 'Google profile snapshot', body: profileSection(m, biz, city) },
    { heading: 'Google Maps positions', body: rankingSection(m, biz, city) },
    { heading: monthNumber <= 1 ? 'Baseline' : 'Changes since last month', body: changesSection(m, input.previous, monthNumber) },
    { heading: 'Website local signals', body: siteSection(m, biz, city) },
    { heading: `Google Business Profile posts for ${period}`, body: postsSection(posts) },
    {
      heading: 'Reply drafts for your newest reviews',
      body: replies.length
        ? [
            'Google shows up to five of the most relevant reviews; here is a reply draft for each. Edit the wording so it sounds like you, then reply from your Google profile.',
            '',
            ...replies.map((r, i) => `${i + 1}. ${r.reviewer}, ${r.rating}/5, ${r.when}:\n"${r.reply}"`),
          ].join('\n')
        : [
            `No Google reviews were returned for ${biz} this month, so there is nothing to reply to yet.`,
            'Use the review request kit to collect your first reviews. Reply to every new review within a few days; next month we include reply drafts for the newest ones.',
          ].join('\n'),
    },
  ];

  if (monthNumber <= 1) {
    const sheet = buildProfileSheet(ctx, m.place);
    sections.push({
      heading: 'Profile optimization sheet',
      body: [
        'Business description (paste into your profile):',
        sheet.description,
        '',
        `Suggested categories (primary first): ${sheet.categories.join(', ')}. Pick the closest match Google offers.`,
        '',
        'Services to list:',
        ...sheet.services.map((s) => `- ${s.name}: ${s.description}`),
        '',
        'Profile checklist:',
        ...sheet.checklist.map((c) => `${box(c.done)} ${c.item}`),
      ].join('\n'),
    });
    const kit = buildReviewRequestKit(ctx, reviewLink);
    sections.push({
      heading: 'Review request kit',
      body: [
        reviewLink
          ? `Your Google review link: ${reviewLink}`
          : 'Your Google review link: once your profile is live, open it on Google and choose "Ask for reviews" to copy the link, then use it in the messages below.',
        '',
        `Email subject: ${kit.email.subject}`,
        kit.email.body,
        '',
        `Text message: ${kit.sms}`,
        '',
        `Chat message: ${kit.messenger}`,
        '',
        `Counter card: ${kit.counterCard}`,
        '',
        'When to ask:',
        bullets(kit.timing),
        '',
        'Rules that keep your reviews safe on Google:',
        bullets(kit.rules),
      ].join('\n'),
    });
  }

  if (plan.competitors > 0) {
    const main = m.rankings[0];
    sections.push({
      heading: 'Competitor benchmark',
      body:
        m.status === 'measured' && m.competitors.length
          ? [
              `Top ${m.competitors.length} other places for "${main?.phrase ?? ''}" on ${m.measuredAt.slice(0, 10)}:`,
              ...m.competitors.map(
                (c) => `- #${c.position} ${c.name}: ${fmtRating(c.rating)}, ${c.reviewCount} reviews, website ${c.hasWebsite ? 'linked' : 'not linked'}`,
              ),
              m.place
                ? `- ${biz}: ${fmtRating(m.place.rating)}, ${m.place.reviewCount} reviews, ${positionLabel(main?.position ?? null, main?.resultsChecked ?? 20)}`
                : `- ${biz}: not found on Google yet`,
              '',
              m.place && m.competitors.some((c) => c.reviewCount > m.place!.reviewCount)
                ? `The leading places have more reviews than ${biz}. Steady review requests to every customer close that gap over a few months.`
                : `${biz} already matches the leading places on review count; keep posting weekly and replying to every review.`,
            ].join('\n')
          : `No competing places were returned for the main phrase this month, so there is no benchmark to show for ${city}. We check again next month.`,
    });
  }

  if (plan.servicePageDrafts > 0) {
    const pages = buildServicePageDrafts(ctx, plan.servicePageDrafts);
    sections.push({
      heading: 'Local service page drafts',
      body: [
        'Each draft is a page for your website. Keep the title, description and headings; replace the guidance sentences with facts only you know (prices, lead times, real guarantees).',
        '',
        ...pages.map((p, i) =>
          [
            `Page ${i + 1}: ${p.h1}`,
            `Meta title: ${p.metaTitle}`,
            `Meta description: ${p.metaDescription}`,
            `Intro: ${p.intro}`,
            ...p.sections.map((s) => `${s.heading}: ${s.body}`),
            'FAQ:',
            ...p.faq.map((f) => `- ${f.q} ${f.a}`),
            `Call to action: ${p.cta}`,
            '',
          ].join('\n'),
        ),
      ]
        .join('\n')
        .trimEnd(),
    });
  }

  sections.push({
    heading: 'What we do and what you do',
    body: [
      'We do each paid month:',
      bullets([
        'Measure your Google profile, Google Maps positions and website local signals',
        `Write ${plan.postsPerMonth} profile posts and reply drafts for your newest reviews`,
        ...(plan.competitors ? [`Benchmark the top ${plan.competitors} competing places`] : []),
        ...(plan.servicePageDrafts ? [`Draft ${plan.servicePageDrafts} local service pages`] : []),
        `Answer your questions on the kickoff ticket within ${plan.responseHours} business hours`,
      ]),
      '',
      'You do:',
      bullets([
        'Publish the posts and replies from your own Google profile',
        'Ask your customers for reviews with the kit',
        'Make the website changes (or ask your web person to)',
      ]),
      '',
      'Not included: logging into your Google profile, sending review requests for you, paid ads, removing reviews, and guaranteed positions. Google decides rankings; steady profile activity and reviews improve your chances but cannot force a position.',
      `Your plan renews by paying the next month; each paid month gets a fresh pack compared with this one.`,
    ].join('\n'),
  });

  return {
    doc: {
      title: `${plan.name} — ${period}`,
      subtitle: `${biz} · ${input.industryLabel} · ${city}${input.orderRef ? ` · ${input.orderRef}` : ''}`,
      sections,
    },
    period,
    posts,
    postsMarkdown: postsMarkdown(posts, biz, period),
  };
}
