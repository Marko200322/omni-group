import { getIndustryCategory } from './category-pricing';
import { DELIVERABLE_CATALOG } from './deliverable-catalog';
import { formatPublicTitle } from './industry-catalog';
import {
  bindWorkFrame,
  DEFAULT_FRAMES,
  framesForCategory,
  hashSlug,
  nicheWorkNoun,
  pickDistinct,
  toSentence,
  workPhrase,
} from './industry-copy';
import { BUYER_SKU_WHY, primarySkuForPackages, recommendSkusForIndustry } from './industry-sku-map';
import { isRegulatedIndustryCategory } from './regulated-founding-partner';
import { SAAS_PLANS } from './saas-plans';

function deliverableName(id: string): string {
  return DELIVERABLE_CATALOG.find((d) => d.id === id)?.name ?? id;
}

export type LandingPainFix = { pain: string; packageId: string; packageName: string };

export function buildVerticalLandingCopy(input: { slug: string; name: string; category: string }) {
  const seed = hashSlug(input.slug);
  const category = getIndustryCategory(input.category)?.name ?? input.category.replace(/_/g, ' ');
  const name = formatPublicTitle(input.name);
  const work = nicheWorkNoun(input.name);
  const lowerWork = workPhrase(work);
  const categoryFrames = framesForCategory(input.category);
  const selected = pickDistinct(categoryFrames.length ? categoryFrames : DEFAULT_FRAMES, seed, 4);

  const recs = recommendSkusForIndustry(input.category);
  const fallback = recs[0] ?? { id: 'website-business', why: BUYER_SKU_WHY['website-business'] as string };
  const fixes = selected.map((frame) => {
    const sku = primarySkuForPackages(frame.packages) ?? fallback;
    return { pain: toSentence(bindWorkFrame(frame.text, work)), sku };
  });
  const painFixes: LandingPainFix[] = fixes.slice(0, 3).map(({ pain, sku }) => ({
    pain,
    packageId: sku.id,
    packageName: deliverableName(sku.id),
  }));
  const lead = fixes[fixes.length - 1] ?? { pain: '', sku: fallback };
  const top = lead.sku;
  const topName = deliverableName(top.id);
  const launch = SAAS_PLANS[0];
  const launchPrice = `€${launch.monthly.EUR} / $${launch.monthly.USD} per month`;

  const closers = [
    `Prefer to run it yourself? The ${launch.name} workspace keeps every ${lowerWork} enquiry, quote and invoice in one place from ${launchPrice}.`,
    `Every package has a fixed list price below; the ${launch.name} workspace starts at ${launchPrice}.`,
    `Pair it with the ${launch.name} workspace (${launchPrice}) to track each ${lowerWork} enquiry from first contact to paid invoice.`,
  ];
  const lede = `${lead.pain}. ${topName} addresses this for ${category} businesses: ${top.why} ${closers[seed % closers.length]}`;

  const headlines = [
    `${name}: turn searches into ${lowerWork} enquiries`,
    `${name}: be the ${lowerWork} business customers choose`,
    `${name}: get found, get reviewed, follow up`,
    `Fewer lost ${lowerWork} enquiries for ${category} businesses`,
  ];

  return {
    eyebrow: category,
    headline: headlines[seed % headlines.length] as string,
    lede,
    pains: painFixes.map((row) => row.pain),
    painFixes,
    saasLine: `Keeps every ${lowerWork} enquiry, quote and invoice in one place. For the problems above, start with ${topName}.`,
    regulated: isRegulatedIndustryCategory(input.category),
    painSource: categoryFrames.length ? ('category' as const) : ('generic' as const),
    workNoun: work,
    recommendedSkuId: top.id,
    recommendedSkuWhy: top.why,
  };
}
