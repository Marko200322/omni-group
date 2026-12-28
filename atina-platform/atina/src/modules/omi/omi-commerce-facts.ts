import { config } from '../../config';
import { isGlobalPricePackage, packagePriceFloorEur } from '../billing/lib/category-pricing';
import { getDeliverable } from '../billing/lib/deliverable-catalog';
import { canCheckoutPackage, getPackageAnchorEur, getPackageDeliverySpec } from '../billing/lib/package-delivery-spec';
import {
  applyDeliverableIntroPrice,
  readDeliverableIntroPromoSettings,
  type DeliverableCheckoutPrice,
  type DeliverableIntroPromoSettings,
  type DeliverableIntroPromoStatus,
} from '../payments/lib/deliverable-intro-promo';
import logger from '../../utils/logger';

/**
 * Commercial facts Omi may quote: checkout price (intro promo), live payment methods, invoice/VAT handling.
 * Both the deterministic fallback and the AI system prompt read the same object so they cannot drift.
 */

export type OmiPaymentMethodFact = {
  id: string;
  label: string;
  available: boolean;
};

export type OmiPaymentMethodsSnapshot = {
  mode: string;
  stripeLivemode?: boolean;
  methods: OmiPaymentMethodFact[];
};

export type OmiCommerceFacts = {
  intro: DeliverableIntroPromoSettings;
  /** null = completed-customer count could not be read; quote list price only. */
  introRedeemed: number | null;
  payments: OmiPaymentMethodsSnapshot | null;
  reverseChargeEnabled: boolean;
};

export type OmiPackageQuote = {
  id: string;
  billing: string;
  listPriceEur: number;
  chargeEur: number;
  introApplied: boolean;
  discountPct: number;
  remainingSlots: number;
  maxSlots: number;
  selfServeCheckout: boolean;
};

export type OmiCommerceSource = {
  getDeliverableIntroPromoStatus(): Promise<Pick<DeliverableIntroPromoStatus, 'redeemed'>>;
  getPaymentMethods(): OmiPaymentMethodsSnapshot;
};

export function buildOmiCommerceFacts(input: {
  introRedeemed: number | null;
  payments: OmiPaymentMethodsSnapshot | null;
  env?: NodeJS.ProcessEnv;
  reverseChargeEnabled?: boolean;
}): OmiCommerceFacts {
  return {
    intro: readDeliverableIntroPromoSettings(input.env ?? process.env),
    introRedeemed: input.introRedeemed,
    payments: input.payments,
    reverseChargeEnabled: input.reverseChargeEnabled ?? config.invoice.reverseChargeEnabled,
  };
}

const CACHE_MS = 15_000;
let cache: { at: number; facts: OmiCommerceFacts } | null = null;

export function resetOmiCommerceFactsCache(): void {
  cache = null;
}

