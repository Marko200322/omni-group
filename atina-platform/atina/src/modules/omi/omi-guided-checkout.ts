import { getDeliverable } from '../billing/lib/deliverable-catalog';
import {
  CUSTOM_COMBO_BASE_ID,
  isCustomComboDeliverable,
  resolveCustomComboPricing,
} from '../billing/lib/custom-combo-checkout';
import { getIndustryCategory } from '../billing/lib/category-pricing';
import { buildIndustryPackageId, resolveBaseDeliverableId } from '../billing/lib/industry-package-id';
import { canCheckoutPackage, getPackageAnchorEur, getPackageDeliverySpec } from '../billing/lib/package-delivery-spec';
import { resolvePricedPackageId } from '../billing/lib/industry-priced-package';
import { PaymentsService } from '../payments/service/payments.service';
import { listBaseDeliverables } from '../billing/lib/base-deliverable-catalog';
import {
  CLUSTER_SKUS,
  capabilityClusterFor,
  inferClusterFromText,
  resolveIndustryCategory,
  type CapabilityCluster,
} from './omi-clusters';
import type { OmiCommerceFacts } from './omi-commerce-facts';
import { quoteOmiPackage } from './omi-commerce-facts';
import { detectOmiUserIntent, type OmiConversationState } from './omi-consult';
import type { OmiPageContext } from './omi-page-context';
import type { OmiRecommendResult } from './omi-recommend';

export type OmiGuidedCheckoutPhase =
  | 'idle'
  | 'review'
  | 'await_login'
  | 'await_payment_setup'
  | 'await_confirm'
  | 'invoice_pending';

export type OmiGuidedReviewLine = {
  deliverableId: string;
  name: string;
  industrySlug?: string;
  listPriceEur: number;
  chargeEur: number;
  includes: string[];
  notIncluded: string[];
};

export type OmiGuidedInvoiceGroup = {
  industrySlug: string;
  industryLabel: string;
  packageCount: number;
  subtotalChargeEur: number;
  /** How many checkout invoices we expect for this industry group at confirm time. */
  expectedInvoices: number;
};

export type OmiGuidedBillingDisclosure = {
  invoiceCount: number;
  groups: OmiGuidedInvoiceGroup[];
  multiIndustry: boolean;
  /** True when custom-combo covers one industry in a single invoice (no invented bundle discount). */
  usesComboSku: boolean;
  noBundleDiscount: true;
  summary: string;
};

export type OmiGuidedCheckoutMeta = {
  phase: OmiGuidedCheckoutPhase;
  reviewCard?: {
    lines: OmiGuidedReviewLine[];
    totalListEur: number;
    totalChargeEur: number;
    currency: 'EUR';
    usesComboSku: boolean;
    comboDeliverableId?: string;
    comboParts?: string[];
    comboIndustrySlug?: string;
    requestedPackageCount?: number;
    billingDisclosure?: OmiGuidedBillingDisclosure;
  };
  checkoutHandoff?: {
    provider: 'stripe' | 'manual' | 'paypal';
    paymentId?: string;
    stripeCheckoutUrl?: string;
    reference?: string;
    amountEur?: number;
    paymentPathLabel: string;
  };
};

