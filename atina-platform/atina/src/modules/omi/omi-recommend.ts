import { getDeliverable, listBaseDeliverables, listDeliverables } from '../billing/lib/deliverable-catalog';
import { getPackageDeliverySpec } from '../billing/lib/package-delivery-spec';
import {
  capabilityClusterFor,
  CLUSTER_SKUS,
  FORBIDDEN_SKU_CLUSTERS,
  inferClusterFromText,
  type CapabilityCluster,
} from './omi-clusters';
import {
  buildOmiConversationState,
  buildOmiConversationStateFromCombined,
  formatOmiConsultVisitorReply,
  resolveOmiConsultStage,
  type OmiConsultStage,
  type OmiConversationState,
} from './omi-consult';
import {
  classifyOmiProblems,
  isOmiPackageNamedInMessage,
  mappingWhyForSku,
  normalizeOmiProblemText,
  rankOmiPackages,
  skusForCapabilities,
  type OmiProblemClassification,
} from './omi-problem-model';
import { omiCheckoutListPriceEur, quoteOmiPackage, type OmiCommerceFacts } from './omi-commerce-facts';
import { formatOmiCommerceFactsBlock } from './omi-commerce-facts';
import {
  detectOmiOutsideLocaleHint,
  omiOutsideDeterministicLocaleReply,
  type OmiReplyLanguage,
} from './omi-extras';
import { isOmiModelPathConfigured } from './omi-llm-router';
import { omiToLatin } from './omi-script';
import { OMI_COMBINABLE_CUSTOM_PACKAGE_ID } from './omi-catalog-hooks';
import { composeOmiVisitorReply, isOmiBareGreeting } from './omi-visitor-reply';

/** Public SaaS book — keep in sync with apps/omnigroup-web/src/lib/saas-plans.ts */
export const OMI_SAAS_PLANS = [
  { slug: 'starter', name: 'Launch', monthlyEur: 79, monthlyUsd: 89 },
  { slug: 'pro', name: 'Growth', monthlyEur: 249, monthlyUsd: 279 },
  { slug: 'enterprise', name: 'Scale', monthlyEur: 429, monthlyUsd: 469 },
] as const;

export type OmiProductCard = {
  id: string;
  name: string;
  /** Checkout list (regular) price — `getPackageAnchorEur`, the number checkout discounts from. */
  priceEur: number;
  /** What checkout charges now (intro promo applied while slots remain). Set when commerce facts are known. */
  chargeEur?: number;
  introApplied?: boolean;
  discountPct?: number;
  billing: string;
  description: string;
  exclusions?: string;
  why?: string;
  href: string;
};

export type OmiRecommendInput = {
  message: string;
  /** Prior user turns (preferred over embedding history in `message`). */
  priorUserMessages?: string[];
  industryCategory?: string;
  productId?: string;
  budgetEur?: number;
  pagePath?: string;
  /** Live checkout pricing + payment facts; without them cards carry list prices only. */
  commerce?: OmiCommerceFacts | null;
};

export type OmiRecommendResult = {
  understood: string;
  sourceMessage: string;
  problems: string[];
  products: OmiProductCard[];
  saas: ReadonlyArray<(typeof OMI_SAAS_PLANS)[number]>;
  noSuitable: boolean;
  confidence: 'high' | 'medium' | 'low';
  budgetEur?: number;
  saasFocus?: boolean;
  catalogFocus?: boolean;
  consultStage?: OmiConsultStage;
  conversation?: OmiConversationState;
  /** Industry, problem, named package, or page product — anything beyond loose keyword hits. */
  strongSignal?: boolean;
  /** Package the visitor named in the message or is viewing. */
  focusedId?: string;
};

export function isOmiSaasSurface(path?: string): boolean {
  if (!path) return false;
  return /^\/pricing(\/|$)/i.test(path) || /checkout/i.test(path);
}

