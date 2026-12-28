import type { BillingCurrency } from './saas-plans';
import { normalizeCountryCode, normalizeRegionCode, vatIdError } from './b2b-buyer';

export type PlanCheckoutInput = {
  planSlug: 'starter' | 'pro' | 'enterprise';
  billingCycle: 'monthly' | 'yearly';
  currency: BillingCurrency;
  industryCategory?: string;
  buyerCompany?: string;
  buyerVatId?: string;
  buyerBillingAddress?: string;
  buyerCountry?: string;
  buyerRegion?: string;
  acceptB2bTerms?: true;
};

type UnknownBody = Record<string, unknown>;

export type BuyerBillingInput = Pick<
  PlanCheckoutInput,
  'buyerCompany' | 'buyerVatId' | 'buyerBillingAddress' | 'buyerCountry' | 'buyerRegion' | 'acceptB2bTerms'
>;

function optionalText(value: unknown, max: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new Error('invalid_billing_details');
  const normalized = value.trim();
  if (!normalized || normalized.length > max) throw new Error('invalid_billing_details');
  return normalized;
}

/**
 * Buyer billing + B2B fields. Present fields must be valid; missing ones are allowed because Atina
 * falls back to the account's stored buyer profile and rejects the checkout if it stays incomplete.
 */
export function parseBuyerBillingInput(body: UnknownBody): BuyerBillingInput {
  const buyerCompany = optionalText(body.buyerCompany, 120);
  const buyerVatId = optionalText(body.buyerVatId, 64);
  const buyerBillingAddress = optionalText(body.buyerBillingAddress, 240);
  const countryRaw = optionalText(body.buyerCountry, 2);
  const buyerCountry = countryRaw ? normalizeCountryCode(countryRaw) : undefined;
  if (countryRaw && !buyerCountry) throw new Error('b2b_country_invalid');
  const regionRaw = optionalText(body.buyerRegion, 6)?.toUpperCase();
  const buyerRegion = regionRaw && buyerCountry ? normalizeRegionCode(buyerCountry, regionRaw) : regionRaw;
  if (regionRaw && !buyerRegion) throw new Error('b2b_region_invalid');
  if (buyerCountry && buyerVatId && vatIdError(buyerCountry, buyerVatId)) throw new Error('b2b_vat_id_invalid');
  if (body.acceptB2bTerms !== undefined && body.acceptB2bTerms !== true) throw new Error('b2b_terms_required');
  return {
    ...(buyerCompany ? { buyerCompany } : {}),
    ...(buyerVatId ? { buyerVatId } : {}),
    ...(buyerBillingAddress ? { buyerBillingAddress } : {}),
    ...(buyerCountry ? { buyerCountry } : {}),
    ...(buyerRegion ? { buyerRegion } : {}),
    ...(body.acceptB2bTerms === true ? { acceptB2bTerms: true as const } : {}),
  };
}

export function parsePlanCheckoutInput(body: UnknownBody): PlanCheckoutInput {
  const planSlug = String(body.planSlug ?? '');
  if (!['starter', 'pro', 'enterprise'].includes(planSlug)) {
    throw new Error('invalid_plan');
  }

  const industryCategory =
    typeof body.industryCategory === 'string' && /^[a-z0-9_-]{2,64}$/.test(body.industryCategory)
      ? body.industryCategory
      : undefined;
  if (body.industryCategory !== undefined && !industryCategory) {
    throw new Error('invalid_industry_category');
  }

  const currency = String(body.currency ?? 'EUR').toUpperCase();
  if (currency !== 'EUR' && currency !== 'USD') throw new Error('invalid_currency');

  return {
    planSlug: planSlug as PlanCheckoutInput['planSlug'],
    billingCycle: body.billingCycle === 'yearly' ? 'yearly' : 'monthly',
    currency,
    ...(industryCategory ? { industryCategory } : {}),
    ...parseBuyerBillingInput(body),
  };
}
