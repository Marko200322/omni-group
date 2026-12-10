import { getIndustryCategory } from './category-pricing';
import { DELIVERABLE_CATALOG } from './deliverable-catalog';
import { fixPublicAcronyms, formatPublicTitle } from './industry-catalog';
import {
  bindWorkFrame,
  framesForCategory,
  hashSlug,
  nicheWorkNoun,
  pickDistinct,
} from './industry-copy';
import { recommendSkusForIndustry } from './industry-sku-map';
import { isRegulatedIndustryCategory } from './regulated-founding-partner';
import { SAAS_PLANS } from './saas-plans';

/** Simple public-English a/an (vowel letter → an). */
export function indefiniteArticle(phrase: string): 'a' | 'an' {
  const letter = phrase.trim().match(/[a-z]/i)?.[0]?.toLowerCase() ?? 'x';
  return 'aeiou'.includes(letter) ? 'an' : 'a';
}

export function withIndefiniteArticle(phrase: string): string {
  const trimmed = phrase.trim();
  return `${indefiniteArticle(trimmed)} ${trimmed}`;
}

const ANGLE_FRAMES = [
  'a workspace that keeps {work} on one shared record',
  'a client portal {work} buyers can actually log into',
  'AI drafts that stay inside the {work} operating process',
  'expert services when {work} needs a human to implement the next step',
  'subscription plans that match how {work} teams actually ship',
  'one source of truth for {work} — orders, files, and invoices',
  'scoped delivery packs (setup, audit, or growth) sized for {work}',
  'billing and delivery status that {work} clients can see without chasing email',
];

function isGenericCatalogBlurb(text: string): boolean {
  return /end-to-end delivery for .+: crm, automations, lead gen/i.test(text);
}

function deliverableName(id: string): string {
  return DELIVERABLE_CATALOG.find((d) => d.id === id)?.name ?? id;
}

export function buildVerticalLandingCopy(input: {
  slug: string;
  name: string;
  category: string;
  valueProp?: string | null;
}) {
  const seed = hashSlug(input.slug);
  const category = getIndustryCategory(input.category)?.name ?? input.category.replace(/_/g, ' ');
  const name = formatPublicTitle(input.name);
  const work = nicheWorkNoun(input.name);
  const frames = framesForCategory(input.category);
  const selectedFrames = pickDistinct(frames.length ? frames : [`{work} work has no shared record`], seed, 4);
  const pains = selectedFrames
    .slice(0, 3)
    .map((frame) => `${category} teams see that ${bindWorkFrame(frame, work)}`);
  const pain = bindWorkFrame(selectedFrames[selectedFrames.length - 1] ?? '{work} work has no shared record', work);
  const angle = bindWorkFrame(ANGLE_FRAMES[seed % ANGLE_FRAMES.length] as string, work);

  const recs = recommendSkusForIndustry(input.category);
  const top = recs[seed % Math.max(recs.length, 1)] ?? {
    id: 'setup-quick',
    why: 'Give staff and clients one portal for files, billing, and status.',
  };
  const topName = deliverableName(top.id);
  const launch = SAAS_PLANS[0];

  const closers = [
    `When ${work} needs a done-for-you step, start with ${topName}: ${top.why}`,
    `Add ${withIndefiniteArticle(`${work}-specific package`)} only when you need it; the workspace already covers day-to-day ops. Typical next buy: ${topName}.`,
    `Same catalog price book as every other niche — the problem for ${work} is ${pain}, so the first scoped add-on is usually ${topName}.`,
  ];
  const closer = closers[seed % closers.length] as string;

  const existing = fixPublicAcronyms(input.valueProp?.trim() ?? '');
  const generated = `${work} teams usually stall when ${pain}. Omni Group gives ${category} operators ${angle}, starting from ${launch.name} at €${launch.monthly.EUR} / $${launch.monthly.USD} per month. ${closer}`;
  const lede = existing.length >= 80 && !isGenericCatalogBlurb(existing) ? existing : generated;
  const headlines = [
    `${name}: ${work} operations for ${category} teams`,
    `Run ${work} in ${category} without losing the last handoff`,
    `${name} — one ${category} workspace`,
    `A quieter ${category} system for ${work}`,
  ];

  return {
    eyebrow: category,
    headline: headlines[seed % headlines.length] as string,
    lede,
    pains,
    saasLine: `Start on ${launch.name} for ${work}. If this ${category.toLowerCase()} niche needs a scoped pack next, ${topName} is the usual fit — ${top.why}`,
    regulated: isRegulatedIndustryCategory(input.category),
    painSource: frames.length ? ('category' as const) : ('generic' as const),
    workNoun: work,
    recommendedSkuId: top.id,
    recommendedSkuWhy: top.why,
  };
}