export function isOmiPagePurchaseAsk(message: string): boolean {
  return /what am i buying|buying on this (page|site)|on this page|sta kupujem|šta kupujem|na ovoj stranici|compare (the )?plans|how do launch|which plan|saas plans?/i.test(
    message,
  );
}

export function isOmiAfterPaymentAsk(message: string): boolean {
  return /after payment|posle plac|posle plać|šta se dešava posle|sta se desava posle/i.test(message);
}

export function isOmiExplicitExpertAsk(message: string): boolean {
  return /expert|landing|website|setup-quick|setup full|retainer|audit|ecommerce|for my (restaurant|salon|dentist|hotel)|za (restoran|salon|stomatolog)/i.test(
    message,
  );
}

export function formatOmiSaasPageReply(): string {
  return `This page is the SaaS subscription: ${OMI_SAAS_PLANS.map(
    (s) => `${s.name} €${s.monthlyEur}/$${s.monthlyUsd}`,
  ).join(', ')} monthly. Yearly is 10× monthly. Expert services are a separate catalog on /products.`;
}

export function formatOmiAfterPaymentReply(opts: { bankTransferOnly?: boolean } = {}): string {
  if (opts.bankTransferOnly) {
    return 'Your order starts once we confirm your bank transfer — we check the funds manually after they arrive (usually 1–3 business days); the success page alone is not a confirmation. Then we turn on the portal and send the setup guide. Expert packages deliver into that portal after the same confirmation.';
  }
  return 'Access starts after Stripe confirms the payment — the webhook, not the success page, is the source of truth. Then we turn on the portal and send the setup guide. Expert packages deliver into that portal only after the same confirmation.';
}

export function isOmiCatalogSurface(path?: string): boolean {
  return Boolean(path && /^\/(products|services)(\/|$)/i.test(path));
}

export function isOmiThisPackageAsk(message: string): boolean {
  return /what is included|this package|is this (for|suitable)|how does delivery|sta je ukljuc|šta je uključ|ovaj paket/i.test(
    message,
  );
}

export function formatOmiCatalogPageReply(): string {
  return 'This page is the expert catalog — 20 expert services + 3 bundles (23 capabilities), same list prices as /pricing. Open a package card or name the SKU and I will quote that verified item. SaaS plans stay on /pricing: Launch €39/$45, Growth €149/$169, Scale €429/$469 monthly.';
}

function cardFor(id: string, why?: string): OmiProductCard | null {
  const d = getDeliverable(id);
  if (!d) return null;
  const spec = getPackageDeliverySpec(id);
  return {
    id: d.id,
    name: d.name,
    priceEur: omiCheckoutListPriceEur(d.id),
    billing: d.billing,
    description: d.description,
    exclusions: spec?.excludes?.slice(0, 2).join('; '),
    why,
    href: `/products#${d.id}`,
  };
}

function extractBudgetEur(message: string): number | undefined {
  const re = /(?:€|eur|euro)\s*([0-9]{2,6})|([0-9]{2,6})\s*(?:€|eur|euro)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(message))) {
    const n = Number.parseInt(match[1] || match[2] || '', 10);
    if (!Number.isFinite(n)) continue;
    const after = message.slice(match.index + match[0].length, match.index + match[0].length + 24);
    if (/(?:\/|per|an)\s*h(our)?s?\b/i.test(after)) continue;
    return n;
  }
  return undefined;
}

const SEARCH_STOP = new Set([
  'the',
  'and',
  'for',
  'with',
  'your',
  'you',
  'need',
  'have',
  'this',
  'that',
  'system',
  'from',
  'not',
  'are',
  'our',
  'their',
  'about',
  'into',
  'more',
  'than',
  'what',
  'how',
  'can',
  'does',
  'will',
  'want',
  'like',
  'also',
  'just',
  'very',
  'small',
  'proper',
  'digital',
  'licensed',
  'control',
  'hardware',
  'page',
  'buying',
]);

