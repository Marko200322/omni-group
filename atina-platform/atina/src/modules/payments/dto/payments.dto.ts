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