/** Same inputs checkout uses (`PaymentsService.resolveDeliverableCheckoutPrice` / `getPaymentMethods`). */
export async function loadOmiCommerceFacts(source: OmiCommerceSource): Promise<OmiCommerceFacts> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return cache.facts;
  let introRedeemed: number | null = null;
  try {
    const status = await source.getDeliverableIntroPromoStatus();
    introRedeemed = Number.isFinite(status.redeemed) ? status.redeemed : null;
  } catch (err) {
    logger.warn('omi.commerce.intro_status_failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  let payments: OmiPaymentMethodsSnapshot | null = null;
  try {
    const raw = source.getPaymentMethods();
    payments = {
      mode: raw.mode,
      stripeLivemode: raw.stripeLivemode,
      methods: raw.methods.map((m) => ({ id: m.id, label: m.label, available: m.available })),
    };
  } catch (err) {
    logger.warn('omi.commerce.payment_methods_failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  const facts = buildOmiCommerceFacts({ introRedeemed, payments });
  cache = { at: now, facts };
  return facts;
}

/** Checkout list price: industry SKUs use the same category multiplier as the catalog page. */
export function omiCheckoutListPriceEur(deliverableId: string): number {
  const anchor = getPackageAnchorEur(deliverableId);
  if (anchor > 0) return anchor;
  return getDeliverable(deliverableId)?.anchorEur ?? 0;
}

export function quoteOmiPackage(deliverableId: string, facts?: OmiCommerceFacts | null): OmiPackageQuote | null {
  const d = getDeliverable(deliverableId);
  if (!d) return null;
  const list = omiCheckoutListPriceEur(d.id);
  if (list <= 0) return null;
  let priced: DeliverableCheckoutPrice;
  if (facts && facts.introRedeemed != null && !isGlobalPricePackage(d.id)) {
    priced = applyDeliverableIntroPrice(list, facts.intro, facts.introRedeemed, packagePriceFloorEur(d.id));
  } else {
    priced = applyDeliverableIntroPrice(list, { ...readDeliverableIntroPromoSettings(), enabled: false }, 0);
  }
  return {
    id: d.id,
    billing: d.billing,
    listPriceEur: priced.listPriceEur,
    chargeEur: priced.chargeEur,
    introApplied: priced.introApplied,
    discountPct: priced.discountPct,
    remainingSlots: priced.remainingSlots,
    maxSlots: facts?.intro.maxSlots ?? 0,
    selfServeCheckout: canCheckoutPackage(d.id),
  };
}

export type OmiPaymentReality = {
  bankTransfer: boolean;
  cardLive: boolean;
  cardTestOnly: boolean;
  paypal: boolean;
  other: string[];
  known: boolean;
};

export function omiPaymentReality(facts?: OmiCommerceFacts | null): OmiPaymentReality {
  const p = facts?.payments;
  if (!p) {
    return { bankTransfer: false, cardLive: false, cardTestOnly: false, paypal: false, other: [], known: false };
  }
  const has = (id: string) => p.methods.some((m) => m.id === id && m.available);
  const stripe = has('stripe');
  const live = stripe && (p.stripeLivemode === true || p.mode === 'live');
  return {
    bankTransfer: has('manual') || has('wise'),
    cardLive: live,
    cardTestOnly: stripe && !live,
    paypal: has('paypal'),
    other: p.methods.filter((m) => m.available && m.id === 'kriptoman').map((m) => m.label),
    known: true,
  };
}

/** Delivery expectation per package — spec text first, then the documented fulfillment rules. */
export type OmiDeliveryKind = 'explicit' | 'monthly' | 'scoped' | 'automatic';

export function omiDeliveryFor(deliverableId: string): { kind: OmiDeliveryKind; window?: string } {
  const d = getDeliverable(deliverableId);
  const spec = getPackageDeliverySpec(deliverableId);
  const base = deliverableId.split('__')[0];
  if (base === 'custom-software') return { kind: 'scoped' };
  const m = spec?.description.match(/\b(\d{1,3}\s*[–-]\s*\d{1,3}\s*h)\b/);
  if (m && d?.billing !== 'monthly') return { kind: 'explicit', window: m[1].replace(/\s+/g, '').replace('-', '–') };
  if (d?.billing === 'monthly') return { kind: 'monthly' };
  return { kind: 'automatic' };
}

export function omiSpecIncludes(deliverableId: string, limit = 4): string[] {
  return getPackageDeliverySpec(deliverableId)?.includes.slice(0, limit) ?? [];
}

export function omiSpecExcludes(deliverableId: string, limit = 2): string[] {
  return getPackageDeliverySpec(deliverableId)?.excludes.slice(0, limit) ?? [];
}

/** Plain-English facts block for the AI system prompt (same numbers the fallback quotes). */
export function formatOmiCommerceFactsBlock(facts: OmiCommerceFacts | null | undefined, productIds: string[]): string {
  if (!facts) return '';
  const lines = ['COMMERCE FACTS (from checkout + payment config; quote these, never other numbers):'];
  const introOpen = facts.introRedeemed != null && facts.intro.enabled && facts.intro.maxSlots - facts.introRedeemed > 0;
  if (introOpen) {
    lines.push(
      `Intro price: first ${facts.intro.maxSlots} clients pay −${facts.intro.discountPct}% at checkout (${
        facts.intro.maxSlots - (facts.introRedeemed ?? 0)
      } slots left), then the regular list price. Always quote the intro price as the price now and mention the regular price.`,
    );
  } else {
    lines.push('Intro promo is not active: checkout charges the regular list price.');
  }
  for (const id of productIds.slice(0, 4)) {
    const q = quoteOmiPackage(id, facts);
    if (!q) continue;
    const per = q.billing === 'monthly' ? '/month' : ' one-time';
    lines.push(
      q.introApplied
        ? `- ${id}: checkout charges €${q.chargeEur}${per} now (intro), regular €${q.listPriceEur}${per}.`
        : `- ${id}: checkout charges €${q.chargeEur}${per}.`,
    );
  }
  const pay = omiPaymentReality(facts);
  if (pay.known) {
    const methods: string[] = [];
    if (pay.bankTransfer) methods.push('bank transfer (IBAN invoice, activation after manual confirmation of funds)');
    if (pay.cardLive) methods.push('card via Stripe');
    if (pay.paypal) methods.push('PayPal');
    methods.push(...pay.other);
    lines.push(
      methods.length
        ? `Payment methods available now: ${methods.join('; ')}.${
            pay.cardLive ? '' : ' Card payment is NOT available yet — do not offer it.'
          }`
        : 'No self-serve payment method is live yet: send buyers to /contact for an invoice.',
    );
  }
  lines.push(
    'Delivery: fulfillment starts automatically once payment is confirmed (bank transfers usually clear in 1–3 business days); files land in the client portal (/dashboard/deliveries). Quick setup: 24–48h. Monthly retainers start on confirmation and renew monthly. Software starter kit scope is agreed by email.',
  );
  lines.push(
    'Refunds (/legal/refund): if Omni cannot deliver as described, contact within 14 days of payment confirmation → revision, partial or full refund depending on what was delivered; otherwise started digital work is non-refundable; retainers cancel before the next billing period. No outcome or ROI guarantees.',
  );
  lines.push(
    `Invoices: every order gets an EUR invoice in /dashboard/documents; company name and VAT ID entered at checkout are printed on it.${
      facts.reverseChargeEnabled
        ? ' EU business buyers with a VAT ID get a reverse-charge note; other foreign businesses: not subject to Serbian VAT.'
        : ''
    }`,
  );
  return lines.join('\n');
}