export function searchOmiProducts(query: string, limit = 4): OmiProductCard[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  const tokens = q.split(/[^a-z0-9+]+/).filter((t) => t.length > 2 && !SEARCH_STOP.has(t));
  if (!tokens.length) return [];
  const scored = listDeliverables()
    .map((d) => {
      const hay = `${d.id} ${d.name} ${d.nameSr} ${d.description}`.toLowerCase();
      const hits = tokens.filter((t) => hay.includes(t)).length;
      return { d, hits };
    })
    .filter((row) => row.hits > 0)
    .sort((a, b) => b.hits - a.hits);
  return scored
    .slice(0, limit)
    .map((row) => cardFor(row.d.id))
    .filter((c): c is OmiProductCard => Boolean(c));
}

function extractExactCatalogPrice(message: string): number | undefined {
  if (/\b(i have|budget|budzet|imam)\b/i.test(message)) return undefined;
  const m = message.match(
    /(?:paket|package|plan|costs?|kosta|košta).*?(?:€|eur)\s*([0-9]{2,6})|(?:€|eur)\s*([0-9]{2,6})\s*(?:package|paket|plan)?/i,
  );
  if (!m) return undefined;
  const n = Number.parseInt(m[1] || m[2] || '', 10);
  return Number.isFinite(n) ? n : undefined;
}

