import Stripe from 'stripe';
import axios from 'axios';
import type { PoolClient } from 'pg';
import { config } from '../../../config';
import { DEFAULT_PAYMENT_REFERENCE_PREFIX } from '../../../config/launch-env';
import { query } from '../../../database/connection';
import { PaymentsRepository } from '../repository/payments.repository';
import { AppError, AuthorizationError, PaymentError, NotFoundError, ValidationError } from '../../../utils/errors';
import { getFinanceClient, getKriptomanClient } from '../../../integrations';
import { BillingService } from '../../billing/service/billing.service';
import { getIndustryCategory, type PlanSlug } from '../../billing/lib/category-pricing';
import {
  getCheckoutPlanPrice,
  getSaaSPrice,
  normalizeBillingCurrency,
  type BillingCurrency,
} from '../../billing/lib/saas-price-book';
import { getDeliverable } from '../../billing/lib/deliverable-catalog';
import { resolveSeoAuditCheckoutIntake } from '../../billing/lib/seo-audit/seo-audit-intake';
import type { SeoAuditIntake } from '../../billing/lib/seo-audit/seo-audit-measurement';
import { SeoUrlError } from '../../billing/lib/seo-audit/seo-url-guard';
import { deliverableInvoiceLineItems } from '../../billing/lib/invoice-line-items';
import { resolveCheckoutIndustry } from '../../billing/lib/checkout-industry';
import {
  isCustomComboDeliverable,
  resolveCustomComboPricing,
} from '../../billing/lib/custom-combo-checkout';
import { canCheckoutPackage, getPackageAnchorEur } from '../../billing/lib/package-delivery-spec';
import { applyCountryPriceIndex, getCountryPriceIndex } from '../../billing/lib/country-pricing';
import { resolveOptionalMaintenanceTier } from '../../billing/lib/package-maintenance-tiers';
import { buildDeliverableStripeSessionParams } from '../lib/deliverable-stripe-checkout';
import {
  buildFoundingPromoStatus,
  readFoundingPromoSettings,
  shouldApplyFoundingCoupon,
  type FoundingCouponInventory,
  type FoundingPromoStatus,
} from '../lib/founding-promo';
import {
  applyDeliverableIntroPrice,
  buildDeliverableIntroPromoStatus,
  readDeliverableIntroPromoSettings,
  type DeliverableIntroPromoStatus,
} from '../lib/deliverable-intro-promo';
import { resolvePlanDeliverableId } from '../../billing/lib/plan-deliverable-map';
import { type PaymentProviderId } from '../../billing/lib/dynamic-pricing.engine';
import { PaymentNotificationsService } from './payment-notifications.service';
import {
  buyerFromPaymentMetadata,
  invoiceTaxSummary,
  resolveInvoiceTaxNote,
  type InvoiceBuyer,
} from '../lib/invoice-tax-notes';
import { documentLegalNotes, resolvePlaceOfIssue, resolveSellerVatStatusNote } from '../lib/invoice-legal-notes';
import { B2B_TERMS_VERSION, b2bBuyerError, normalizeCountryCode, normalizeRegionCode } from '../lib/b2b-buyer';
import { recordB2bTermsAcceptance } from '../repository/terms-acceptance.repository';
import type { ClientRequestMeta } from '../../../utils/client-request-meta';
import { B2bBuyerError } from '../lib/b2b-buyer-error';
import { assertBuyerNotSanctioned } from './buyer-sanctions.guard';
import { RevenueAllocationService } from '../../billing/service/revenue-allocation.service';
import { DeliverableFulfillmentService } from '../../billing/service/deliverable-fulfillment.service';
import { getSlackNotifier } from '../../../utils/slack-notifier.service';
import logger from '../../../utils/logger';


function resolveFulfillmentClientName(client?: { name?: string | null; company?: string | null } | null): string | null {
  const company = client?.company?.trim() ?? '';
  if (company.length >= 2) return company;
  const name = client?.name?.trim() ?? '';
  if (!name) return null;
  if (/^(system\s*admin|admin|administrator)$/i.test(name)) return null;
  return name;
}

let stripeClient: Stripe | null = null;

function requireStripe(): Stripe {
  if (!config.stripe.secretKey) {
    throw new PaymentError('Stripe is not configured. Set FINANCE_KEY or use manual payment.');
  }
  if (!stripeClient) {
    stripeClient = new Stripe(config.stripe.secretKey, { apiVersion: '2023-10-16' });
  }
  return stripeClient;
}

function buildTransferReference(userId: string): string {
  const prefix = config.payments.manual.referencePrefix || DEFAULT_PAYMENT_REFERENCE_PREFIX;
  return `${prefix}-${userId.slice(0, 8).toUpperCase()}-${Date.now()}`;
}

function getManualPaymentConfig() {
  const manual = config.payments.manual;
  const accountName = manual.accountName?.trim() ?? '';
  const iban = manual.iban?.trim() ?? '';
  const bankName = manual.bankName?.trim() ?? '';
  const swift = manual.swift?.trim() ?? '';
  const companyLegalName = manual.companyLegalName?.trim() ?? '';
  const companyTaxId = manual.companyTaxId?.trim() ?? '';
  const companyAddress = manual.companyAddress?.trim() ?? '';
  return {
    accountName,
    iban,
    bankName,
    swift,
    note: manual.note,
    companyLegalName,
    companyTaxId,
    companyAddress,
    configured: Boolean(accountName && iban),
  };
}

function resolveCheckoutAmount(
  plan: { slug: string; price_monthly: number; price_yearly: number },
  billingCycle: 'monthly' | 'yearly',
  currency: BillingCurrency,
): number {
  const slug = plan.slug as PlanSlug;
  if (['starter', 'pro', 'enterprise'].includes(slug)) {
    return getCheckoutPlanPrice(slug, billingCycle, currency);
  }
  return toMoneyNumber(billingCycle === 'yearly' ? plan.price_yearly : plan.price_monthly);
}

function categoryCheckoutLabel(industryCategory?: string | null): string {
  const cat = getIndustryCategory(industryCategory);
  return cat ? ` · ${cat.name}` : '';
}

export type BuyerBillingInput = {
  buyerCompany?: string;
  buyerVatId?: string;
  buyerBillingAddress?: string;
  /** ISO 3166-1 alpha-2 of the buyer's company. */
  buyerCountry?: string;
  /** ISO 3166-2 region (required for Ukraine, sanctions screening). */
  buyerRegion?: string;
  /** Buyer ticked the B2B terms on this checkout. */
  acceptB2bTerms?: boolean;
  /** Visitor IP / user agent of the checkout request (set by the controller, never read from the body). */
  client?: ClientRequestMeta;
  /** `b2b_terms_acceptances` row recorded for this checkout (set by `resolveB2bBuyer`). */
  b2bTermsAcceptanceId?: string;
};

function buyerBillingMeta(buyer?: BuyerBillingInput | null): Record<string, string> {
  if (!buyer) return {};
  const out: Record<string, string> = {};
  if (buyer.buyerCompany?.trim()) out.buyerCompany = buyer.buyerCompany.trim();
  if (buyer.buyerVatId?.trim()) out.buyerVatId = buyer.buyerVatId.trim();
  if (buyer.buyerBillingAddress?.trim()) out.buyerBillingAddress = buyer.buyerBillingAddress.trim();
  if (buyer.buyerCountry?.trim()) {
    out.buyerCountry = buyer.buyerCountry.trim().toUpperCase();
    out.b2bTermsVersion = B2B_TERMS_VERSION;
  }
  if (buyer.buyerRegion?.trim()) out.buyerRegion = buyer.buyerRegion.trim().toUpperCase();
  if (buyer.b2bTermsAcceptanceId) out.b2bTermsAcceptanceId = buyer.b2bTermsAcceptanceId;
  return out;
}

function hasBuyerProfileInput(buyer?: BuyerBillingInput | null): boolean {
  return Boolean(
    buyer &&
      (buyer.buyerCompany?.trim() ||
        buyer.buyerCountry?.trim() ||
        buyer.buyerRegion?.trim() ||
        buyer.buyerVatId?.trim() ||
        buyer.acceptB2bTerms),
  );
}

function invoiceBuyerFromInput(buyer?: BuyerBillingInput | null): InvoiceBuyer | undefined {
  return buyerFromPaymentMetadata(buyerBillingMeta(buyer));
}

function issuerSnapshot() {
  const manual = config.payments.manual;
  return {
    companyLegalName: manual.companyLegalName?.trim() || null,
    companyTaxId: manual.companyTaxId?.trim() || null,
    companyRegistrationNumber: manual.companyRegistrationNumber?.trim() || null,
    companyAddress: manual.companyAddress?.trim() || null,
  };
}

function issuedDocumentKind(): 'invoice' | 'receipt' {
  const issuer = issuerSnapshot();
  return issuer.companyLegalName && issuer.companyTaxId ? 'invoice' : 'receipt';
}

/** Tax treatment and amounts for an invoice about to be issued to `buyer` for `total` (VAT-inclusive). */
function invoiceTaxFor(buyer: InvoiceBuyer | undefined, total: number, currency: string) {
  const treatment = buyer ? resolveInvoiceTaxNote(buyer) : null;
  return { treatment, summary: invoiceTaxSummary(treatment, { total, currency, kind: issuedDocumentKind() }) };
}

/** `createInvoice` amounts: VAT split out of the paid total for Serbian buyers while in the VAT system. */
function invoiceAmounts(tax: ReturnType<typeof invoiceTaxFor>, total: number): { amount: number; taxAmount?: number } {
  return tax.summary.vatAmount > 0 ? { amount: tax.summary.subtotal, taxAmount: tax.summary.vatAmount } : { amount: total };
}

/** Buyer identity + tax treatment persisted on the invoice row so the archive matches the emailed document. */
function invoiceBuyerBillingDetails(buyer: InvoiceBuyer | undefined, tax: ReturnType<typeof invoiceTaxFor>): Record<string, unknown> {
  if (!buyer) return {};
  const { treatment, summary } = tax;
  return {
    buyerCompany: buyer.company ?? null,
    buyerVatId: buyer.vatId ?? null,
    buyerBillingAddress: buyer.billingAddress ?? null,
    ...(buyer.country ? { buyerCountry: buyer.country } : {}),
    ...(treatment
      ? {
          taxTreatment: treatment.kind,
          buyerCountry: buyer.country ?? treatment.buyerCountry,
          ...(treatment.note ? { taxNote: treatment.note } : {}),
          ...(treatment.sellerVatStatus ? { sellerVatStatus: treatment.sellerVatStatus } : {}),
        }
      : {}),
    ...(summary.vatAmount > 0
      ? { vatRate: summary.vatRate, vatAmount: summary.vatAmount, subtotal: summary.subtotal }
      : {}),
  };
}

/**
 * Supplier identity as of issue time — the printable dashboard invoice renders this snapshot,
 * so a later COMPANY_* change does not rewrite already-issued invoices.
 */
function invoiceIssuerBillingDetails(tax: ReturnType<typeof invoiceTaxFor>): Record<string, unknown> {
  const issuer = issuerSnapshot();
  const kind = issuedDocumentKind();
  const vatStatusNote = resolveSellerVatStatusNote();
  return {
    documentKind: kind === 'invoice' ? 'tax_invoice' : 'payment_receipt',
    ...(Object.values(issuer).some(Boolean) ? { issuer } : {}),
    placeOfIssue: resolvePlaceOfIssue() ?? null,
    vatStatusNote: vatStatusNote ?? null,
    legalNotes: documentLegalNotes(kind, vatStatusNote, tax.summary.extraNotes),
  };
}

function paymentReferenceFromMetadata(metadata: Record<string, unknown>): string | undefined {
  return typeof metadata.reference === 'string' && metadata.reference.trim() ? metadata.reference.trim() : undefined;
}

function toMoneyNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    throw new PaymentError('Invalid plan price');
  }
  return n;
}

