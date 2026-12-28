import { z } from 'zod';
import { isIsoCountryCode } from '../lib/b2b-buyer';

/** GET `/history` — shared strict pagination (see `api/dto/pagination-query.dto`). */
export { StrictPaginationQueryDto as PaymentHistoryQueryDto } from '../../../api/dto/pagination-query.dto';

/**
 * B2B buyer fields on every checkout body. Optional here because the service falls back to the
 * account's stored profile; `PaymentsService` rejects the checkout when the merged result is not
 * a complete business buyer (company, country, VAT id where required, accepted B2B terms).
 */
export const buyerCheckoutShape = {
  buyerCompany: z.string().trim().min(1).max(120).optional(),
  buyerVatId: z.string().trim().min(1).max(64).optional(),
  buyerBillingAddress: z.string().trim().min(1).max(240).optional(),
  buyerCountry: z
    .string()
    .trim()
    .toUpperCase()
    .refine(isIsoCountryCode, 'Unknown ISO 3166-1 country code')
    .optional(),
  /** ISO 3166-2 (e.g. UA-46); validated against the country in `resolveB2bBuyer`. */
  buyerRegion: z.string().trim().toUpperCase().min(4).max(6).optional(),
  acceptB2bTerms: z.literal(true).optional(),
};

/**
 * SEO audit intake. Optional in the schema because only `seo-audit` (and combos containing it) need it;
 * `PaymentsService` requires and normalizes it for those packages (public http/https hosts only).
 */
export const seoAuditIntakeShape = {
  seoSiteUrl: z.string().trim().min(4).max(300).optional(),
  seoCompetitorUrls: z.array(z.string().trim().min(4).max(300)).max(3).optional(),
};

/** Accessibility audit intake; required and normalized by `PaymentsService` only for orders that include it. */
export const accessibilityIntakeShape = {
  accessibilitySiteUrl: z.string().trim().min(4).max(300).optional(),
};

/**
 * Local Growth intake (business as it appears on Google, city, optional site and phrases). Optional in
 * the schema; `PaymentsService` requires it for the Local Growth plans unless a renewal can reuse the last one.
 */
export const localGrowthIntakeShape = {
  localBusinessName: z.string().trim().min(2).max(120).optional(),
  localCity: z.string().trim().min(2).max(80).optional(),
  localSiteUrl: z.string().trim().min(4).max(300).optional(),
  localSearchPhrases: z.array(z.string().trim().min(2).max(80)).max(5).optional(),
};

const slugId = z.string().trim().min(2).max(80).regex(/^[a-z0-9_-]+$/);

/** Start an automatically renewed PayPal subscription: a registered plan key, or the package it renews. */
export const RecurringSubscriptionDto = z
  .object({
    planKey: slugId.optional(),
    variant: slugId.optional(),
    deliverableId: z.string().trim().min(2).max(64).regex(/^[a-z0-9_-]+$/).optional(),
    interval: z.enum(['MONTH', 'YEAR']).optional(),
    currency: z.enum(['EUR', 'USD']).optional(),
    industryCategory: z.string().trim().min(2).max(64).regex(/^[a-z0-9_-]+$/).optional(),
    sourcePaymentId: z.string().uuid().optional(),
    ...localGrowthIntakeShape,
    ...buyerCheckoutShape,
  })
  .strict()
  .refine((b) => Boolean(b.planKey || b.deliverableId), { message: 'planKey or deliverableId is required' });

/** PayPal subscription id from the return URL (`I-…`). */
export const PayPalSubscriptionIdParamsDto = z
  .object({ subscriptionId: z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9_-]+$/) })
  .strict();

export const RecurringSubscriptionIdParamsDto = z.object({ id: z.string().uuid() }).strict();

export const CancelRecurringSubscriptionDto = z
  .object({ reason: z.string().trim().min(3).max(300).optional() })
  .strict();

export const AdminRecurringSubscriptionsQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).catch(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['approval_pending', 'active', 'suspended', 'cancelled', 'expired', 'failed']).optional(),
    planKey: slugId.optional(),
  })
  .strict();