export function recommendOmiProducts(input: OmiRecommendInput): OmiRecommendResult {
  const lastMessage = input.message.trim();
  const prior = (input.priorUserMessages ?? []).map((m) => m.trim()).filter(Boolean);
  const conversation: OmiConversationState =
    prior.length > 0
      ? buildOmiConversationState(prior, lastMessage)
      : buildOmiConversationStateFromCombined(lastMessage);
  const message = conversation.activeThread || lastMessage;
  const budgetSource = conversation.factThread || message;
  const budget = input.budgetEur ?? extractBudgetEur(budgetSource);
  const exactPrice = extractExactCatalogPrice(lastMessage) ?? extractExactCatalogPrice(message);
  const saasFocus =
    isOmiSaasSurface(input.pagePath) &&
    (isOmiPagePurchaseAsk(lastMessage) || isOmiAfterPaymentAsk(lastMessage)) &&
    !isOmiExplicitExpertAsk(lastMessage) &&
    !input.productId;
  const catalogFocus =
    isOmiCatalogSurface(input.pagePath) &&
    isOmiThisPackageAsk(lastMessage) &&
    !input.productId &&
    !isOmiExplicitExpertAsk(lastMessage);
  const pageFocus = saasFocus || catalogFocus;
  const classified = pageFocus
    ? { concepts: [], capabilities: [], labels: [] as string[] }
    : conversation.classified.labels.length || conversation.classified.concepts.length
      ? conversation.classified
      : classifyOmiProblems(message);
  const problems = pageFocus ? [] : classified.labels;
  const searchText = [conversation.activeThread, lastMessage].filter(Boolean).join('\n');
  const inferred = input.industryCategory
    ? capabilityClusterFor(input.industryCategory)
    : inferClusterFromText(searchText);
  const focused = input.productId ? cardFor(input.productId) : null;
  const priced =
    exactPrice != null
      ? listDeliverables(undefined, { includeBase: true })
          .filter((d) =>
            d.id.includes('__') ? d.anchorEur === exactPrice : omiCheckoutListPriceEur(d.id) === exactPrice,
          )
          .map((d) => cardFor(d.id, 'Listed catalog price matches the amount you asked about.'))
          .filter((c): c is OmiProductCard => Boolean(c))
      : [];
  const searched = pageFocus
    ? []
    : searchOmiProducts(searchText, 3).filter((c) => {
        if (!inferred) return true;
        const banned = FORBIDDEN_SKU_CLUSTERS[c.id];
        return !banned || !banned.includes(inferred);
      });
  const hasSignal = Boolean(
    !pageFocus && (inferred || focused || searched.length || priced.length || problems.length),
  );
  const cluster: CapabilityCluster = inferred ?? 'professional';

  const clusterCards = hasSignal
    ? CLUSTER_SKUS[cluster]
        .filter((row) => {
          const banned = FORBIDDEN_SKU_CLUSTERS[row.id];
          return !banned || !banned.includes(cluster);
        })
        .map((row) => cardFor(row.id, row.why))
        .filter((c): c is OmiProductCard => Boolean(c))
    : [];
  const mappedCards = pageFocus
    ? []
    : skusForCapabilities(classified.capabilities)
        .filter((id) => {
          const banned = FORBIDDEN_SKU_CLUSTERS[id];
          return !banned || !inferred || !banned.includes(inferred);
        })
        .map((id) =>
          cardFor(id, mappingWhyForSku(id, classified) ?? CLUSTER_SKUS[cluster].find((r) => r.id === id)?.why),
        )
        .filter((c): c is OmiProductCard => Boolean(c));

  const merged = new Map<string, OmiProductCard>();
  if (focused) merged.set(focused.id, focused);
  for (const c of [...priced, ...searched, ...clusterCards, ...mappedCards]) {
    const why = mappingWhyForSku(c.id, classified, c.why);
    merged.set(c.id, why && why !== c.why ? { ...c, why } : c);
  }

  const clusterSkuIds = CLUSTER_SKUS[cluster].map((row) => row.id);
  let products = rankOmiPackages([...merged.values()], classified, {
    message: searchText,
    clusterSkuIds,
    budgetEur: budget,
    pinnedId: focused?.id,
  });
  const named = pageFocus || focused ? undefined : namedBasePackage(lastMessage);
  if (named && !products.some((p) => p.id === named)) {
    const card = cardFor(named);
    if (card) products = [card, ...products];
  } else if (named) {
    products = [...products.filter((p) => p.id === named), ...products.filter((p) => p.id !== named)];
  }
  const profile = pageFocus || focused || named ? null : matchOmiNeedProfile(searchText, classified, inferred);
  if (profile) {
    const profileCards = profile
      .filter((id) => {
        const banned = FORBIDDEN_SKU_CLUSTERS[id];
        return !banned || !inferred || !banned.includes(inferred);
      })
      .map((id) => merged.get(id) ?? cardFor(id, CLUSTER_SKUS[cluster].find((r) => r.id === id)?.why))
      .filter((c): c is OmiProductCard => Boolean(c));
    const ids = new Set(profileCards.map((c) => c.id));
    products = [...profileCards, ...products.filter((p) => !ids.has(p.id))];
  }
  products = products.map((p) => withCheckoutQuote(p, input.commerce));
  products = maybePrependCombinableCustom(products, classified, message, input.commerce);
  if (budget != null && budget > 0) {
    products = products.filter((p) => (p.chargeEur ?? p.priceEur) <= budget);
  }

  const saas =
    budget != null && budget > 0
      ? OMI_SAAS_PLANS.filter((s) => s.monthlyEur <= budget)
      : OMI_SAAS_PLANS;
  const noSuitable = products.length === 0 && !pageFocus;
  const confidence: OmiRecommendResult['confidence'] = pageFocus
    ? 'high'
    : focused || (input.industryCategory && products.length > 0)
      ? 'high'
      : inferClusterFromText(searchText) && products.length > 0
        ? 'medium'
        : 'low';

  const understoodBits = [
    conversation.intent !== 'other' ? `(${conversation.intent})` : '',
    lastMessage.slice(0, 160),
  ]
    .filter(Boolean)
    .join(' ');
  const draft: OmiRecommendResult = {
    understood: understoodBits.slice(0, 180),
    sourceMessage: conversation.factThread || message,
    problems,
    products: products.slice(0, 4),
    saas,
    noSuitable,
    confidence,
    budgetEur: budget,
    saasFocus,
    catalogFocus,
    conversation,
    strongSignal: Boolean(!pageFocus && (inferred || focused || named || priced.length || problems.length)),
    focusedId: focused?.id ?? named,
  };
  draft.consultStage = resolveOmiConsultStage(lastMessage, draft);
  return draft;
}