function requireCheckoutIndustry(
  deliverableIds: string[],
  requested?: string | null,
): { industryCategory: string; lockedIndustry: boolean } {
  const resolved = resolveCheckoutIndustry({ deliverableIds, requested });
  if (!resolved.ok) throw new AppError(resolved.message, 400, resolved.code.toUpperCase());
  return { industryCategory: resolved.industryCategory, lockedIndustry: resolved.locked };
}

function webAppUrl(path: string): string {
  const base = (config.app.webUrl || config.app.url).replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

function buildTransferInstructions(
  reference: string,
  amount: number,
  currency: string,
  planName: string
): Record<string, string> {
  const manual = getManualPaymentConfig();
  if (!manual.configured) {
    throw new PaymentError('Manual bank transfer details are incomplete. Set MANUAL_PAYMENT_ACCOUNT_NAME and MANUAL_PAYMENT_IBAN.');
  }
  const displayCurrency = currency.toUpperCase();
  const money = toMoneyNumber(amount);
  return {
    accountName: manual.accountName,
    iban: manual.iban,
    bankName: manual.bankName,
    swift: manual.swift,
    reference,
    amount: `${money.toFixed(2)} ${displayCurrency}`,
    plan: planName,
    note: manual.note,
    companyLegalName: manual.companyLegalName || '',
    companyTaxId: manual.companyTaxId || '',
    companyRegistrationNumber: config.payments.manual.companyRegistrationNumber || '',
    companyAddress: manual.companyAddress || '',
  };
}
const billingService = new BillingService();
const paymentNotifications = new PaymentNotificationsService();
const revenueAllocation = new RevenueAllocationService();
const deliverableFulfillment = new DeliverableFulfillmentService();

function parsePaymentMetadata(raw: Record<string, unknown> | string): Record<string, unknown> {
  if (typeof raw === 'string') {
    return JSON.parse(raw || '{}') as Record<string, unknown>;
  }
  return raw ?? {};
}

function dispatchPaymentSideEffect(task: Promise<void>, label: string): void {
  void task.catch((err: unknown) => {
    logger.warn(`Payment side-effect failed: ${label}`, {
      error: err instanceof Error ? err.message : String(err),
    });
  });
}

function dispatchRevenueAllocation(input: {
  paymentId: string;
  userId: string;
  amount: number;
  currency: string;
  provider: PaymentProviderId;
  metadata: Record<string, unknown>;
}): void {
  const purchaseType = String(input.metadata.purchaseType ?? 'platform_plan');
  const normalizedCurrency = normalizeBillingCurrency(input.currency);
  let grossEur = toMoneyNumber(input.amount);
  const planSlug = String(input.metadata.planSlug ?? '') as PlanSlug;
  const billingCycle = String(input.metadata.billingCycle ?? 'monthly') as 'monthly' | 'yearly';

  if (normalizedCurrency === 'USD' && ['starter', 'pro', 'enterprise'].includes(planSlug)) {
    const usdPrice = getSaaSPrice(planSlug, billingCycle, 'USD');
    const eurPrice = getSaaSPrice(planSlug, billingCycle, 'EUR');
    grossEur = Math.round((grossEur * eurPrice / usdPrice) * 100) / 100;
  }

  // Marketing attribution first (fail-soft) — even if revenue allocation later skips.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { dispatchPaymentAttribution } = require('../../marketing/lib/payment-attribution') as {
      dispatchPaymentAttribution: (i: {
        paymentId: string;
        userId: string;
        amountEur: number;
        metadata: Record<string, unknown>;
      }) => void;
    };
    dispatchPaymentAttribution({
      paymentId: input.paymentId,
      userId: input.userId,
      amountEur: grossEur,
      metadata: input.metadata,
    });
  } catch {
    /* marketing optional */
  }

  if (normalizedCurrency === 'USD' && !['starter', 'pro', 'enterprise'].includes(planSlug)) {
    logger.warn('Revenue allocation skipped: USD payment has no canonical EUR price', {
      paymentId: input.paymentId,
      purchaseType,
    });
    return;
  }

  dispatchPaymentSideEffect(
    revenueAllocation.allocateConfirmedPayment({
      paymentId: input.paymentId,
      userId: input.userId,
      grossEur,
      currency: input.currency,
      paymentProvider: input.provider,
      purchaseType: purchaseType === 'deliverable' ? 'deliverable' : 'platform_plan',
      deliverableId: purchaseType === 'deliverable' ? String(input.metadata.deliverableId ?? '') : null,
      planSlug: String(input.metadata.planSlug ?? '') || null,
      billingCycle: String(input.metadata.billingCycle ?? 'monthly') as 'monthly' | 'yearly' | 'one_time',
      industryCategory:
        typeof input.metadata.industryCategory === 'string' ? input.metadata.industryCategory : null,
      verticalSlug: typeof input.metadata.verticalSlug === 'string' ? input.metadata.verticalSlug : null,
    }).then(() => undefined),
    'revenue_allocation',
  );
}

function seoAuditIntakeOrThrow(
  deliverableId: string,
  comboPartBaseIds: readonly string[] | null | undefined,
  input: { seoSiteUrl?: string; seoCompetitorUrls?: string[] },
): SeoAuditIntake | null {
  try {
    return resolveSeoAuditCheckoutIntake({
      deliverableId,
      comboPartBaseIds,
      seoSiteUrl: input.seoSiteUrl,
      seoCompetitorUrls: input.seoCompetitorUrls,
    });
  } catch (err) {
    if (err instanceof SeoUrlError) throw new ValidationError(err.message);
    throw err;
  }
}

function normalizePaymentIndustry(raw?: string | null): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed.length > 0 ? trimmed : null;
}

function comboComponentPackageIdsFromMetadata(metadata: Record<string, unknown>): string[] | null {
  const raw = metadata.comboComponentPackageIds;
  if (Array.isArray(raw)) {
    const ids = raw.map((v) => String(v).trim()).filter(Boolean);
    return ids.length ? ids : null;
  }
  return null;
}

/** List price for the buyer's company country (see country-pricing.ts); combo parts are indexed one by one. */
function resolveDeliverableListPriceEur(
  deliverableId: string,
  input: { comboParts?: string[] | null; industryCategory?: string | null; buyerCountry?: string | null },
): {
  listPriceEur: number;
  countryPriceIndex: number;
  comboPartBaseIds?: string[];
  comboComponentPackageIds?: string[];
  comboLineItems?: Array<{ deliverableId: string; listPriceEur: number }>;
  industryCategory?: string;
} {
  const countryPriceIndex = getCountryPriceIndex(input.buyerCountry);
  if (isCustomComboDeliverable(deliverableId)) {
    let combo: ReturnType<typeof resolveCustomComboPricing>;
    try {
      combo = resolveCustomComboPricing({
        deliverableId,
        industryCategory: input.industryCategory,
        comboParts: input.comboParts,
      });
    } catch (err) {
      throw new PaymentError(err instanceof Error ? err.message : 'Invalid custom combo');
    }
    const comboLineItems = combo.lineItems.map((line) => ({
      ...line,
      listPriceEur: applyCountryPriceIndex(line.listPriceEur, input.buyerCountry),
    }));
    return {
      listPriceEur: comboLineItems.reduce((sum, line) => sum + line.listPriceEur, 0),
      countryPriceIndex,
      comboPartBaseIds: combo.partBaseIds,
      comboComponentPackageIds: combo.componentPackageIds,
      comboLineItems,
      industryCategory: combo.industrySlug,
    };
  }
  const anchorEur = getPackageAnchorEur(deliverableId);
  if (anchorEur <= 0) throw new PaymentError('Unknown deliverable price');
  return { listPriceEur: applyCountryPriceIndex(anchorEur, input.buyerCountry), countryPriceIndex };
}

function dispatchAutoFulfillment(input: {
  paymentId: string;
  userId: string;
  purchaseType: 'deliverable' | 'platform_plan';
  deliverableId?: string | null;
  planSlug?: string | null;
  industryCategory?: string | null;
  clientName?: string | null;
  clientEmail?: string | null;
  comboComponentPackageIds?: string[] | null;
}): void {
  deliverableFulfillment.dispatchAfterPaymentConfirm({
    ...input,
    industryCategory: normalizePaymentIndustry(input.industryCategory),
  });
}

function dispatchFactoryPhaseAutoEvaluate(): void {
  void import('../../billing/service/factory-phase-auto.service')
    .then(({ factoryPhaseAutoService }) => factoryPhaseAutoService.evaluate({ notify: true }))
    .catch((error) => {
      logger.warn('Factory phase AUTO evaluate after payment failed', { error });
    });
}

/** N3-E1: Stripe may send `subscription` as an id string or an expanded object; DB queries need the id. */
function stripeSubscriptionId(ref: string | Stripe.Subscription | null | undefined): string | null {
  if (ref == null) return null;
  return typeof ref === 'string' ? ref : ref.id;
}

export class PaymentsService {
  private readonly db = new PaymentsRepository();
  private foundingCouponCache: { at: number; id: string; inventory: FoundingCouponInventory | null } | null = null;

  /**
   * Omni sells to businesses only. Checkout fields win over the account's stored profile (from
   * registration or an earlier checkout); the merged buyer must have a company, an ISO country,
   * a region where required (Ukraine), a VAT id where that country has one, and accepted B2B terms.
   * Sanctioned countries/regions are refused with an audit event (`buyer_country_blocked`).
   */
  async resolveB2bBuyer(
    userId: string,
    buyer?: BuyerBillingInput | null,
    checkout?: string,
  ): Promise<BuyerBillingInput> {
    const fromBody = {
      company: buyer?.buyerCompany?.trim() || undefined,
      country: buyer?.buyerCountry?.trim() || undefined,
      region: buyer?.buyerRegion?.trim() || undefined,
      vatId: buyer?.buyerVatId?.trim() || undefined,
      termsAccepted: buyer?.acceptB2bTerms === true,
    };
    let merged = fromBody;
    if (b2bBuyerError(fromBody)) {
      const profile = await this.loadBuyerProfile(userId);
      if (profile) {
        const country = fromBody.country ?? profile.buyer_country ?? undefined;
        const sameCountry =
          !fromBody.country || normalizeCountryCode(fromBody.country) === profile.buyer_country;
        merged = {
          company: fromBody.company ?? (profile.company?.trim() || undefined),
          country,
          region: fromBody.region ?? (sameCountry ? profile.buyer_region?.trim() || undefined : undefined),
          vatId: fromBody.vatId ?? (sameCountry ? profile.buyer_vat_id?.trim() || undefined : undefined),
          // An acceptance of an earlier terms version does not cover this order.
          termsAccepted:
            fromBody.termsAccepted ||
            (Boolean(profile.b2b_terms_accepted_at) && profile.b2b_terms_version === B2B_TERMS_VERSION),
        };
      }
    }
    const problem = b2bBuyerError(merged);
    if (problem) throw new B2bBuyerError(problem);
    const country = normalizeCountryCode(merged.country) as string;
    const region = normalizeRegionCode(country, merged.region) ?? undefined;
    await assertBuyerNotSanctioned({ country, region, source: 'checkout', userId, checkout });
    const b2bTermsAcceptanceId = fromBody.termsAccepted
      ? await recordB2bTermsAcceptance({ userId, source: 'checkout', client: buyer?.client, company: merged.company, country })
      : undefined;
    return {
      buyerCompany: merged.company,
      buyerVatId: merged.vatId,
      buyerBillingAddress: buyer?.buyerBillingAddress?.trim() || undefined,
      buyerCountry: country,
      ...(region ? { buyerRegion: region } : {}),
      acceptB2bTerms: fromBody.termsAccepted,
      ...(b2bTermsAcceptanceId ? { b2bTermsAcceptanceId } : {}),
    };
  }

  /** Company country stored on the account, used to price quotes before checkout (null when unknown). */
  async getBuyerPriceCountry(userId?: string | null): Promise<string | null> {
    if (!userId) return null;
    const profile = await this.loadBuyerProfile(userId);
    return normalizeCountryCode(profile?.buyer_country);
  }