const ACTIVATE_PACKAGES =
  /\b(activate|start|launch|turn on|enable|pokreni|pokrenite|aktiviraj|aktivirajte|kreni|krenimo|započni|zapocni|počni|pocni)\b.{0,80}\b(packages?|pakete?|paketa|usluge?)\b|\b(start them|let'?s (go|start)|let us start|go ahead with (the )?packages?)\b/i;

const INDUSTRY_ALIASES: Array<{ re: RegExp; slug: string }> = [
  { re: /\b(auto(motive)?|car\s*(shop|repair|dealership)|mechanic|automobil\w*)\b/i, slug: 'automotive' },
  { re: /\b(construction|građev\w*|gradev\w*|building\s*contractor)\b/i, slug: 'construction' },
  { re: /\b(healthcare|hospital|clinic|medical)\b/i, slug: 'healthcare' },
  { re: /\b(retail|shop|storefront|trgovin\w*)\b/i, slug: 'retail' },
  { re: /\b(restaurant|restoran\w*|horeca|gastronom\w*)\b/i, slug: 'restaurant' },
];

export function detectActivatePackagesIntent(message: string): boolean {
  return ACTIVATE_PACKAGES.test(message) || ACTIVATE_PACKAGES.test(message.replace(/š/g, 's'));
}

export function isGuidedCheckoutAffirm(message: string): boolean {
  const t = message.trim().toLowerCase();
  return /^(yes|da|jeste|potvrđujem|potvrdujem|confirmed|confirm|ok|okay|sure|u redu|tačno|tacno)\b/.test(t);
}

export function isGuidedCheckoutDeny(message: string): boolean {
  const t = message.trim().toLowerCase();
  return /^(no|ne|nije|cancel|stop|odustani|not now|wait)\b/.test(t);
}

const ONE_TIME_BASE_IDS = new Set(
  listBaseDeliverables().filter((d) => d.billing === 'one_time').map((d) => d.id),
);

/** Visitor-stated package count (e.g. “about 10 packages”); capped for safety. */
export function extractRequestedPackageCount(message: string): number | null {
  const m = message.match(
    /\b(?:about|around|roughly|approximately|oko|otprilike|prilike)?\s*(\d{1,2})\s*(?:packages?|paketa?|pakete?)\b/i,
  );
  if (!m) return null;
  const n = Number.parseInt(m[1] || '', 10);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(20, n);
}

export function extractIndustrySlugsFromMessage(message: string): string[] {
  const found: string[] = [];
  for (const row of INDUSTRY_ALIASES) {
    if (row.re.test(message)) {
      const slug = resolveIndustryCategory(row.slug);
      if (slug && !found.includes(slug)) found.push(slug);
    }
  }
  const pageSlug = message; // caller merges page context
  void pageSlug;
  return found;
}

function pickBaseSkuForCluster(cluster: CapabilityCluster): string {
  return CLUSTER_SKUS[cluster][0]?.id ?? 'landing';
}

function clusterOneTimeBasesForIndustry(industrySlug: string, max: number): string[] {
  const cluster = capabilityClusterFor(industrySlug);
  const bases: string[] = [];
  for (const row of CLUSTER_SKUS[cluster]) {
    if (!ONE_TIME_BASE_IDS.has(row.id)) continue;
    if (!bases.includes(row.id)) bases.push(row.id);
    if (bases.length >= max) break;
  }
  return bases;
}

function computeBillingDisclosure(input: {
  lines: OmiGuidedReviewLine[];
  usesComboSku: boolean;
  comboIndustrySlug?: string;
  comboParts?: string[];
}): OmiGuidedBillingDisclosure {
  const byIndustry = new Map<string, OmiGuidedReviewLine[]>();
  for (const line of input.lines) {
    const key = line.industrySlug ?? '_catalog';
    const bucket = byIndustry.get(key) ?? [];
    bucket.push(line);
    byIndustry.set(key, bucket);
  }

  const groups: OmiGuidedInvoiceGroup[] = [];
  let invoiceCount = 0;
  const multiIndustry = [...byIndustry.keys()].filter((k) => k !== '_catalog').length > 1;

  for (const [slug, bucket] of byIndustry.entries()) {
    const subtotal = bucket.reduce((s, l) => s + l.chargeEur, 0);
    const industryLabel =
      slug === '_catalog'
        ? 'Catalog'
        : (getIndustryCategory(slug)?.name ?? slug.replace(/_/g, ' '));
    let expectedInvoices = bucket.length;
    if (
      input.usesComboSku &&
      input.comboIndustrySlug === slug &&
      input.comboParts &&
      input.comboParts.length >= 2
    ) {
      expectedInvoices = 1;
    } else if (multiIndustry || bucket.length > 1) {
      expectedInvoices = bucket.length;
    }
    invoiceCount += expectedInvoices;
    groups.push({
      industrySlug: slug,
      industryLabel,
      packageCount: bucket.length,
      subtotalChargeEur: subtotal,
      expectedInvoices,
    });
  }

  const parts: string[] = [];
  if (multiIndustry) {
    parts.push(
      `${groups.length} industr${groups.length === 1 ? 'y' : 'ies'} — we cannot merge them into one custom-combo checkout.`,
    );
  }
  if (invoiceCount > 1) {
    parts.push(
      `Expect ${invoiceCount} separate invoice(s) (one per checkout; no bundle discount — total is the sum of list checkout prices).`,
    );
  } else if (input.usesComboSku) {
    parts.push(
      'One invoice via custom-combo — total is the sum of industry SKU anchors (no invented bundle discount).',
    );
  } else {
    parts.push('One invoice for this selection.');
  }
  for (const g of groups) {
    parts.push(
      `${g.industryLabel}: ${g.packageCount} package(s), €${g.subtotalChargeEur.toFixed(2)} EUR → ${g.expectedInvoices} invoice(s).`,
    );
  }

  return {
    invoiceCount,
    groups,
    multiIndustry,
    usesComboSku: input.usesComboSku,
    noBundleDiscount: true,
    summary: parts.join(' '),
  };
}

function resolveLineDeliverableId(baseId: string, industrySlug: string): string {
  const industryPkg = buildIndustryPackageId(baseId, industrySlug);
  if (getDeliverable(industryPkg) && getPackageAnchorEur(industryPkg) > 0) return industryPkg;
  return baseId;
}

function lineFromDeliverable(
  deliverableId: string,
  commerce: OmiCommerceFacts | null | undefined,
  contextIndustry?: string,
): OmiGuidedReviewLine | null {
  const d = getDeliverable(deliverableId);
  if (!d) return null;
  const pricedId = resolvePricedPackageId(deliverableId, contextIndustry);
  const list = getPackageAnchorEur(pricedId);
  if (list <= 0) return null;
  const q = quoteOmiPackage(pricedId, commerce);
  const charge = q?.chargeEur ?? list;
  const spec = getPackageDeliverySpec(resolveBaseDeliverableId(deliverableId));
  const includes = (spec?.includes ?? [d.description]).slice(0, 4);
  const notIncluded = (spec?.excludes ?? []).slice(0, 4);
  const parsed = deliverableId.includes('__') ? deliverableId.split('__')[1] : undefined;
  return {
    deliverableId,
    name: d.name,
    industrySlug: parsed ?? contextIndustry,
    listPriceEur: list,
    chargeEur: charge,
    includes,
    notIncluded,
  };
}

export function buildGuidedReviewCard(input: {
  recommend: OmiRecommendResult;
  page?: OmiPageContext;
  commerce?: OmiCommerceFacts | null;
  userMessage: string;
}): OmiGuidedCheckoutMeta['reviewCard'] | null {
  const industries = [
    ...new Set(
      [
        ...(input.page?.industryCategory ? [resolveIndustryCategory(input.page.industryCategory)] : []),
        ...extractIndustrySlugsFromMessage(input.userMessage),
      ].filter((s): s is string => Boolean(s)),
    ),
  ];

  const soleIndustry = industries.length === 1 ? industries[0] : undefined;
  const lines: OmiGuidedReviewLine[] = [];
  const seenIds = new Set<string>();
  const fromProducts = input.recommend.products;
  const requestedCount = extractRequestedPackageCount(input.userMessage);

  const pushLine = (deliverableId: string, industry = soleIndustry) => {
    if (seenIds.has(deliverableId)) return;
    const row = lineFromDeliverable(deliverableId, input.commerce, industry);
    if (!row) return;
    seenIds.add(deliverableId);
    lines.push(row);
  };

  if (industries.length >= 2) {
    const targetTotal = requestedCount ?? 10;
    const perIndustry = Math.max(1, Math.ceil(targetTotal / industries.length));
    for (const slug of industries) {
      for (const baseId of clusterOneTimeBasesForIndustry(slug, perIndustry)) {
        pushLine(resolveLineDeliverableId(baseId, slug), slug);
      }
    }
    for (const p of fromProducts) {
      const base = resolveBaseDeliverableId(p.id);
      for (const slug of industries) {
        pushLine(resolveLineDeliverableId(base, slug), slug);
      }
      if (lines.length >= targetTotal) break;
    }
  } else if (fromProducts.length >= 2) {
    const cap = requestedCount ?? 10;
    for (const p of fromProducts) {
      pushLine(p.id);
      if (lines.length >= cap) break;
    }
  } else if (fromProducts.length === 1) {
    const primary = fromProducts[0]!;
    const row = lineFromDeliverable(primary.id, input.commerce, soleIndustry);
    if (row) lines.push(row);
  }

  if (!lines.length) return null;

  const totalListEur = lines.reduce((s, l) => s + l.listPriceEur, 0);
  const totalChargeEur = lines.reduce((s, l) => s + l.chargeEur, 0);

  const industrySlugs = [...new Set(lines.map((l) => l.industrySlug).filter(Boolean))] as string[];
  const partBases = [...new Set(lines.map((l) => resolveBaseDeliverableId(l.deliverableId)))];
  const comboSku = getDeliverable(CUSTOM_COMBO_BASE_ID) ?? getDeliverable(buildIndustryPackageId(CUSTOM_COMBO_BASE_ID, industrySlugs[0] ?? 'retail'));
  const canCombo =
    Boolean(comboSku) &&
    industrySlugs.length === 1 &&
    partBases.length >= 2 &&
    partBases.length <= 5;

  let comboDeliverableId: string | undefined;
  let comboParts: string[] | undefined;
  let comboIndustrySlug: string | undefined;
  let usesComboSku = false;

  if (canCombo && industrySlugs[0]) {
    comboIndustrySlug = industrySlugs[0];
    comboDeliverableId = buildIndustryPackageId(CUSTOM_COMBO_BASE_ID, comboIndustrySlug);
    if (!getDeliverable(comboDeliverableId)) comboDeliverableId = CUSTOM_COMBO_BASE_ID;
    comboParts = partBases;
    if (isCustomComboDeliverable(comboDeliverableId)) {
      try {
        const priced = resolveCustomComboPricing({
          deliverableId: comboDeliverableId,
          industryCategory: comboIndustrySlug,
          comboParts,
        });
        const comboCard = {
          lines,
          totalListEur: priced.listPriceEur,
          totalChargeEur,
          currency: 'EUR' as const,
          usesComboSku: true,
          comboDeliverableId,
          comboParts: priced.partBaseIds,
          comboIndustrySlug: priced.industrySlug,
          requestedPackageCount: requestedCount ?? lines.length,
        };
        return {
          ...comboCard,
          billingDisclosure: computeBillingDisclosure({
            lines,
            usesComboSku: true,
            comboIndustrySlug: priced.industrySlug,
            comboParts: priced.partBaseIds,
          }),
        };
      } catch {
        usesComboSku = false;
      }
    }
  }

  const billingDisclosure = computeBillingDisclosure({
    lines,
    usesComboSku,
    comboIndustrySlug,
    comboParts,
  });

  return {
    lines,
    totalListEur,
    totalChargeEur,
    currency: 'EUR',
    usesComboSku,
    comboDeliverableId,
    comboParts,
    comboIndustrySlug,
    requestedPackageCount: requestedCount ?? (industries.length >= 2 ? lines.length : undefined),
    billingDisclosure,
  };
}

export function readGuidedCheckoutFromMeta(meta: unknown): OmiGuidedCheckoutMeta | null {
  if (!meta || typeof meta !== 'object') return null;
  const guided = (meta as { guidedCheckout?: unknown }).guidedCheckout;
  if (!guided || typeof guided !== 'object') return null;
  return guided as OmiGuidedCheckoutMeta;
}

type GuidedTurnInput = {
  message: string;
  recommend: OmiRecommendResult;
  page?: OmiPageContext;
  commerce?: OmiCommerceFacts | null;
  priorGuided: OmiGuidedCheckoutMeta | null;
  userId: string | null;
  stripeCustomerConnected: boolean;
  payments: PaymentsService;
};

type GuidedTurnResult = {
  meta: OmiGuidedCheckoutMeta;
  overrideReply: string | null;
};

async function quoteReviewTotalEur(
  review: NonNullable<OmiGuidedCheckoutMeta['reviewCard']>,
  payments: PaymentsService,
  userId?: string | null,
): Promise<number> {
  const buyerCountry = await payments.getBuyerPriceCountry(userId);
  if (review.usesComboSku && review.comboDeliverableId && review.comboParts?.length) {
    const q = await payments.getDeliverablePriceQuote(review.comboDeliverableId, {
      comboParts: review.comboParts,
      industryCategory: review.comboIndustrySlug ?? null,
      buyerCountry,
    });
    return q.chargeEur;
  }
  let total = 0;
  for (const line of review.lines) {
    const q = await payments.getDeliverablePriceQuote(line.deliverableId, {
      industryCategory: line.industrySlug ?? null,
      buyerCountry,
    });
    total += q.chargeEur;
  }
  return total;
}

function stripeMethodAvailable(commerce?: OmiCommerceFacts | null): boolean {
  return Boolean(commerce?.payments?.methods.some((m) => m.id === 'stripe' && m.available));
}

function manualMethodAvailable(commerce?: OmiCommerceFacts | null): boolean {
  return Boolean(commerce?.payments?.methods.some((m) => m.id === 'manual' && m.available));
}

function paypalMethodAvailable(commerce?: OmiCommerceFacts | null): boolean {
  return Boolean(commerce?.payments?.methods.some((m) => m.id === 'paypal' && m.available));
}

/** Checkout rejects orders without an industry, so ask instead of sending one that will fail. */
function reviewMissingIndustry(card: NonNullable<OmiGuidedCheckoutMeta['reviewCard']>): boolean {
  if (card.usesComboSku && card.comboIndustrySlug) return false;
  return card.lines.some((l) => !l.industrySlug);
}

const INDUSTRY_QUESTION_TURN: GuidedTurnResult = {
  meta: { phase: 'idle' },
  overrideReply:
    'Before checkout: which industry is your business in (for example retail, healthcare or legal services)? The delivered content is written for that industry, so we do not pick a generic one for you. Tell me and I will rebuild the review.',
};

export async function runOmiGuidedCheckoutTurn(input: GuidedTurnInput): Promise<GuidedTurnResult> {
  const intent = detectOmiUserIntent(input.message);
  const state: OmiConversationState | undefined = input.recommend.conversation;
  const prior = input.priorGuided;
  const recommendReady =
    input.recommend.consultStage === 'recommend' &&
    !input.recommend.noSuitable &&
    input.recommend.products.length > 0;

  const wantsStart =
    detectActivatePackagesIntent(input.message) ||
    (prior?.phase === 'review' &&
      /\b(start|go ahead|nastavi|plati|checkout|poruč|poruc|order now)\b/i.test(input.message)) ||
    (intent === 'buy' && state?.enoughInfo);

  if (!prior && recommendReady && (wantsStart || detectActivatePackagesIntent(input.message))) {
    const reviewCard = buildGuidedReviewCard({
      recommend: input.recommend,
      page: input.page,
      commerce: input.commerce,
      userMessage: input.message,
    });
    if (!reviewCard) {
      return {
        meta: { phase: 'idle' },
        overrideReply:
          'I need a verified package list before payment. Describe which problem you want solved, or name a catalog package from /products.',
      };
    }
    return {
      meta: { phase: 'review', reviewCard },
      overrideReply: formatReviewReply(reviewCard, false),
    };
  }

  if (prior?.phase === 'review' && wantsStart && prior.reviewCard) {
    if (reviewMissingIndustry(prior.reviewCard)) return INDUSTRY_QUESTION_TURN;
    if (!input.userId) {
      return {
        meta: { ...prior, phase: 'await_login' },
        overrideReply:
          'Sign in to continue — we do not charge or invoice guests from chat. After login, open Omi again and say you are ready to pay; your review will stay in this conversation.',
      };
    }
    const card = prior.reviewCard;
    const totalEur = await quoteReviewTotalEur(card, input.payments, input.userId);
    const updatedCard = { ...card, totalChargeEur: totalEur };
    const billingNote = updatedCard.billingDisclosure?.summary ?? '';
    if (input.stripeCustomerConnected && stripeMethodAvailable(input.commerce) && updatedCard.lines.length === 1) {
      return {
        meta: { phase: 'await_confirm', reviewCard: updatedCard },
        overrideReply: `${billingNote}\n\nBefore anything is charged: the exact total from our server is €${totalEur.toFixed(2)} EUR for the packages in the review card. Reply **yes** to create checkout — or **no** to stop. We will not charge your card without that confirmation.`,
      };
    }
    return {
      meta: { phase: 'await_confirm', reviewCard: updatedCard },
      overrideReply: `${billingNote}\n\nBefore we create checkout: server total €${totalEur.toFixed(2)} EUR for all listed packages. ${updatedCard.lines.length > 1 ? 'Multiple packages will not be merged into one card charge from chat.' : ''} Reply **yes** to issue the invoice(s) / checkout steps shown in the review card — or **no** to cancel.`,
    };
  }

  if (prior?.phase === 'await_confirm' && prior.reviewCard) {
    if (isGuidedCheckoutDeny(input.message)) {
      return {
        meta: { phase: 'review', reviewCard: prior.reviewCard },
        overrideReply: 'Understood — checkout is cancelled. The review card stays below if you want to change something or try again later.',
      };
    }
    if (!isGuidedCheckoutAffirm(input.message)) {
      return {
        meta: prior,
        overrideReply:
          'Reply **yes** to proceed with checkout at the total shown in the review card, or **no** to cancel. Nothing is charged until you confirm.',
      };
    }
    if (!input.userId) {
      return { meta: { ...prior, phase: 'await_login' }, overrideReply: 'Please sign in first — checkout requires your account.' };
    }
    if (reviewMissingIndustry(prior.reviewCard)) return INDUSTRY_QUESTION_TURN;
    const handoff = await startGuidedInvoiceHandoff({
      userId: input.userId,
      review: prior.reviewCard,
      payments: input.payments,
      commerce: input.commerce,
      preferStripe: input.stripeCustomerConnected,
    });
    return {
      meta: { phase: 'invoice_pending', reviewCard: prior.reviewCard, checkoutHandoff: handoff },
      overrideReply: formatHandoffReply(handoff),
    };
  }

  if (prior?.phase === 'await_payment_setup' && prior.reviewCard && input.userId && wantsStart) {
    const totalEur = await quoteReviewTotalEur(prior.reviewCard, input.payments, input.userId);
    if (reviewMissingIndustry(prior.reviewCard)) return INDUSTRY_QUESTION_TURN;
    const handoff = await startGuidedInvoiceHandoff({
      userId: input.userId,
      review: prior.reviewCard,
      payments: input.payments,
      commerce: input.commerce,
      preferStripe: false,
    });
    return {
      meta: { phase: 'invoice_pending', reviewCard: prior.reviewCard, checkoutHandoff: handoff },
      overrideReply: formatHandoffReply(handoff),
    };
  }

  if (recommendReady && !prior && !wantsStart) {
    const reviewCard = buildGuidedReviewCard({
      recommend: input.recommend,
      page: input.page,
      commerce: input.commerce,
      userMessage: input.message,
    });
    if (reviewCard && (extractIndustrySlugsFromMessage(input.message).length >= 2 || detectActivatePackagesIntent(input.message))) {
      return {
        meta: { phase: 'review', reviewCard },
        overrideReply: `${formatReviewReply(reviewCard, true)} When you want to proceed, say you are ready to start the packages.`,
      };
    }
  }

  return { meta: prior ?? { phase: 'idle' }, overrideReply: null };
}

function formatReviewReply(card: NonNullable<OmiGuidedCheckoutMeta['reviewCard']>, afterRecommend: boolean): string {
  const header = afterRecommend
    ? 'Here is a review before any payment — Omni prepares this so you do not have to assemble it yourself.'
    : 'Review before payment:';
  const lines = card.lines
    .map(
      (l, i) =>
        `${i + 1}. ${l.name}${l.industrySlug ? ` (${getIndustryCategory(l.industrySlug)?.name ?? l.industrySlug})` : ''} [${l.deliverableId}]: €${l.chargeEur.toFixed(2)} EUR`,
    )
    .join('\n');
  const notIncluded = [...new Set(card.lines.flatMap((l) => l.notIncluded))].slice(0, 6);
  const billing = card.billingDisclosure?.summary ? `\nBilling (read before you confirm): ${card.billingDisclosure.summary}` : '';
  const countNote =
    card.requestedPackageCount != null
      ? `\nPackages listed: ${card.lines.length}${card.lines.length !== card.requestedPackageCount ? ` (you asked for about ${card.requestedPackageCount} — we only list catalog SKUs we can checkout)` : ''}.`
      : `\nPackages listed: ${card.lines.length}.`;
  return `${header}${countNote}\n${lines}\nTotal (sum of server checkout prices${card.usesComboSku ? ', custom-combo eligible for one industry' : ''}; **no bundle discount invented**): €${card.totalChargeEur.toFixed(2)} EUR.${billing}\nNot included (union): ${notIncluded.length ? notIncluded.join('; ') : 'see each package on /products'}.\nNo payment has been started.`;
}

function buildPaymentSetupReply(commerce: OmiCommerceFacts | null | undefined, totalEur: number): string {
  const methods: string[] = [];
  if (stripeMethodAvailable(commerce)) methods.push('card (Stripe checkout)');
  if (manualMethodAvailable(commerce)) methods.push('bank transfer (IBAN invoice)');
  if (paypalMethodAvailable(commerce)) methods.push('PayPal');
  const list = methods.length ? methods.join(', ') : 'the methods on /dashboard/order';
  return `Total from the server: €${totalEur.toFixed(2)} EUR. No card is linked on this account yet, so we cannot ask for a card confirmation in chat. Open **/dashboard/order** to add payment details and choose ${list}, or say **start** here and we will issue a bank-transfer invoice if IBAN checkout is enabled.`;
}

async function startGuidedInvoiceHandoff(input: {
  userId: string;
  review: NonNullable<OmiGuidedCheckoutMeta['reviewCard']>;
  payments: PaymentsService;
  commerce?: OmiCommerceFacts | null;
  preferStripe: boolean;
}): Promise<NonNullable<OmiGuidedCheckoutMeta['checkoutHandoff']>> {
  const { review, userId, payments, preferStripe } = input;

  if (review.usesComboSku && review.comboDeliverableId && review.comboParts?.length) {
    const body = {
      deliverableId: review.comboDeliverableId,
      industryCategory: review.comboIndustrySlug,
      comboParts: review.comboParts,
    };
    if (preferStripe && stripeMethodAvailable(input.commerce)) {
      const r = await payments.createDeliverableStripeCheckout(userId, body);
      return {
        provider: 'stripe',
        paymentId: r.paymentId,
        stripeCheckoutUrl: r.url ?? undefined,
        amountEur: r.amount,
        paymentPathLabel: 'Card via Stripe Checkout — complete payment on the Stripe page; funds are not captured from chat.',
      };
    }
    const r = await payments.createDeliverableManualCheckout(userId, body);
    return {
      provider: 'manual',
      paymentId: r.paymentId,
      reference: r.reference,
      amountEur: r.amount,
      paymentPathLabel: 'Bank transfer — invoice and IBAN instructions were sent; fulfillment starts after manual confirmation of funds.',
    };
  }

  const first = review.lines[0]!;
  if (preferStripe && stripeMethodAvailable(input.commerce) && review.lines.length === 1) {
    const r = await payments.createDeliverableStripeCheckout(userId, {
      deliverableId: first.deliverableId,
      industryCategory: first.industrySlug,
    });
    return {
      provider: 'stripe',
      paymentId: r.paymentId,
      stripeCheckoutUrl: r.url ?? undefined,
      amountEur: r.amount,
      paymentPathLabel: 'Card via Stripe Checkout — complete payment on the Stripe page.',
    };
  }

  if (review.lines.length === 1) {
    const r = await payments.createDeliverableManualCheckout(userId, {
      deliverableId: first.deliverableId,
      industryCategory: first.industrySlug,
    });
    return {
      provider: 'manual',
      paymentId: r.paymentId,
      reference: r.reference,
      amountEur: r.amount,
      paymentPathLabel: 'Bank transfer — invoice sent with IBAN; no card charge.',
    };
  }

  const results: string[] = [];
  let primary: NonNullable<OmiGuidedCheckoutMeta['checkoutHandoff']> | null = null;
  let amountSum = 0;
  for (const line of review.lines) {
    if (!canCheckoutPackage(line.deliverableId)) continue;
    const r = await payments.createDeliverableManualCheckout(userId, {
      deliverableId: line.deliverableId,
      industryCategory: line.industrySlug,
    });
    amountSum += r.amount;
    results.push(`${line.name}${line.industrySlug ? ` (${line.industrySlug})` : ''}: ref ${r.reference}, €${r.amount.toFixed(2)}`);
    if (!primary) {
      primary = {
        provider: 'manual',
        paymentId: r.paymentId,
        reference: r.reference,
        amountEur: r.amount,
        paymentPathLabel: '',
      };
    }
  }
  if (primary) {
    const disclosure = review.billingDisclosure?.summary ?? '';
    primary.paymentPathLabel = `${disclosure} Created ${results.length} separate bank-transfer invoice(s): ${results.join('; ')}. Grand total €${amountSum.toFixed(2)} EUR — no card charge; pay each reference separately.`;
    primary.amountEur = amountSum;
  }
  return (
    primary ?? {
      provider: 'manual',
      paymentPathLabel: 'Could not create checkout — open /dashboard/order or contact support.',
    }
  );
}

function formatHandoffReply(handoff: NonNullable<OmiGuidedCheckoutMeta['checkoutHandoff']>): string {
  if (handoff.provider === 'stripe' && handoff.stripeCheckoutUrl) {
    return `${handoff.paymentPathLabel} Checkout link: ${handoff.stripeCheckoutUrl} — amount €${handoff.amountEur?.toFixed(2) ?? '?'} EUR. An invoice follows platform rules after payment is confirmed.`;
  }
  if (handoff.provider === 'manual') {
    return `${handoff.paymentPathLabel}${handoff.reference ? ` Reference: ${handoff.reference}.` : ''}${handoff.amountEur != null ? ` Amount: €${handoff.amountEur.toFixed(2)} EUR.` : ''}`;
  }
  return handoff.paymentPathLabel;
}