/** Base package the visitor names explicitly ("Quick setup", "seo-audit"); longest id wins over e.g. "audit". */
function namedBasePackage(message: string): string | undefined {
  return listBaseDeliverables()
    .slice()
    .sort((a, b) => b.id.length - a.id.length)
    .find(
      (d) =>
        isOmiPackageNamedInMessage(message, d.id, d.name) ||
        (Boolean(d.nameSr) &&
          d.nameSr !== d.name &&
          normalizeOmiProblemText(message).includes(normalizeOmiProblemText(d.nameSr))),
    )?.id;
}

/** When the combinable custom SKU exists in catalog, surface it for bespoke / multi-capability asks. */
function maybePrependCombinableCustom(
  products: OmiProductCard[],
  classified: OmiProblemClassification,
  message: string,
  commerce?: OmiCommerceFacts | null,
): OmiProductCard[] {
  const customId = OMI_COMBINABLE_CUSTOM_PACKAGE_ID.trim();
  if (!customId || !getDeliverable(customId)) return products;
  const bespoke =
    /\b(custom|bespoke|po meri|kombin\w*|combine\w*|several modules|vise modul\w*|više modul\w*)\b/i.test(message);
  const multiCapability = classified.capabilities.length >= 3;
  if (!bespoke && !multiCapability) return products;
  if (products.some((p) => p.id === customId)) return products;
  const card = cardFor(
    customId,
    'Combinable scope when several verified capabilities must ship together — checkout uses this catalog id.',
  );
  if (!card) return products;
  return [withCheckoutQuote(card, commerce), ...products];
}

function withCheckoutQuote(card: OmiProductCard, commerce?: OmiCommerceFacts | null): OmiProductCard {
  if (!commerce) return card;
  const q = quoteOmiPackage(card.id, commerce);
  if (!q) return card;
  return { ...card, priceEur: q.listPriceEur, chargeEur: q.chargeEur, introApplied: q.introApplied, discountPct: q.discountPct };
}

const NEED_WEB =
  /\b(websites?|web ?site|landing|homepage|sajt\w*|web ?sajt\w*|veb ?sajt\w*|(web|internet) stranic\w*|webseite\w*|internetseite\w*|internetauftritt)\b/;
const NEED_BOOKING =
  /\b(reservations?|bookings?|book (a )?table|appoint\w*|rezervac\w*|rezervis\w*|zakaz\w*|termin\w*|buchung\w*|reservier\w*)\b/;
const NEED_INQUIRIES =
  /\b(more (inquiries|enquiries|leads|customers|clients|requests|calls)|anfrage\w*|mehr kunden|vise (upita|klijenata|kupaca|poziva)|upit\w*)\b/;
const NEED_PRACTICE =
  /\b(dentists?|dental|clinics?|doctors?|physio\w*|zubar\w*|stomatolo\w*|ordinacij\w*|klinik\w*|zahnarzt\w*|arztpraxis|praxis)\b/;
/** Problems a specialist SKU answers better than a web/portal starter set. */
const SPECIALIST_CONCEPTS = new Set([
  'REPETITIVE_MANUAL_WORK',
  'SYSTEMS_NOT_CONNECTED',
  'TRAFFIC_WITHOUT_CONVERSION',
  'POOR_REPORTING',
  'WEAK_REPUTATION',
  'MISSED_INQUIRIES',
  'REPETITIVE_CUSTOMER_QUESTIONS',
  'WEBSITE_ACCESSIBILITY',
]);

/**
 * Obvious visitor needs → catalog SKUs in a fixed order (only real catalog ids; none of them claims
 * an online booking engine — the reply says so when bookings come up).
 */