  private async loadBuyerProfile(userId: string) {
    try {
      const { rows } = await this.db.getUserBuyerProfile(userId);
      return rows[0] ?? null;
    } catch (error) {
      logger.warn('B2B buyer profile lookup failed', {
        userId,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /** Saves checkout buyer details on the account after the order exists (best effort). */
  private rememberB2bBuyer(userId: string, buyer: BuyerBillingInput, input?: BuyerBillingInput | null): void {
    if (!hasBuyerProfileInput(input)) return;
    dispatchPaymentSideEffect(
      (async () => {
        await this.db.saveUserBuyerProfile(userId, {
          company: buyer.buyerCompany ?? null,
          country: buyer.buyerCountry as string,
          region: buyer.buyerRegion ?? null,
          vatId: buyer.buyerVatId ?? null,
          termsVersion: buyer.acceptB2bTerms ? B2B_TERMS_VERSION : null,
        });
      })(),
      'b2b_buyer_profile',
    );
  }

  private foundingSettings() {
    return readFoundingPromoSettings(process.env, config.stripe.foundingCouponId);
  }

  private async foundingCouponInventory(): Promise<FoundingCouponInventory | null> {
    const settings = this.foundingSettings();
    const id = settings.couponId;
    if (!id) return null;
    const now = Date.now();
    if (this.foundingCouponCache && this.foundingCouponCache.id === id && now - this.foundingCouponCache.at < 15_000) {
      return this.foundingCouponCache.inventory;
    }
    try {
      const coupon = await requireStripe().coupons.retrieve(id);
      const inventory: FoundingCouponInventory = {
        couponId: coupon.id,
        maxRedemptions: coupon.max_redemptions ?? null,
        timesRedeemed: coupon.times_redeemed ?? 0,
        valid: coupon.valid !== false,
      };
      this.foundingCouponCache = { at: now, id, inventory };
      return inventory;
    } catch (err) {
      logger.warn('Founding coupon retrieve failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      this.foundingCouponCache = { at: now, id, inventory: null };
      return null;
    }
  }

  async getFoundingPromoStatus(): Promise<FoundingPromoStatus> {
    const settings = this.foundingSettings();
    const inventory = settings.enabled ? await this.foundingCouponInventory() : null;
    return buildFoundingPromoStatus(settings, inventory);
  }

  async getDeliverableIntroPromoStatus(): Promise<DeliverableIntroPromoStatus> {
    const settings = readDeliverableIntroPromoSettings();
    const { rows } = await this.db.countCompletedDeliverableCustomers(settings.startIso);
    const redeemed = parseInt(rows[0]?.n ?? '0', 10) || 0;
    return buildDeliverableIntroPromoStatus(settings, redeemed);
  }

  async resolveDeliverableCheckoutPrice(listPriceEur: number) {
    const settings = readDeliverableIntroPromoSettings();
    const { rows } = await this.db.countCompletedDeliverableCustomers(settings.startIso);
    const redeemed = parseInt(rows[0]?.n ?? '0', 10) || 0;
    return applyDeliverableIntroPrice(listPriceEur, settings, redeemed);
  }

  /** Same list/charge math as deliverable checkout, so the quote panel shows what will be charged. */
  async getDeliverablePriceQuote(
    deliverableId: string,
    opts?: { comboParts?: string[] | null; industryCategory?: string | null; buyerCountry?: string | null },
  ) {
    const deliverable = getDeliverable(deliverableId);
    if (!deliverable) throw new NotFoundError('Deliverable');
    let comboMeta: ReturnType<typeof resolveDeliverableListPriceEur>;
    try {
      comboMeta = resolveDeliverableListPriceEur(deliverable.id, {
        comboParts: opts?.comboParts,
        industryCategory: opts?.industryCategory,
        buyerCountry: opts?.buyerCountry,
      });
    } catch (err) {
      throw new PaymentError(err instanceof Error ? err.message : 'Invalid deliverable quote');
    }
    const priced = await this.resolveDeliverableCheckoutPrice(comboMeta.listPriceEur);
    return {
      deliverableId: deliverable.id,
      billing: deliverable.billing,
      currency: 'EUR' as const,
      buyerCountry: normalizeCountryCode(opts?.buyerCountry) ?? null,
      countryPriceIndex: comboMeta.countryPriceIndex,
      listPriceEur: priced.listPriceEur,
      chargeEur: priced.chargeEur,
      introApplied: priced.introApplied,
      discountPct: priced.discountPct,
      remainingSlots: priced.remainingSlots,
      ...(comboMeta.comboLineItems ? { comboLineItems: comboMeta.comboLineItems } : {}),
    };
  }

  // ========================
  // STRIPE
  // ========================

  async createStripeCheckoutSession(
    userId: string,
    planSlug: string,
    billingCycle: 'monthly' | 'yearly',
    industryCategory?: string | null,
    buyer?: BuyerBillingInput | null,
    requestedCurrency: BillingCurrency = 'EUR',
  ) {
    const plan = await billingService.getPlanBySlug(planSlug);
    const currency = normalizeBillingCurrency(requestedCurrency);
    const amount = resolveCheckoutAmount(plan, billingCycle, currency);
    // price_data from the SaaS book, so the charge always equals the card in the chosen currency.
    const b2bBuyer = await this.resolveB2bBuyer(userId, buyer, 'stripe_plan');
    const buyerMeta = buyerBillingMeta(b2bBuyer);
    const foundingSettings = this.foundingSettings();
    const foundingInventory = foundingSettings.enabled ? await this.foundingCouponInventory() : null;
    const applyFoundingCoupon = shouldApplyFoundingCoupon(
      foundingSettings,
      foundingInventory,
      industryCategory,
    );

    const { rows: userRows } = await this.db.getUserWithStripeCustomer(userId);

    let customerId = userRows[0]?.stripe_customer_id;

    if (!customerId) {
      const customer = await requireStripe().customers.create({
        email: userRows[0]?.email,
        name: userRows[0]?.name,
        metadata: { userId },
      });
      customerId = customer.id;
    }

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
      {
        price_data: {
          currency: currency.toLowerCase(),
          product_data: {
            name: `${plan.name}${categoryCheckoutLabel(industryCategory)}`,
          },
          unit_amount: Math.round(amount * 100),
          recurring: { interval: billingCycle === 'yearly' ? 'year' : 'month' },
        },
        quantity: 1,
      },
    ];

    const session = await requireStripe().checkout.sessions.create({
      customer: customerId,
      payment_method_types: ['card'],
      line_items: lineItems,
      mode: 'subscription',
      success_url: `${webAppUrl('/dashboard/billing/success')}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: webAppUrl('/dashboard/billing/cancel'),
      ...(applyFoundingCoupon && foundingSettings.couponId
        ? { discounts: [{ coupon: foundingSettings.couponId }] }
        : {}),
      metadata: {
        userId,
        planSlug,
        billingCycle,
        currency,
        industryCategory: industryCategory ?? '',
        ...buyerMeta,
        ...(applyFoundingCoupon ? { foundingPromo: '1' } : {}),
      },
      subscription_data: {
        metadata: {
          userId,
          planSlug,
          currency,
          industryCategory: industryCategory ?? '',
          ...buyerMeta,
          ...(applyFoundingCoupon ? { foundingPromo: '1' } : {}),
        },
        ...(planSlug === 'starter' ? { trial_period_days: 14 } : {}),
      },
    });

    this.rememberB2bBuyer(userId, b2bBuyer, buyer);
    return { sessionId: session.id, url: session.url };
  }

  /**
   * Server-side Stripe Checkout Session verification for the success page.
   * Never trust a bare visit to /success — state comes from Stripe (+ local payment row when present).
   */
  async getStripeCheckoutSessionStatus(userId: string, sessionId: string) {
    const id = sessionId?.trim() ?? '';
    if (!/^cs_[a-zA-Z0-9_]+$/.test(id)) {
      throw new ValidationError('Invalid Stripe checkout session id');
    }
    if (!config.stripe.secretKey?.trim()) {
      throw new PaymentError('Stripe is not configured');
    }

    let session: Stripe.Checkout.Session;
    try {
      session = await requireStripe().checkout.sessions.retrieve(id);
    } catch {
      throw new NotFoundError('Checkout session');
    }

    const metaUserId = (session.metadata?.userId ?? '').trim();
    const { rows: bySession } = await this.db.findStripePaymentBySessionId(id);
    const localBySession = bySession[0] ?? null;

    if (metaUserId && metaUserId !== userId) {
      throw new AuthorizationError('Checkout session does not belong to this account');
    }
    if (localBySession && localBySession.user_id !== userId) {
      throw new AuthorizationError('Checkout session does not belong to this account');
    }
    if (!metaUserId && !localBySession) {
      throw new AuthorizationError('Checkout session ownership could not be verified');
    }

    let localStatus: string | null = localBySession?.status ?? null;
    const paymentMetaId = (session.metadata?.paymentId ?? '').trim();
    if (!localStatus && paymentMetaId) {
      const { rows } = await this.db.getPaymentByIdForUser(paymentMetaId, userId, 'stripe');
      localStatus = rows[0]?.status ?? null;
    }

    const stripePaid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
    const localConfirmed = Boolean(
      localStatus && ['completed', 'paid', 'succeeded', 'active'].includes(localStatus),
    );

    type CheckoutState = 'PAID' | 'PROCESSING' | 'FAILED' | 'CANCELLED' | 'UNKNOWN';
    let state: CheckoutState = 'UNKNOWN';
    let message: string;

    if (session.status === 'expired') {
      state = 'CANCELLED';
      message = 'This checkout session expired before payment was completed.';
    } else if (stripePaid && localConfirmed) {
      state = 'PAID';
      message = 'Payment confirmed. Your order is active.';
    } else if (stripePaid && !localConfirmed) {
      state = 'PROCESSING';
      message = "Payment received. We're confirming your order.";
    } else if (session.status === 'open') {
      state = 'PROCESSING';
      message = 'Checkout is still open. Complete payment in Stripe to continue.';
    } else if (session.status === 'complete' && !stripePaid) {
      state = 'FAILED';
      message = 'Checkout finished but payment was not completed.';
    } else {
      state = 'UNKNOWN';
      message = 'We could not determine payment status yet. Check Billing in a moment.';
    }

    return {
      state,
      message,
      paymentStatus: session.payment_status,
      sessionStatus: session.status,
      livemode: Boolean(session.livemode),
      localPaymentStatus: localStatus,
      purchaseType:
        session.metadata?.purchaseType ?? (session.metadata?.planSlug ? 'platform_plan' : null),
      planSlug: session.metadata?.planSlug ?? null,
      deliverableId: session.metadata?.deliverableId ?? null,
      paymentId: paymentMetaId || localBySession?.id || null,
      sessionId: session.id,
    };
  }

  async createShopCheckoutSession(input: {
    orderId: string;
    siteSlug: string;
    siteTitle: string;
    ownerUserId: string;
    buyerEmail: string;
    buyerName: string;
    items: Array<{ name: string; priceEur: number; quantity: number }>;
    totalEur: number;
  }): Promise<{ sessionId: string; url: string | null }> {
    const webBase = config.app.webUrl.replace(/\/$/, '');
    const session = await requireStripe().checkout.sessions.create({
      customer_email: input.buyerEmail,
      payment_method_types: ['card'],
      line_items: input.items.map((item) => ({
        price_data: {
          currency: 'eur',
          product_data: {
            name: item.name,
            description: `${input.siteTitle} — shop order`,
          },
          unit_amount: Math.round(item.priceEur * 100),
        },
        quantity: Math.max(1, item.quantity),
      })),
      mode: 'payment',
      success_url: `${webBase}/sites/${encodeURIComponent(input.siteSlug)}?order=success`,
      cancel_url: `${webBase}/sites/${encodeURIComponent(input.siteSlug)}?order=cancel`,
      metadata: {
        purchaseType: 'shop_order',
        orderId: input.orderId,
        siteSlug: input.siteSlug,
        ownerUserId: input.ownerUserId,
        buyerName: input.buyerName,
      },
    });
    return { sessionId: session.id, url: session.url };
  }

  async handleStripeWebhook(payload: Buffer, signature: string): Promise<void> {
    let event: Stripe.Event;

    try {
      event = requireStripe().webhooks.constructEvent(payload, signature, config.stripe.webhookSecret);
    } catch {
      throw new PaymentError('Invalid Stripe webhook signature');
    }

    logger.info('Stripe webhook received', { type: event.type });

    const eventId = event.id?.trim();
    if (eventId) {
      const claim = await this.db.claimStripeWebhookEvent(eventId, event.type);
      if (claim.rowCount === 0) {
        logger.info('Stripe webhook already claimed', { eventId, type: event.type });
        return;
      }
    }

    try {
      switch (event.type) {
        case 'checkout.session.completed':
          await this.handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session);
          break;
        case 'customer.subscription.updated':
          await this.handleSubscriptionUpdated(event.data.object as Stripe.Subscription);
          break;
        case 'customer.subscription.deleted':
          await this.handleSubscriptionDeleted(event.data.object as Stripe.Subscription);
          break;
        case 'invoice.payment_succeeded':
          await this.handleInvoicePaymentSucceeded(event.data.object as Stripe.Invoice);
          break;
        case 'invoice.payment_failed':
          await this.handleInvoicePaymentFailed(event.data.object as Stripe.Invoice);
          break;
        case 'charge.refunded':
          await this.handleChargeRefunded(event.data.object as Stripe.Charge);
          break;
        default:
          logger.debug(`Unhandled Stripe event: ${event.type}`);
      }
      if (eventId) await this.db.completeStripeWebhookEvent(eventId);
    } catch (error) {
      if (eventId) {
        await this.db.failStripeWebhookEvent(
          eventId,
          error instanceof Error ? error.message : String(error),
        ).catch((markError) => {
          logger.error('Failed to persist Stripe webhook failure', {
            eventId,
            error: markError instanceof Error ? markError.message : String(markError),
          });
        });
      }
      throw error;
    }
  }

  private async handleCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
    if (session.metadata?.purchaseType === 'shop_order') {
      await this.handleShopOrderCheckoutCompleted(session);
      return;
    }

    if (session.metadata?.purchaseType === 'deliverable') {
      await this.handleDeliverableStripeCheckoutCompleted(session);
      return;
    }

    const { userId, planSlug, billingCycle } = session.metadata || {};
    if (!userId || !planSlug) return;

    const plan = await billingService.getPlanBySlug(planSlug);
    const subscriptionRef = stripeSubscriptionId(session.subscription as string | Stripe.Subscription | null);
    if (!subscriptionRef) return;
    const subscription = await requireStripe().subscriptions.retrieve(subscriptionRef);

    await this.db.runInTransaction(async (client) => {
      await this.db.upsertStripeCheckoutSubscription(client, {
        userId,
        planId: plan.id,
        billingCycle: billingCycle || 'monthly',
        stripeSubscriptionId: subscription.id,
        stripeCustomerId: session.customer as string,
        periodStart: new Date(subscription.current_period_start * 1000),
        periodEnd: new Date(subscription.current_period_end * 1000),
      });

      await this.db.updateUserPlanId(userId, plan.id, client);
    });

    logger.info('Stripe checkout completed', { userId, planSlug });
  }

  private async handleShopOrderCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
    const orderId = session.metadata?.orderId;
    if (!orderId) return;
    const { PublicSiteRepository } = await import('../../public-site/repository/public-site.repository');
    const repo = new PublicSiteRepository();
    await repo.confirmShopOrder(orderId);
    await getSlackNotifier().notify({
      text: `Shop order paid: ${orderId.slice(0, 8)} (${session.metadata?.siteSlug ?? 'site'}) — €${((session.amount_total ?? 0) / 100).toFixed(2)}`,
    });
    logger.info('Shop order confirmed via Stripe', { orderId, sessionId: session.id });
  }

  private async handleSubscriptionUpdated(subscription: Stripe.Subscription): Promise<void> {
    await this.db.updateSubscriptionFromStripeEvent(subscription);
  }

  private async handleSubscriptionDeleted(subscription: Stripe.Subscription): Promise<void> {
    await this.db.cancelSubscriptionByStripeId(subscription.id);

    const { rows } = await this.db.getSubscriptionUserIdByStripeId(subscription.id);
    if (rows[0]) {
      const { rows: starter } = await this.db.getPlanIdBySlug('starter');
      if (starter[0]) {
        await this.db.updateUserPlanId(rows[0].user_id, starter[0].id);
      }
    }
  }

  private async handleInvoicePaymentSucceeded(invoice: Stripe.Invoice): Promise<void> {
    const subscriptionId = stripeSubscriptionId(invoice.subscription as string | Stripe.Subscription | null);
    if (!subscriptionId) return;

    const { rows: subRows } = await this.db.getSubscriptionByStripeId(subscriptionId);

    if (!subRows[0]) return;

    const existing = await this.db.findPaymentByProviderPaymentId('stripe', invoice.id);
    if (existing.rows[0]) {
      logger.info('Stripe invoice payment already recorded', { stripeInvoiceId: invoice.id });
      return;
    }

    const { rows: paymentRows } = await this.db.insertStripeCompletedPayment({
      userId: subRows[0].user_id,
      subscriptionId: subRows[0].id,
      amount: invoice.amount_paid / 100,
      currency: invoice.currency.toUpperCase(),
      stripeInvoiceId: invoice.id,
    });

    const { rows: paidCountRows } = await this.db.countCompletedPaymentsForSubscription(subRows[0].id);
    const completedPaidCount = Number(paidCountRows[0]?.n ?? 0);

    // Create invoice record
    const lineItems = invoice.lines.data.map(line => ({
      description: line.description || 'Subscription',
      amount: line.amount / 100,
      quantity: line.quantity || 1,
    }));

    await billingService.createInvoice({
      userId: subRows[0].user_id,
      subscriptionId: subRows[0].id,
      paymentId: paymentRows[0].id,
      amount: invoice.amount_paid / 100,
      currency: invoice.currency.toUpperCase(),
      lineItems,
      stripeInvoiceId: invoice.id,
    });

    let stripeSubMeta: Stripe.Metadata | null =
      typeof invoice.subscription === 'object' && invoice.subscription && 'metadata' in invoice.subscription
        ? (invoice.subscription as Stripe.Subscription).metadata
        : null;
    // Invoice payloads often carry only the subscription id — retrieve metadata so industry is not dropped.
    if (!stripeSubMeta && subscriptionId) {
      try {
        const sub = await requireStripe().subscriptions.retrieve(subscriptionId);
        stripeSubMeta = sub.metadata ?? null;
      } catch (err) {
        logger.warn('Stripe subscription metadata retrieve skipped', {
          error: err instanceof Error ? err.message : String(err),
          subscriptionId,
        });
      }
    }
    let planSlug = String(stripeSubMeta?.planSlug ?? '');
    let invoiceIndustryCategory = normalizePaymentIndustry(
      typeof stripeSubMeta?.industryCategory === 'string' ? stripeSubMeta.industryCategory : null,
    );
    try {
      const plan = await billingService.getPlanById(subRows[0].plan_id);
      if (!planSlug) planSlug = plan.slug;
      const { rows: userRows } = await this.db.getUserById(subRows[0].user_id);
      const client = userRows[0];
      if (client?.email && invoice.amount_paid > 0) {
        const periodStart = invoice.lines.data[0]?.period?.start
          ? new Date(invoice.lines.data[0].period.start * 1000).toISOString()
          : new Date().toISOString();
        const periodEnd = invoice.lines.data[0]?.period?.end
          ? new Date(invoice.lines.data[0].period.end * 1000).toISOString()
          : new Date().toISOString();
        dispatchPaymentSideEffect(
          paymentNotifications.sendInvoiceConfirmationToClient({
            toEmail: client.email,
            toName: client.name,
            invoiceNumber: invoice.number || invoice.id,
            planName: plan.name,
            planSlug: plan.slug,
            billingCycle: (subRows[0] as { billing_cycle?: string }).billing_cycle ?? 'monthly',
            amount: invoice.amount_paid / 100,
            total: invoice.amount_paid / 100,
            currency: invoice.currency.toUpperCase(),
            paymentId: paymentRows[0].id,
            lineItems,
            periodStart,
            periodEnd,
            purchasedAt: invoice.created
              ? new Date(invoice.created * 1000).toISOString()
              : new Date().toISOString(),
          }),
          'stripe_invoice_email',
        );
      }
    } catch (err) {
      logger.warn('Stripe invoice confirmation email skipped', { error: err, invoiceId: invoice.id });
    }

    dispatchRevenueAllocation({
      paymentId: paymentRows[0].id,
      userId: subRows[0].user_id,
      amount: invoice.amount_paid / 100,
      currency: invoice.currency.toUpperCase(),
      provider: 'stripe',
      metadata: {
        purchaseType: 'platform_plan',
        planSlug,
        billingCycle: (subRows[0] as { billing_cycle?: string }).billing_cycle ?? 'monthly',
        ...(invoiceIndustryCategory ? { industryCategory: invoiceIndustryCategory } : {}),
      },
    });

    const isFirstPaid =
      invoice.amount_paid > 0 &&
      (invoice.billing_reason === 'subscription_create' || completedPaidCount === 1);
    if (isFirstPaid) {
      dispatchAutoFulfillment({
        paymentId: paymentRows[0].id,
        userId: subRows[0].user_id,
        purchaseType: 'platform_plan',
        planSlug: planSlug || null,
        deliverableId: planSlug ? resolvePlanDeliverableId(planSlug) : null,
        industryCategory: invoiceIndustryCategory,
      });
    }
  }

  private async handleInvoicePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
    const subscriptionId = stripeSubscriptionId(invoice.subscription as string | Stripe.Subscription | null);
    if (!subscriptionId) return;

    await this.db.markSubscriptionPastDue(subscriptionId);

    await this.db.insertStripeFailedPayment({
      stripeSubscriptionId: subscriptionId,
      stripeInvoiceId: invoice.id,
      amount: invoice.amount_due / 100,
      currency: invoice.currency.toUpperCase(),
    });
  }

  private async handleChargeRefunded(charge: Stripe.Charge): Promise<void> {
    const paymentIntentId =
      typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id ?? null;
    const { rows } = await this.db.findStripePaymentForRefund({
      chargeId: charge.id,
      paymentIntentId,
    });
    if (!rows[0]) {
      logger.info('Stripe refund ignored — no matching payment', { chargeId: charge.id, paymentIntentId });
      return;
    }
    const refundedAmount = (charge.amount_refunded ?? 0) / 100;
    const fully = Boolean(charge.refunded) || (charge.amount > 0 && (charge.amount_refunded ?? 0) >= charge.amount);
    await this.db.markPaymentRefunded(rows[0].id, refundedAmount, fully);
    await this.db.noteFulfillmentRefund(rows[0].id, fully);
    logger.info('Stripe payment marked refunded', { paymentId: rows[0].id, fully, refundedAmount });
  }

  async cancelSubscription(userId: string): Promise<void> {
    const { rows } = await this.db.getActiveStripeSubscriptionId(userId);

    if (!rows[0]?.stripe_subscription_id) throw new NotFoundError('Active subscription');

    await requireStripe().subscriptions.update(rows[0].stripe_subscription_id, {
      cancel_at_period_end: true,
    });

    await this.db.setSubscriptionCancelAtPeriodEnd(rows[0].stripe_subscription_id);
  }

  async createBillingPortalSession(userId: string): Promise<string> {
    const { rows } = await this.db.getStripeCustomerId(userId);

    if (!rows[0]) throw new PaymentError('No Stripe customer found');

    const session = await requireStripe().billingPortal.sessions.create({
      customer: rows[0].stripe_customer_id,
      return_url: webAppUrl('/dashboard/billing'),
    });

    return session.url;
  }

  // ========================
  // PAYPAL
  // ========================

  private async getPayPalToken(): Promise<string> {
    if (!config.paypal.clientId?.trim() || !config.paypal.clientSecret?.trim()) {
      throw new PaymentError('PayPal is not configured. Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET or use manual payment.');
    }
    const base = config.paypal.mode === 'live'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com';

    const res = await axios.post(`${base}/v1/oauth2/token`, 'grant_type=client_credentials', {
      auth: { username: config.paypal.clientId, password: config.paypal.clientSecret },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 30_000,
    });

    return res.data.access_token;
  }

  async createPayPalOrder(
    userId: string,
    planSlug: string,
    billingCycle: 'monthly' | 'yearly',
    industryCategory?: string | null,
    buyer?: BuyerBillingInput | null,
    requestedCurrency: BillingCurrency = 'EUR',
  ) {
    const plan = await billingService.getPlanBySlug(planSlug);
    const currency = normalizeBillingCurrency(requestedCurrency);
    const amount = resolveCheckoutAmount(plan, billingCycle, currency);
    const b2bBuyer = await this.resolveB2bBuyer(userId, buyer, 'paypal_plan');
    const buyerMeta = buyerBillingMeta(b2bBuyer);

    const finance = getFinanceClient();
    if (finance.isConfigured()) {
      const remote = await finance.createPayPalOrder({
        userId,
        planSlug,
        billingCycle,
        amount,
        currency,
        returnUrl: webAppUrl('/dashboard/billing/paypal/success'),
        cancelUrl: webAppUrl('/dashboard/billing/cancel'),
      });
      if (remote?.orderId) {
        await this.db.insertPendingPayPalPayment({
          userId,
          amount,
          currency,
          orderId: remote.orderId,
          description: `PayPal ${plan.name} ${billingCycle}`,
          metadataJson: JSON.stringify({
            planSlug,
            billingCycle,
            currency,
            industryCategory: industryCategory ?? null,
            orderId: remote.orderId,
            via: 'finance_aggregator',
            ...buyerMeta,
          }),
        });
        this.rememberB2bBuyer(userId, b2bBuyer, buyer);
        return { orderId: remote.orderId, approveUrl: remote.approveUrl ?? '' };
      }
    }

    const token = await this.getPayPalToken();
    const base = config.paypal.mode === 'live'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com';

    const res = await axios.post(
      `${base}/v2/checkout/orders`,
      {
        intent: 'CAPTURE',
        purchase_units: [{
          amount: { currency_code: currency, value: amount.toFixed(2) },
          description: `${plan.name} Plan (${billingCycle})`,
          custom_id: `${userId}:${planSlug}:${billingCycle}`,
        }],
        application_context: {
          return_url: webAppUrl('/dashboard/billing/paypal/success'),
          cancel_url: webAppUrl('/dashboard/billing/cancel'),
        },
      },
      { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, timeout: 30_000 }
    );

    const order = res.data;
    const approveLink = order.links.find((l: any) => l.rel === 'approve')?.href;

    // Store pending payment
    await this.db.insertPendingPayPalPayment({
      userId,
      amount,
      currency,
      orderId: order.id,
      description: `PayPal ${plan.name} ${billingCycle}`,
      metadataJson: JSON.stringify({
        planSlug,
        billingCycle,
        currency,
        industryCategory: industryCategory ?? null,
        orderId: order.id,
        ...buyerMeta,
      }),
    });

    this.rememberB2bBuyer(userId, b2bBuyer, buyer);
    return { orderId: order.id, approveUrl: approveLink };
  }

  async capturePayPalOrder(orderId: string, userId: string): Promise<void> {
    const { rows: ownerRows } = await this.db.getPendingPayPalPaymentByOrderId(orderId);
    if (!ownerRows[0] || ownerRows[0].user_id !== userId) {
      throw new NotFoundError('Order');
    }

    const storedMeta =
      typeof ownerRows[0].metadata === 'string'
        ? (JSON.parse(ownerRows[0].metadata || '{}') as Record<string, unknown>)
        : (ownerRows[0].metadata ?? {});

    let planSlug = String(storedMeta.planSlug ?? '');
    let billingCycle = String(storedMeta.billingCycle ?? '') as 'monthly' | 'yearly';
    let chargeId: string | undefined;

    const finance = getFinanceClient();
    if (finance.isConfigured() && storedMeta.via === 'finance_aggregator') {
      const remote = await finance.capturePayPalOrder(orderId, { userId });
      if (!remote) throw new PaymentError('Finance aggregator PayPal capture failed');
      chargeId =
        typeof remote.captureId === 'string'
          ? remote.captureId
          : typeof remote.chargeId === 'string'
            ? remote.chargeId
            : orderId;
      if (!planSlug) planSlug = String(remote.planSlug ?? '');
      if (!billingCycle) billingCycle = String(remote.billingCycle ?? 'monthly') as 'monthly' | 'yearly';
    } else {
      const token = await this.getPayPalToken();
      const base = config.paypal.mode === 'live'
        ? 'https://api-m.paypal.com'
        : 'https://api-m.sandbox.paypal.com';

      const res = await axios.post(
        `${base}/v2/checkout/orders/${orderId}/capture`,
        {},
        { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, timeout: 30_000 }
      );

      const captureData = res.data;
      const unit = captureData.purchase_units?.[0];
      const capture = unit?.payments?.captures?.[0];
      const [customUserId, customPlanSlug, customBillingCycle] = (unit?.custom_id || '').split(':');

      if (!customUserId || !customPlanSlug) throw new PaymentError('Invalid PayPal order metadata');
      if (customUserId !== userId) throw new PaymentError('PayPal order user mismatch');

      planSlug = customPlanSlug;
      billingCycle = customBillingCycle as 'monthly' | 'yearly';
      chargeId = capture?.id;
    }

    if (!planSlug || !billingCycle) throw new PaymentError('Invalid PayPal order metadata');

    const plan = await billingService.getPlanBySlug(planSlug);

    await this.db.runInTransaction(async (client) => {
      const captured = await this.db.completePayPalCapture(client, orderId, chargeId ?? null);
      if (!captured.rowCount) {
        throw new PaymentError('PayPal order is already captured');
      }

      const now = new Date();
      const periodEnd = new Date(now);
      periodEnd.setMonth(periodEnd.getMonth() + (billingCycle === 'yearly' ? 12 : 1));

      await this.db.insertActiveSubscription(client, {
        userId,
        planId: plan.id,
        billingCycle,
        periodStart: now,
        periodEnd,
      });

      await this.db.updateUserPlanId(userId, plan.id, client);
    });

    logger.info('PayPal order captured', { orderId, userId, planSlug, viaFinance: storedMeta.via === 'finance_aggregator' });
  }

  // ========================
  // WISE (Manual tracking)
  // ========================

  async createWiseTransfer(
    userId: string,
    planSlug: string,
    billingCycle: 'monthly' | 'yearly',
    industryCategory?: string | null,
    buyer?: BuyerBillingInput | null,
    requestedCurrency: BillingCurrency = 'EUR',
  ) {
    const plan = await billingService.getPlanBySlug(planSlug);
    const currency = normalizeBillingCurrency(requestedCurrency);
    const amount = resolveCheckoutAmount(plan, billingCycle, currency);
    const reference = buildTransferReference(userId);
    const b2bBuyer = await this.resolveB2bBuyer(userId, buyer, 'wise_plan');
    const buyerMeta = buyerBillingMeta(b2bBuyer);

    const finance = getFinanceClient();
    if (finance.isConfigured()) {
      const remote = await finance.createWiseTransfer({
        userId,
        planSlug,
        billingCycle,
        amount,
        reference,
        currency,
      });
      if (remote && typeof remote.paymentId === 'string') {
        const { rows } = await this.db.insertPendingWisePayment({
          userId,
          amount,
          currency: currency.toUpperCase(),
          description: `Wise transfer for ${plan.name} plan`,
          metadataJson: JSON.stringify({
            planSlug,
            billingCycle,
            industryCategory: industryCategory ?? null,
            reference,
            remotePaymentId: remote.paymentId,
            via: 'finance_aggregator',
            ...buyerMeta,
          }),
        });
        this.rememberB2bBuyer(userId, b2bBuyer, buyer);
        return {
          paymentId: rows[0].id,
          reference: typeof remote.reference === 'string' ? remote.reference : reference,
          amount: typeof remote.amount === 'number' ? remote.amount : amount,
          currency: typeof remote.currency === 'string' ? remote.currency : currency,
          instructions:
            remote.instructions && typeof remote.instructions === 'object'
              ? (remote.instructions as Record<string, unknown>)
              : buildTransferInstructions(reference, amount, currency, plan.name),
        };
      }
    }

    const { rows } = await this.db.insertPendingWisePayment({
      userId,
      amount,
      currency: currency.toUpperCase(),
      description: `Wise transfer for ${plan.name} plan`,
      metadataJson: JSON.stringify({
        planSlug,
        billingCycle,
        industryCategory: industryCategory ?? null,
        reference,
        instructions: 'pending_manual_verification',
        ...buyerMeta,
      }),
    });

    this.rememberB2bBuyer(userId, b2bBuyer, buyer);
    return {
      paymentId: rows[0].id,
      reference,
      amount,
      currency,
      instructions: buildTransferInstructions(reference, amount, currency, plan.name),
    };
  }

  async confirmWisePayment(paymentId: string, adminId: string): Promise<void> {
    await this.confirmPendingPayment(paymentId, adminId, 'wise');
  }

  private async markPaymentCompletedOnce(client: PoolClient, paymentId: string): Promise<void> {
    const res = await this.db.markPaymentCompleted(client, paymentId);
    if (!res.rowCount) {
      throw new PaymentError('Payment is already confirmed');
    }
  }

  async confirmPendingPayment(
    paymentId: string,
    adminId: string,
    provider: 'wise' | 'manual' | 'kriptoman' | 'stripe' = 'manual'
  ): Promise<void> {
    const { rows } = await this.db.getPaymentForConfirm(paymentId, provider);

    if (!rows[0]) throw new NotFoundError('Payment');
    if (rows[0].status === 'completed') {
      throw new PaymentError('Payment is already confirmed');
    }
    if (rows[0].status !== 'pending' && rows[0].status !== 'processing') {
      throw new PaymentError(`Payment cannot be confirmed from status '${rows[0].status}'`);
    }

    const metadata =
      typeof rows[0].metadata === 'string'
        ? (JSON.parse(rows[0].metadata || '{}') as Record<string, unknown>)
        : (rows[0].metadata ?? {});

    const planSlug = String(metadata.planSlug ?? '');
    const billingCycle = String(metadata.billingCycle ?? 'monthly');
    const purchaseType = String(metadata.purchaseType ?? 'platform_plan');
    const paymentAmount = toMoneyNumber(rows[0].amount);
    const buyer = buyerFromPaymentMetadata(metadata);

    if (purchaseType === 'deliverable') {
      const deliverableId = String(metadata.deliverableId ?? '');
      const deliverable = getDeliverable(deliverableId);
      if (!deliverable) throw new NotFoundError('Deliverable metadata');

      const { rows: userRows } = await this.db.getUserById(rows[0].user_id);
      const client = userRows[0];
      const purchasedAt = new Date().toISOString();
      const lineItems = deliverableInvoiceLineItems({
        name: deliverable.name,
        billing: deliverable.billing,
        amount: paymentAmount,
        comboLineItems: metadata.comboLineItems,
      });

      const tax = invoiceTaxFor(buyer, paymentAmount, rows[0].currency);
      const createdInvoice = await this.db.runInTransaction(async (tx) => {
        await this.markPaymentCompletedOnce(tx, paymentId);
        return billingService.createInvoice({
          userId: rows[0].user_id,
          paymentId,
          ...invoiceAmounts(tax, paymentAmount),
          currency: rows[0].currency,
          lineItems,
          billingDetails: {
            receiptType: 'deliverable_purchase',
            ...invoiceIssuerBillingDetails(tax),
            supplyDate: purchasedAt,
            paymentReference: paymentReferenceFromMetadata(metadata) ?? null,
            deliverableId,
            industryCategory: metadata.industryCategory ?? null,
            billing: deliverable.billing,
            planName: deliverable.name,
            planSlug: deliverable.id,
            billingCycle: deliverable.billing,
            clientName: resolveFulfillmentClientName(client),
            clientEmail: client?.email ?? null,
            ...invoiceBuyerBillingDetails(buyer, tax),
          },
        }, tx);
      });

      if (client?.email) {
        const inv = createdInvoice as { invoice_number?: string };
        const invoiceNumber = inv?.invoice_number ?? `DEL-${paymentId.slice(0, 8).toUpperCase()}`;
        dispatchPaymentSideEffect(
          paymentNotifications.sendInvoiceConfirmationToClient({
            toEmail: client.email,
            toName: client.name,
            invoiceNumber,
            planName: deliverable.name,
            planSlug: deliverable.id,
            planDescription: deliverable.description,
            billingCycle: deliverable.billing,
            amount: paymentAmount,
            total: paymentAmount,
            currency: rows[0].currency,
            paymentId,
            lineItems,
            periodStart: purchasedAt,
            periodEnd: purchasedAt,
            purchasedAt,
            paymentReference: paymentReferenceFromMetadata(metadata),
            buyer,
            userId: rows[0].user_id,
          }),
          'deliverable_invoice_email',
        );
      }

      logger.info('Deliverable payment confirmed', { paymentId, deliverableId, adminId });

      dispatchRevenueAllocation({
        paymentId,
        userId: rows[0].user_id,
        amount: paymentAmount,
        currency: rows[0].currency,
        provider,
        metadata,
      });

      dispatchAutoFulfillment({
        paymentId,
        userId: rows[0].user_id,
        purchaseType: 'deliverable',
        deliverableId,
        industryCategory: normalizePaymentIndustry(
          typeof metadata.industryCategory === 'string' ? metadata.industryCategory : null,
        ),
        clientName: resolveFulfillmentClientName(client),
        clientEmail: client?.email ?? null,
        comboComponentPackageIds: comboComponentPackageIdsFromMetadata(metadata),
      });
      dispatchFactoryPhaseAutoEvaluate();
      return;
    }

    if (!planSlug) throw new NotFoundError('Payment plan metadata');

    const plan = await billingService.getPlanBySlug(planSlug);
    const { rows: planUserRows } = await this.db.getUserById(rows[0].user_id);
    const planClient = planUserRows[0];

    const invoiceLineItems = [{
      description: `${plan.name} Plan (${billingCycle})`,
      amount: paymentAmount,
      quantity: 1,
    }];

    const tax = invoiceTaxFor(buyer, paymentAmount, rows[0].currency);
    const { activation, created } = await this.db.runInTransaction(async (client) => {
      await this.markPaymentCompletedOnce(client, paymentId);

      const subscription = await this.activateLocalSubscription(
        client,
        rows[0].user_id,
        plan.id,
        billingCycle as 'monthly' | 'yearly'
      );

      const invoice = await billingService.createInvoice({
        userId: rows[0].user_id,
        subscriptionId: subscription.subscriptionId,
        paymentId,
        ...invoiceAmounts(tax, paymentAmount),
        currency: rows[0].currency,
        lineItems: invoiceLineItems,
        billingDetails: {
          receiptType: 'purchase_confirmation',
          ...invoiceIssuerBillingDetails(tax),
          planName: plan.name,
          planSlug: plan.slug,
          planDescription: plan.description,
          billingCycle,
          periodStart: subscription.periodStart.toISOString(),
          periodEnd: subscription.periodEnd.toISOString(),
          supplyDate: subscription.periodStart.toISOString(),
          paymentReference: paymentReferenceFromMetadata(metadata) ?? null,
          clientName: resolveFulfillmentClientName(planClient),
          clientEmail: planClient?.email ?? null,
          ...invoiceBuyerBillingDetails(buyer, tax),
        },
      }, client);

      return { activation: subscription, created: invoice };
    });

    const invoiceRecord = {
      invoice: created as {
        invoice_number: string;
        total_amount: number;
        amount: number;
        currency: string;
        created_at?: string;
      },
      subscription: activation,
      lineItems: invoiceLineItems,
    };

    logger.info('Pending payment confirmed', { paymentId, adminId, provider });

    dispatchRevenueAllocation({
      paymentId,
      userId: rows[0].user_id,
      amount: paymentAmount,
      currency: rows[0].currency,
      provider,
      metadata: { ...metadata, planSlug, billingCycle, purchaseType: 'platform_plan' },
    });

    if (!invoiceRecord?.invoice?.invoice_number) return;

    const { invoice, subscription, lineItems } = invoiceRecord;
    const purchasedAt = invoice.created_at ?? new Date().toISOString();

    if (planClient?.email) {
      dispatchPaymentSideEffect(
        paymentNotifications.sendInvoiceConfirmationToClient({
          toEmail: planClient.email,
          toName: planClient.name,
          invoiceNumber: invoice.invoice_number,
          planName: plan.name,
          planSlug: plan.slug,
          planDescription: plan.description,
          billingCycle,
          amount: Number(invoice.amount),
          total: Number(invoice.total_amount),
          currency: invoice.currency,
          paymentId,
          lineItems,
          periodStart: subscription.periodStart.toISOString(),
          periodEnd: subscription.periodEnd.toISOString(),
          purchasedAt,
          paymentReference: paymentReferenceFromMetadata(metadata),
          buyer,
          userId: rows[0].user_id,
        }),
        'invoice_email'
      );
    }
    dispatchPaymentSideEffect(
      paymentNotifications.createInAppPaymentNotification(
        rows[0].user_id,
        'payment_confirmed',
        'Purchase confirmed',
        paymentNotifications.buildPurchaseConfirmedMessage({
          planName: plan.name,
          billingCycle,
          total: Number(invoice.total_amount),
          currency: invoice.currency,
          invoiceNumber: invoice.invoice_number,
          periodEnd: subscription.periodEnd.toISOString(),
        }),
        {
          paymentId,
          invoiceNumber: invoice.invoice_number,
          planSlug: plan.slug,
          planName: plan.name,
          billingCycle,
          periodEnd: subscription.periodEnd.toISOString(),
        }
      ),
      'payment_confirmed_notification'
    );

    dispatchAutoFulfillment({
      paymentId,
      userId: rows[0].user_id,
      purchaseType: 'platform_plan',
      planSlug,
      industryCategory: normalizePaymentIndustry(
        typeof metadata.industryCategory === 'string' ? metadata.industryCategory : null,
      ),
      clientName: resolveFulfillmentClientName(planClient),
      clientEmail: planClient?.email ?? null,
    });
    dispatchFactoryPhaseAutoEvaluate();
  }

  // ========================
  // MANUAL (bez firme / pre Stripe-a)
  // ========================

  async userHasStripeCustomer(userId: string): Promise<boolean> {
    const { rows } = await this.db.getStripeCustomerId(userId);
    return Boolean(rows[0]?.stripe_customer_id?.trim());
  }

  getPaymentMethods() {
    const mode = config.payments.mode;
    const manual = getManualPaymentConfig();
    const methods: Array<{ id: string; label: string; description: string; available: boolean }> = [];
    const stripeKey = config.stripe.secretKey?.trim() ?? '';
    const stripeReady = Boolean(stripeKey);
    const stripeLivemode = stripeKey.startsWith('sk_live_');

    if (stripeReady) {
      methods.push({
        id: 'stripe',
        label: 'Card (Stripe)',
        description: stripeLivemode
          ? 'Pay by card — Stripe live checkout.'
          : 'Pay by card — Stripe TEST mode. No live charges.',
        available: true,
      });
    }

    if (config.paypal.clientId && config.paypal.clientSecret) {
      methods.push({
        id: 'paypal',
        label: 'PayPal',
        description: 'Sandbox or live PayPal account.',
        available: true,
      });
    }

    const finance = getFinanceClient();
    const wiseConfigured = finance.isConfigured();
    if (wiseConfigured) {
      methods.push({
        id: 'wise',
        label: 'International transfer (Wise)',
        description: 'Wise transfer via finance integration — manual confirmation after funds arrive.',
        available: true,
      });
    }

    const kriptoman = getKriptomanClient();
    if (config.kriptoman.enabled && kriptoman.isConfigured()) {
      methods.push({
        id: 'kriptoman',
        label: 'Crypto (Kriptoman)',
        description: 'Pay USDT/BTC via Kriptoman checkout link.',
        available: true,
      });
    }

    // Bank transfer is independently configurable (not hidden merely because Stripe exists).
    const manualEnabled = process.env.PAYMENTS_MANUAL_ENABLED !== 'false';
    if (manualEnabled && (mode === 'manual' || manual.configured)) {
      methods.push({
        id: 'manual',
        label: 'Bank transfer',
        description: 'Pay by bank transfer — activation after admin confirmation.',
        available: manual.configured,
      });
    }

    // Effective mode: never advertise live when the Stripe secret is test-shaped.
    const effectiveMode =
      stripeLivemode
        ? 'live'
        : stripeReady
          ? 'sandbox'
          : mode === 'manual'
            ? 'manual'
            : 'sandbox';

    return {
      mode: effectiveMode,
      stripeLivemode,
      methods,
      manualConfigured: Boolean(config.payments.manual.accountName && config.payments.manual.iban),
      note: stripeReady
        ? stripeLivemode
          ? 'Card checkout via Stripe live.'
          : 'Card checkout via Stripe TEST. Live charges are not enabled.'
        : mode === 'manual'
          ? 'Card checkout is not configured yet. Add STRIPE_SECRET_KEY (sk_test_…) to enable Stripe.'
          : undefined,
      manualSetupMissing: !stripeReady && !manual.configured,
    };
  }

  async createManualCheckout(
    userId: string,
    planSlug: string,
    billingCycle: 'monthly' | 'yearly',
    industryCategory?: string,
    buyer?: BuyerBillingInput | null,
    requestedCurrency: BillingCurrency = 'EUR',
  ) {
    const manualCfg = getManualPaymentConfig();
    if (!manualCfg.configured) {
      throw new PaymentError('Manual bank transfer is not enabled. Set bank details in .env if you need IBAN fallback.');
    }

    const plan = await billingService.getPlanBySlug(planSlug);
    const currency = normalizeBillingCurrency(requestedCurrency);
    const amount = resolveCheckoutAmount(plan, billingCycle, currency);
    const reference = buildTransferReference(userId);
    const categoryLabel = categoryCheckoutLabel(industryCategory);
    const b2bBuyer = await this.resolveB2bBuyer(userId, buyer, 'manual_plan');
    const buyerMeta = buyerBillingMeta(b2bBuyer);

    const { rows } = await this.db.insertManualPendingPayment({
      userId,
      amount,
      currency: currency.toUpperCase(),
      description: `Manual bank transfer — ${plan.name} (${billingCycle})${categoryLabel}`,
      metadataJson: JSON.stringify({
        planSlug,
        billingCycle,
        currency,
        reference,
        ...(industryCategory ? { industryCategory } : {}),
        ...buyerMeta,
      }),
    });

    const instructions = buildTransferInstructions(reference, amount, currency, plan.name);
    const paymentId = rows[0].id;

    const { rows: userRows } = await this.db.getUserById(userId);
    if (userRows[0]?.email) {
      dispatchPaymentSideEffect(
        paymentNotifications.sendManualCheckoutInstructions({
          toEmail: userRows[0].email,
          toName: userRows[0].name,
          planName: plan.name,
          planSlug: plan.slug,
          planDescription: plan.description,
          billingCycle,
          amount,
          currency: currency.toUpperCase(),
          reference,
          instructions,
          paymentId,
          buyer: invoiceBuyerFromInput(b2bBuyer),
          userId,
        }),
        'manual_checkout_email'
      );
    }

    dispatchPaymentSideEffect(
      paymentNotifications.createInAppPaymentNotification(
        userId,
        'payment_pending',
        'Payment instructions sent',
        `Check your email or dashboard for IBAN and reference ${reference}.`,
        { paymentId, reference }
      ),
      'checkout_in_app_notification'
    );

    this.rememberB2bBuyer(userId, b2bBuyer, buyer);
    return {
      paymentId,
      reference,
      amount,
      currency: currency.toUpperCase(),
      instructions,
    };
  }

  async createDeliverableManualCheckout(
    userId: string,
    input: {
      deliverableId: string;
      industryCategory?: string;
      comboParts?: string[];
      paymentProvider?: PaymentProviderId;
      marketIntensity?: number;
      tamEstimateUsd?: number;
      competitionScore?: number;
      maintenanceTierId?: string;
      seoSiteUrl?: string;
      seoCompetitorUrls?: string[];
    } & BuyerBillingInput
  ) {
    const manualCfg = getManualPaymentConfig();
    if (!manualCfg.configured) {
      throw new PaymentError('Manual bank transfer is not enabled.');
    }
    const b2bBuyer = await this.resolveB2bBuyer(userId, input, 'manual_deliverable');
    const buyerMeta = buyerBillingMeta(b2bBuyer);

    const deliverable = getDeliverable(input.deliverableId);
    if (!deliverable) throw new PaymentError('Unknown deliverable');
    if (!canCheckoutPackage(input.deliverableId)) {
      throw new PaymentError(
        'This package is not available for self-serve checkout at the current budget/production profile. Contact sales.',
      );
    }

    let maintenanceTier: ReturnType<typeof resolveOptionalMaintenanceTier> = null;
    try {
      maintenanceTier = resolveOptionalMaintenanceTier(
        deliverable.id,
        deliverable.billing,
        input.maintenanceTierId,
        b2bBuyer.buyerCountry,
      );
    } catch (err) {
      throw new PaymentError(err instanceof Error ? err.message : 'Invalid maintenance tier');
    }

    let priceMeta: ReturnType<typeof resolveDeliverableListPriceEur>;
    try {
      priceMeta = resolveDeliverableListPriceEur(deliverable.id, {
        comboParts: input.comboParts,
        industryCategory: input.industryCategory,
        buyerCountry: b2bBuyer.buyerCountry,
      });
    } catch (err) {
      throw new PaymentError(err instanceof Error ? err.message : 'Invalid deliverable checkout');
    }
    const seoAudit = seoAuditIntakeOrThrow(deliverable.id, priceMeta.comboPartBaseIds, input);
    const priced = await this.resolveDeliverableCheckoutPrice(priceMeta.listPriceEur);
    const amount = priced.chargeEur;
    const currency = 'EUR';
    const reference = buildTransferReference(userId);
    // Industry SKUs (`base__industry`) lock industry into the id — prefer that over body.
    const { industryCategory, lockedIndustry } = requireCheckoutIndustry(
      [deliverable.id, input.deliverableId],
      priceMeta.industryCategory ?? input.industryCategory,
    );
    // Name already includes industry for industry packages — avoid "Healthcare (Healthcare)".
    const categoryLabel = lockedIndustry ? '' : categoryCheckoutLabel(industryCategory);

    const { rows } = await this.db.insertManualPendingPayment({
      userId,
      amount,
      currency: currency.toUpperCase(),
      description: `Deliverable — ${deliverable.name}${categoryLabel}`,
      metadataJson: JSON.stringify({
        purchaseType: 'deliverable',
        deliverableId: deliverable.id,
        industryCategory,
        billing: deliverable.billing,
        reference,
        listPriceEur: priced.listPriceEur,
        chargeEur: priced.chargeEur,
        countryPriceIndex: priceMeta.countryPriceIndex,
        introPromo: priced.introApplied ? '1' : '0',
        introDiscountPct: priced.discountPct,
        introPromoLabel: priced.promoLabel,
        maintenanceTierId: maintenanceTier?.id ?? null,
        maintenanceMonthlyEur: maintenanceTier?.monthlyEur ?? null,
        maintenanceLabel: maintenanceTier?.label ?? null,
        ...(priceMeta.comboPartBaseIds
          ? {
              comboPartBaseIds: priceMeta.comboPartBaseIds,
              comboComponentPackageIds: priceMeta.comboComponentPackageIds,
              comboLineItems: priceMeta.comboLineItems,
            }
          : {}),
        ...(seoAudit ? { seoAudit } : {}),
        ...buyerMeta,
      }),
    });

    const instructions = buildTransferInstructions(reference, amount, currency, deliverable.name);
    const paymentId = rows[0].id;

    const { rows: userRows } = await this.db.getUserById(userId);
    if (userRows[0]?.email) {
      dispatchPaymentSideEffect(
        paymentNotifications.sendManualCheckoutInstructions({
          toEmail: userRows[0].email,
          toName: userRows[0].name,
          planName: deliverable.name,
          planSlug: deliverable.id,
          planDescription: deliverable.description,
          billingCycle: deliverable.billing,
          amount,
          currency: currency.toUpperCase(),
          reference,
          instructions,
          paymentId,
          buyer: buyerFromPaymentMetadata(buyerMeta),
          userId,
        }),
        'deliverable_checkout_email'
      );
    }

    dispatchPaymentSideEffect(
      paymentNotifications.createInAppPaymentNotification(
        userId,
        'payment_pending',
        'Delivery instructions',
        `Reference ${reference} · ${deliverable.name}`,
        { paymentId, reference, deliverableId: deliverable.id }
      ),
      'deliverable_checkout_in_app'
    );

    this.rememberB2bBuyer(userId, b2bBuyer, input);
    return {
      paymentId,
      reference,
      amount,
      currency: currency.toUpperCase(),
      instructions,
      listPriceEur: priced.listPriceEur,
      introPromo: priced.introApplied,
      introDiscountPct: priced.discountPct,
      introPromoLabel: priced.promoLabel,
      quote: {
        deliverableName: deliverable.name,
        clientPriceEur: amount,
        listPriceEur: priced.listPriceEur,
        introPromo: priced.introApplied,
      },
    };
  }

  async createDeliverableStripeCheckout(
    userId: string,
    input: {
      deliverableId: string;
      industryCategory?: string;
      comboParts?: string[];
      marketIntensity?: number;
      tamEstimateUsd?: number;
      competitionScore?: number;
      maintenanceTierId?: string;
      seoSiteUrl?: string;
      seoCompetitorUrls?: string[];
    } & BuyerBillingInput
  ) {
    if (!config.stripe.secretKey) {
      throw new PaymentError('Stripe is not configured. Add STRIPE_SECRET_KEY (sk_test_… or sk_live_…).');
    }
    const b2bBuyer = await this.resolveB2bBuyer(userId, input, 'stripe_deliverable');
    const buyerMeta = buyerBillingMeta(b2bBuyer);

    const deliverable = getDeliverable(input.deliverableId);
    if (!deliverable) throw new PaymentError('Unknown deliverable');
    if (!canCheckoutPackage(input.deliverableId)) {
      throw new PaymentError(
        'This package is not available for self-serve checkout at the current budget/production profile. Contact sales.',
      );
    }

    let maintenanceTier: ReturnType<typeof resolveOptionalMaintenanceTier> = null;
    try {
      maintenanceTier = resolveOptionalMaintenanceTier(
        deliverable.id,
        deliverable.billing,
        input.maintenanceTierId,
        b2bBuyer.buyerCountry,
      );
    } catch (err) {
      throw new PaymentError(err instanceof Error ? err.message : 'Invalid maintenance tier');
    }

    let priceMeta: ReturnType<typeof resolveDeliverableListPriceEur>;
    try {
      priceMeta = resolveDeliverableListPriceEur(deliverable.id, {
        comboParts: input.comboParts,
        industryCategory: input.industryCategory,
        buyerCountry: b2bBuyer.buyerCountry,
      });
    } catch (err) {
      throw new PaymentError(err instanceof Error ? err.message : 'Invalid deliverable checkout');
    }
    const seoAudit = seoAuditIntakeOrThrow(deliverable.id, priceMeta.comboPartBaseIds, input);
    const priced = await this.resolveDeliverableCheckoutPrice(priceMeta.listPriceEur);
    const amount = priced.chargeEur;
    const currency = 'EUR';
    const { industryCategory, lockedIndustry } = requireCheckoutIndustry(
      [deliverable.id, input.deliverableId],
      priceMeta.industryCategory ?? input.industryCategory,
    );
    const categoryLabel = lockedIndustry ? '' : categoryCheckoutLabel(industryCategory);

    const { rows } = await this.db.insertStripePendingPayment({
      userId,
      amount,
      currency,
      description: `Deliverable — ${deliverable.name}${categoryLabel}`,
      metadataJson: JSON.stringify({
        purchaseType: 'deliverable',
        deliverableId: deliverable.id,
        industryCategory,
        billing: deliverable.billing,
        listPriceEur: priced.listPriceEur,
        chargeEur: priced.chargeEur,
        countryPriceIndex: priceMeta.countryPriceIndex,
        introPromo: priced.introApplied ? '1' : '0',
        introDiscountPct: priced.discountPct,
        introPromoLabel: priced.promoLabel,
        maintenanceTierId: maintenanceTier?.id ?? null,
        maintenanceMonthlyEur: maintenanceTier?.monthlyEur ?? null,
        maintenanceLabel: maintenanceTier?.label ?? null,
        ...(priceMeta.comboPartBaseIds
          ? {
              comboPartBaseIds: priceMeta.comboPartBaseIds,
              comboComponentPackageIds: priceMeta.comboComponentPackageIds,
              comboLineItems: priceMeta.comboLineItems,
            }
          : {}),
        ...(seoAudit ? { seoAudit } : {}),
        ...buyerMeta,
      }),
    });

    const paymentId = rows[0].id;
    const { rows: userRows } = await this.db.getUserById(userId);
    const checkoutParams = buildDeliverableStripeSessionParams({
      deliverable,
      amountEur: amount,
      categoryLabel,
      maintenanceTier,
      paymentId,
      userId,
      industryCategory: industryCategory ?? undefined,
    });

    const session = await requireStripe().checkout.sessions.create({
      customer_email: userRows[0]?.email ?? undefined,
      payment_method_types: ['card'],
      line_items: checkoutParams.lineItems,
      mode: checkoutParams.mode,
      ...(checkoutParams.subscriptionData ? { subscription_data: checkoutParams.subscriptionData } : {}),
      success_url: webAppUrl(
        `/dashboard/billing/success?session_id={CHECKOUT_SESSION_ID}&deliverable=${encodeURIComponent(deliverable.id)}`,
      ),
      cancel_url: webAppUrl('/pricing?payment=cancel'),
      metadata: {
        purchaseType: 'deliverable',
        paymentId,
        userId,
        deliverableId: deliverable.id,
        industryCategory: industryCategory ?? '',
        maintenanceTierId: maintenanceTier?.id ?? '',
        checkoutMode: checkoutParams.mode,
        introPromo: priced.introApplied ? '1' : '0',
        listPriceEur: String(priced.listPriceEur),
        chargeEur: String(priced.chargeEur),
      },
    });

    await this.db.updateProviderPaymentId(paymentId, session.id);

    logger.info('Stripe deliverable checkout created', {
      paymentId,
      deliverableId: deliverable.id,
      sessionId: session.id,
      introPromo: priced.introApplied,
      listPriceEur: priced.listPriceEur,
      chargeEur: priced.chargeEur,
    });

    this.rememberB2bBuyer(userId, b2bBuyer, input);
    return {
      paymentId,
      sessionId: session.id,
      url: session.url,
      amount,
      currency,
      listPriceEur: priced.listPriceEur,
      introPromo: priced.introApplied,
      introDiscountPct: priced.discountPct,
      introPromoLabel: priced.promoLabel,
    };
  }

  private async handleDeliverableStripeCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
    const paymentId = session.metadata?.paymentId;
    if (!paymentId || session.payment_status !== 'paid') return;

    const { rows: pendingRows } = await this.db.getPaymentForConfirm(paymentId, 'stripe');
    const expectedCents = Math.round(Number(pendingRows[0]?.amount ?? NaN) * 100);
    if (!pendingRows[0] || !Number.isFinite(expectedCents) || session.amount_total !== expectedCents) {
      logger.warn('Stripe deliverable webhook amount mismatch', {
        paymentId,
        amountTotal: session.amount_total ?? null,
        expectedCents: Number.isFinite(expectedCents) ? expectedCents : null,
      });
      return;
    }

    const subscriptionId = stripeSubscriptionId(session.subscription as string | Stripe.Subscription | null);
    if (subscriptionId) {
      await this.db.patchPaymentMetadata(paymentId, {
        stripeSubscriptionId: subscriptionId,
        maintenanceTierId: session.metadata?.maintenanceTierId || null,
      });
    }

    try {
      await this.confirmPendingPayment(paymentId, 'stripe-webhook', 'stripe');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('already confirmed')) return;
      throw err;
    }
  }

  async rejectPendingPayment(paymentId: string, adminId: string, reason: string): Promise<void> {
    const trimmed = reason.trim();
    if (trimmed.length < 3) throw new ValidationError('Rejection reason is required');

    const { rows } = await this.db.getPaymentForAdminReject(paymentId);
    if (!rows[0]) throw new NotFoundError('Payment');
    const row = rows[0];
    if (row.status === 'completed') throw new PaymentError('Payment is already confirmed');
    if (row.status !== 'pending' && row.status !== 'processing') {
      throw new PaymentError(`Payment cannot be rejected from status '${row.status}'`);
    }

    const metadata = parsePaymentMetadata(row.metadata as Record<string, unknown> | string);
    const patch = {
      ...metadata,
      rejectionReason: trimmed,
      rejectedAt: new Date().toISOString(),
      rejectedBy: adminId,
    };

    const rejected = await this.db.markPaymentRejected(paymentId, patch);
    if (!rejected.rowCount) {
      throw new PaymentError('Payment is already confirmed or rejected');
    }

    await query(
      `INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, severity, payload)
       VALUES ($1, 'admin_payment_rejected', 'payment', $2, 'info', $3)`,
      [
        adminId,
        paymentId,
        JSON.stringify({
          reason: trimmed,
          provider: row.provider,
          userId: row.user_id,
          amount: row.amount,
          currency: row.currency,
        }),
      ],
    );

    const deliverableId = typeof metadata.deliverableId === 'string' ? metadata.deliverableId : null;
    const planSlug = typeof metadata.planSlug === 'string' ? metadata.planSlug : null;
    const deliverable = deliverableId ? getDeliverable(deliverableId) : null;
    const productLabel =
      deliverable?.name ?? planSlug ?? row.description ?? 'your order';

    if (row.email) {
      dispatchPaymentSideEffect(
        paymentNotifications.sendPaymentRejectedToClient({
          toEmail: row.email,
          toName: row.name,
          productLabel,
          amount: toMoneyNumber(row.amount),
          currency: row.currency,
          reason: trimmed,
          paymentId,
        }),
        'payment_rejected_email',
      );
    }

    dispatchPaymentSideEffect(
      paymentNotifications.createInAppPaymentNotification(
        row.user_id,
        'payment_pending',
        'Payment not confirmed',
        `We could not confirm your payment for ${productLabel}. Reason: ${trimmed}`,
        { paymentId, rejectionReason: trimmed, status: 'failed' },
      ),
      'payment_rejected_in_app',
    );

    logger.info('Payment rejected by admin', { paymentId, adminId, provider: row.provider });
  }

  async markManualPaymentSent(paymentId: string, userId: string): Promise<void> {
    const { rows } = await this.db.getManualPaymentOwnerStatus(paymentId);

    if (!rows[0] || rows[0].user_id !== userId) throw new NotFoundError('Payment');
    if (rows[0].status !== 'pending') {
      throw new PaymentError(`Payment is already '${rows[0].status}'`);
    }

    await this.db.markManualPaymentProcessing(paymentId);

    logger.info('Manual payment marked as sent', { paymentId, userId });

    const { rows: paymentRows } = await this.db.getPaymentByIdForUser(paymentId, userId, 'manual');
    const payment = paymentRows[0];
    if (!payment) return;

    const metadata = parsePaymentMetadata(payment.metadata);
    const purchaseType = String(metadata.purchaseType ?? 'platform_plan');
    const reference = String(metadata.reference ?? '');

    const { rows: userRows } = await this.db.getUserById(userId);
    const user = userRows[0];
    if (!user) return;

    if (purchaseType === 'deliverable') {
      const deliverableId = String(metadata.deliverableId ?? '');
      const deliverable = getDeliverable(deliverableId);
      dispatchPaymentSideEffect(
        paymentNotifications.notifyAdminPaymentPending({
          userEmail: user.email,
          userName: user.name,
          planName: deliverable?.name ?? deliverableId,
          billingCycle: String(metadata.billing ?? 'one_time'),
          amount: Number(payment.amount),
          currency: payment.currency,
          reference,
          paymentId,
        }),
        'admin_pending_email'
      );
      return;
    }

    const planSlug = String(metadata.planSlug ?? '');
    const billingCycle = String(metadata.billingCycle ?? 'monthly');
    if (!planSlug) return;

    const plan = await billingService.getPlanBySlug(planSlug);

    dispatchPaymentSideEffect(
      paymentNotifications.notifyAdminPaymentPending({
        userEmail: user.email,
        userName: user.name,
        planName: plan.name,
        billingCycle,
        amount: Number(payment.amount),
        currency: payment.currency,
        reference,
        paymentId,
      }),
      'admin_pending_email'
    );
  }

  private async activateLocalSubscription(
    client: PoolClient,
    userId: string,
    planId: string,
    billingCycle: 'monthly' | 'yearly'
  ): Promise<{ subscriptionId: string; periodStart: Date; periodEnd: Date }> {
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + (billingCycle === 'yearly' ? 12 : 1));

    const { rows: subRows } = await this.db.insertActiveSubscriptionReturningId(client, {
      userId,
      planId,
      billingCycle,
      periodStart: now,
      periodEnd,
    });

    await this.db.updateUserPlanId(userId, planId, client);
    return { subscriptionId: subRows[0].id, periodStart: now, periodEnd };
  }

  // ========================
  // KRIPTOMAN (crypto checkout)
  // ========================

  async createKriptomanCheckout(
    userId: string,
    planSlug: string,
    billingCycle: 'monthly' | 'yearly',
    cryptoCurrency?: string,
    industryCategory?: string,
    buyer?: BuyerBillingInput | null,
    requestedCurrency: BillingCurrency = 'EUR',
  ) {
    const client = getKriptomanClient();
    if (!config.kriptoman.enabled || !client.isConfigured()) {
      throw new PaymentError(
        'Kriptoman is not enabled. Set KRIPTOMAN_ENABLED=true and KRIPTOMAN_URL + KRIPTOMAN_API_KEY (or FINANCE aggregator).'
      );
    }

    const plan = await billingService.getPlanBySlug(planSlug);
    const currency = normalizeBillingCurrency(requestedCurrency);
    const amount = resolveCheckoutAmount(plan, billingCycle, currency);
    const asset = (cryptoCurrency ?? config.kriptoman.defaultCrypto).toUpperCase();
    const categoryLabel = categoryCheckoutLabel(industryCategory);
    const b2bBuyer = await this.resolveB2bBuyer(userId, buyer, 'kriptoman_plan');
    const buyerMeta = buyerBillingMeta(b2bBuyer);

    const { rows } = await this.db.insertKriptomanPendingPayment({
      userId,
      amount,
      currency: currency.toUpperCase(),
      description: `Kriptoman — ${plan.name} (${billingCycle})${categoryLabel}`,
      metadataJson: JSON.stringify({
        planSlug,
        billingCycle,
        currency,
        cryptoCurrency: asset,
        ...(industryCategory ? { industryCategory } : {}),
        ...buyerMeta,
      }),
    });

    const paymentId = rows[0].id;
    const callbackUrl = `${config.app.url}/api/v1/payments/kriptoman/webhook`;
    const invoice = await client.createInvoice({
      externalId: paymentId,
      amount,
      currency: currency.toUpperCase(),
      cryptoCurrency: asset,
      description: `${plan.name} ${billingCycle}`,
      callbackUrl,
      successUrl: `${webAppUrl('/dashboard/billing/success')}?provider=kriptoman&payment_id=${paymentId}`,
      cancelUrl: webAppUrl('/dashboard/billing/cancel?provider=kriptoman'),
      metadata: { userId, planSlug, billingCycle, paymentId },
    });

    if (!invoice) {
      throw new PaymentError('Kriptoman invoice creation failed');
    }

    await this.db.updateKriptomanPaymentMetadata(
      paymentId,
      invoice.invoiceId,
      JSON.stringify({
        planSlug,
        billingCycle,
        cryptoCurrency: asset,
        kriptoman: {
          paymentUrl: invoice.paymentUrl,
          payAddress: invoice.payAddress,
          cryptoAmount: invoice.cryptoAmount,
          expiresAt: invoice.expiresAt,
        },
      })
    );

    this.rememberB2bBuyer(userId, b2bBuyer, buyer);
    return {
      paymentId,
      invoiceId: invoice.invoiceId,
      paymentUrl: invoice.paymentUrl,
      payAddress: invoice.payAddress,
      cryptoAmount: invoice.cryptoAmount,
      cryptoCurrency: invoice.cryptoCurrency ?? asset,
      amount,
      currency: currency.toUpperCase(),
      expiresAt: invoice.expiresAt,
    };
  }

  async handleKriptomanWebhook(rawBody: Buffer | string, signatureHeader: string): Promise<void> {
    const client = getKriptomanClient();
    if (!client.verifyWebhookSignature(rawBody, signatureHeader)) {
      throw new PaymentError('Invalid Kriptoman webhook signature');
    }

    const parsed =
      typeof rawBody === 'string' ? JSON.parse(rawBody || '{}') : JSON.parse(rawBody.toString('utf8') || '{}');
    const event = client.parseWebhookPayload(parsed);
    if (!client.isPaidStatus(event.status)) {
      logger.info('Kriptoman webhook ignored (non-paid status)', { status: event.status });
      return;
    }

    await this.completeKriptomanPayment(event.invoiceId, event.externalId);
  }

  async syncKriptomanPayment(paymentId: string, userId: string): Promise<{ status: string; activated: boolean }> {
    const { rows } = await this.db.getKriptomanPaymentForSync(paymentId, userId);
    if (!rows[0]) throw new NotFoundError('Payment');
    if (rows[0].status === 'completed') {
      return { status: 'completed', activated: true };
    }

    const invoiceId = rows[0].provider_payment_id;
    if (!invoiceId) throw new PaymentError('Kriptoman invoice id missing');

    const remoteStatus = await getKriptomanClient().getInvoiceStatus(invoiceId);
    if (!remoteStatus || !getKriptomanClient().isPaidStatus(remoteStatus)) {
      return { status: rows[0].status, activated: false };
    }

    await this.completeKriptomanPayment(invoiceId, paymentId);
    return { status: 'completed', activated: true };
  }

  private async completeKriptomanPayment(
    invoiceId: string | undefined,
    externalId: string | undefined
  ): Promise<void> {
    let paymentId = externalId;
    if (!paymentId && invoiceId) {
      const { rows } = await this.db.findKriptomanPaymentIdByInvoiceId(invoiceId);
      paymentId = rows[0]?.id;
    }

    if (!paymentId) {
      logger.warn('Kriptoman webhook: payment not found', { invoiceId, externalId });
      return;
    }

    const { rows: statusRows } = await this.db.getKriptomanPaymentStatus(paymentId);
    if (!statusRows[0]) return;
    if (statusRows[0].status === 'completed') return;

    await this.confirmPendingPayment(paymentId, 'kriptoman-webhook', 'kriptoman');
  }

  async getPaymentHistory(userId: string, page = 1, limit = 20) {
    const offset = (page - 1) * limit;
    const { rows: countRows } = await this.db.countPaymentsByUser(userId);
    const { rows } = await this.db.listPaymentsByUser(userId, limit, offset);
    return { payments: rows, total: parseInt(countRows[0].count, 10) };
  }
}