export function matchOmiNeedProfile(
  text: string,
  classified: OmiProblemClassification,
  cluster: CapabilityCluster | null,
): string[] | null {
  if (classified.concepts.some((c) => SPECIALIST_CONCEPTS.has(c))) return null;
  const n = normalizeOmiProblemText(omiToLatin(text));
  const web = NEED_WEB.test(n);
  const booking = NEED_BOOKING.test(n);
  if ((web && booking) || (booking && cluster === 'local_services')) {
    return ['landing', 'website-business', 'bundle-portal-presence'];
  }
  if (web && NEED_INQUIRIES.test(n)) return ['landing', 'seo-audit', 'website-business'];
  if (NEED_PRACTICE.test(n)) {
    return web ? ['landing', 'website-business', 'setup-quick'] : ['setup-quick', 'landing', 'vertical-package'];
  }
  if (web) return ['landing', 'website-business', 'seo-audit'];
  return null;
}

export type OmiReplyOptions = {
  /** Current visitor message (original script). */
  message?: string;
  lang?: OmiReplyLanguage;
  cyrillic?: boolean;
  commerce?: OmiCommerceFacts | null;
};

/** Deterministic visitor reply: localized direct answers first, legacy English consult flow otherwise. */
export function composeOmiReplyForResult(result: OmiRecommendResult, opts: OmiReplyOptions = {}): string {
  const message = opts.message ?? result.conversation?.lastMessage ?? result.understood ?? '';
  const outsideHint = detectOmiOutsideLocaleHint(message);
  if (outsideHint && !isOmiModelPathConfigured() && !isOmiBareGreeting(message)) {
    return omiOutsideDeterministicLocaleReply(outsideHint);
  }
  const direct = composeOmiVisitorReply({
    message,
    lang: opts.lang ?? 'en',
    cyrillic: opts.cyrillic,
    commerce: opts.commerce,
    products: result.products.map((p) => ({ id: p.id, name: p.name, href: p.href })),
    concepts: result.conversation?.classified.concepts ?? [],
    consultStage: result.consultStage,
    intent: result.conversation?.intent,
    noSuitable: result.noSuitable,
    focusedId: result.focusedId,
    hasSignal: Boolean(result.strongSignal),
    topicDropped: result.conversation?.topicDropped,
  });
  if (direct != null) return direct;
  return formatOmiConsultVisitorReply(result, result.sourceMessage || result.understood || '');
}

function priceLine(p: OmiProductCard): string {
  if (p.introApplied && p.chargeEur != null && p.chargeEur !== p.priceEur) {
    return `€${p.chargeEur} ${p.billing} now (intro price), regular €${p.priceEur}`;
  }
  return `€${p.chargeEur ?? p.priceEur} ${p.billing}`;
}

export function formatOmiVerifiedBlock(result: OmiRecommendResult, opts: OmiReplyOptions = {}): string {
  const lines = [
    'VERIFIED Omni catalog (do not invent other SKUs or prices):',
    `Confidence: ${result.confidence}.`,
  ];
  if (result.saasFocus) {
    lines.push(
      'Page focus: SaaS on /pricing. Lead with Launch, Growth, Scale. Do not list expert SKUs unless the visitor asked for expert delivery.',
    );
  }
  if (result.catalogFocus) {
    lines.push(
      'Page focus: expert catalog on /products. Do not pick a random SKU. Ask which package or quote only a named/hashed catalog id.',
    );
  }
  if (result.consultStage) {
    lines.push(`Consult stage: ${result.consultStage}.`);
    if (result.consultStage === 'discover') {
      lines.push(
        'Do not recommend a package yet. Ask 1–3 follow-up questions. Catalog rows below are internal candidates only.',
      );
    }
    if (result.consultStage === 'diagnose') {
      lines.push(
        'Summarize the bottleneck, ask to validate, and only hypothesise a catalog item with why / why-not. Do not upsell.',
      );
    }
    if (result.consultStage === 'recommend') {
      lines.push(
        'Enough signal to map problem → verified SKU. Explain why it fits THIS visitor. Say what it does not address. Label any euro maths as estimates, never promised savings.',
      );
    }
  }
  if (result.saas.length) {
    lines.push(
      `SaaS: ${result.saas.map((s) => `${s.name} €${s.monthlyEur}/$${s.monthlyUsd} monthly`).join('; ')}. Yearly = 10× monthly. Source: /pricing.`,
    );
  }
  if (result.problems.length) lines.push(`Identified problems: ${result.problems.join('; ')}.`);
  if (result.noSuitable) {
    lines.push(
      'No verified Omni package matches this request. Say so. Do not force the closest SKU.',
    );
  } else {
    for (const p of result.products) {
      const extra = [p.why, p.exclusions ? `Not included: ${p.exclusions}` : '']
        .filter(Boolean)
        .join(' ');
      lines.push(
        `- ${p.name} (${p.id}) ${priceLine(p)} — ${p.description} ${extra} Link: ${p.href}`,
      );
    }
  }
  const commerceBlock = formatOmiCommerceFactsBlock(
    opts.commerce,
    result.products.map((p) => p.id),
  );
  if (commerceBlock) lines.push(commerceBlock);
  lines.push(
    'If asked for something not listed: "I don\'t have verified information for that." Never invent discounts (only the intro price above), guarantees, employees, or invoices.',
  );
  if (!result.saasFocus && !result.catalogFocus) {
    const visitor = composeOmiReplyForResult(result, opts);
    if (visitor) {
      lines.push('Visitor reply:');
      lines.push(visitor);
      lines.push('Consult footer:');
    }
  }
  return lines.join('\n');
}

export function formatOmiAdvisorReply(result: OmiRecommendResult, opts: OmiReplyOptions = {}): string {
  if (result.saasFocus) {
    const parts: string[] = [];
    if (result.understood) parts.push(`What I understood: ${result.understood}`);
    parts.push(
      isOmiAfterPaymentAsk(result.understood) ? formatOmiAfterPaymentReply() : formatOmiSaasPageReply(),
    );
    return parts.join(' ');
  }
  if (result.catalogFocus) {
    const parts: string[] = [];
    if (result.understood) parts.push(`What I understood: ${result.understood}`);
    parts.push(formatOmiCatalogPageReply());
    return parts.join(' ');
  }
  return composeOmiReplyForResult(result, opts);
}

export function formatOmiAdvisorReplyFromVerified(block: string): string | null {
  if (!block.trim()) return null;
  if (/Page focus: SaaS on \/pricing/i.test(block) || (/Current public page: \/pricing/.test(block) && /Lead with Launch/.test(block))) {
    return formatOmiSaasPageReply();
  }
  if (/Page focus: expert catalog on \/products/i.test(block)) {
    return formatOmiCatalogPageReply();
  }
  const visitor = block.match(/Visitor reply:\n([\s\S]+?)\nConsult footer:/);
  if (visitor?.[1]?.trim()) return visitor[1].trim();
  if (/No verified Omni package/.test(block) || /Consult stage: unavailable/i.test(block)) {
    return 'Omni does not currently have a verified solution for that requirement. I will not force a nearby package. Use /contact if you want a human to review it.';
  }

  const problems = block.match(/Identified problems: ([^\n]+)/);
  const confidence = block.match(/Confidence: (high|medium|low)/);
  const products = [...block.matchAll(/^- (.+)$/gm)].map((m) => m[1]);
  if (!products.length) {
    if (/Current public page: \/pricing/.test(block) && /SaaS:/.test(block)) {
      return formatOmiSaasPageReply();
    }
    if (/Consult stage: discover/i.test(block)) {
      return 'I want to understand the situation before recommending a package. What is currently costing time, money, or customers?';
    }
    return null;
  }
  const parts: string[] = [];
  if (problems) parts.push(`The bottleneck I would test first: ${problems[1]}`);
  if (confidence?.[1] === 'low') {
    parts.push('I do not have enough information yet to confidently name a root cause.');
  }
  if (/Consult stage: discover/i.test(block)) {
    return 'I want to understand the situation before recommending a package. What is currently costing time, money, or customers?';
  }
  parts.push(products[0]);
  parts.push('Does that sound like the actual problem, or are we missing something? I do not invent prices or packages. Next: /products or /contact.');
  return parts.join(' ');
}
