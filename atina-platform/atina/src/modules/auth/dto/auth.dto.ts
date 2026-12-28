import { z } from 'zod';
import { B2B_BUYER_ERROR_MESSAGES, isIsoCountryCode, regionError, vatIdError } from '../../payments/lib/b2b-buyer';

const bodyToObject = (v: unknown): unknown => (v === undefined || v === null ? {} : v);

/** Canonical form for lookups (matches DB / login). */
export const emailSchema = z.string().trim().toLowerCase().email();

/** Omni sells to businesses only: company, country, VAT id (where the country has one) and B2B terms. */
export const RegisterDto = z
  .object({
    name: z.string().min(2).max(100),
    email: emailSchema,
    password: z.string().min(8).max(100).regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
      'Password must contain uppercase, lowercase, and number'
    ),
    company: z.string().trim().min(2).max(120),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .refine(isIsoCountryCode, 'Unknown ISO 3166-1 country code'),
    /** ISO 3166-2 region, required for Ukraine (sanctions screening). */
    region: z.string().trim().toUpperCase().max(6).optional(),
    vatId: z.string().trim().max(64).optional(),
    acceptB2bTerms: z.literal(true, {
      errorMap: () => ({ message: 'B2B terms must be accepted' }),
    }),
    timezone: z.string().default('UTC'),
  })
  .strict()
  .superRefine((value, ctx) => {
    const region = regionError(value.country, value.region);
    if (region) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['region'], message: B2B_BUYER_ERROR_MESSAGES[region] });
    }
    const error = vatIdError(value.country, value.vatId);
    if (error) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['vatId'], message: B2B_BUYER_ERROR_MESSAGES[error] });
    }
  });

export const LoginDto = z
  .object({
    email: emailSchema,
    password: z.string().min(1),
    rememberMe: z.boolean().default(false),
  })
  .strict();

export const RefreshTokenDto = z
  .object({
    refreshToken: z.string().min(1),
  })
  .strict();

export const ForgotPasswordDto = z
  .object({
    email: emailSchema,
  })
  .strict();

export const ResetPasswordDto = z
  .object({
    token: z.string().min(1),
    password: z.string().min(8).regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, 'Password must contain uppercase, lowercase, and number'),
  })
  .strict();

export const ChangePasswordDto = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, 'Password must contain uppercase, lowercase, and number'),
  })
  .strict();

export const TwoFactorLoginDto = z
  .object({
    challengeToken: z.string().min(1).max(4096),
    code: z.string().min(6).max(32),
  })
  .strict();

export const TwoFactorConfirmDto = z
  .object({
    code: z.string().min(6).max(32),
  })
  .strict();

export const TwoFactorDisableDto = z
  .object({
    password: z.string().min(1),
    code: z.string().min(6).max(32),
  })
  .strict();

/** POST `/logout` — optional `refreshToken`; rejects unknown body keys. */
export const LogoutBodyDto = z.preprocess(
  bodyToObject,
  z
    .object({
      refreshToken: z.string().min(1).optional(),
    })
    .strict()
);

/** POST `/session-active` — check whether a refresh token is still valid after logout. */
export const SessionActiveBodyDto = z.preprocess(
  bodyToObject,
  z
    .object({
      refreshToken: z.string().min(1),
    })
    .strict()
);

/** POST `/oauth/login` — web BFF bridge after Google/GitHub verification. */
export const OAuthLoginBodyDto = z.preprocess(
  bodyToObject,
  z
    .object({
      provider: z.enum(['google', 'github']),
      providerUserId: z.string().min(1).max(256),
      email: z.string().email().max(320),
      name: z.string().min(1).max(120).optional(),
      emailVerified: z.boolean().optional(),
    })
    .strict(),
);

export type RegisterDtoType = z.infer<typeof RegisterDto>;
export type LoginDtoType = z.infer<typeof LoginDto>;
export type RefreshTokenDtoType = z.infer<typeof RefreshTokenDto>;
export type ForgotPasswordDtoType = z.infer<typeof ForgotPasswordDto>;
export type ResetPasswordDtoType = z.infer<typeof ResetPasswordDto>;
export type ChangePasswordDtoType = z.infer<typeof ChangePasswordDto>;
export type LogoutBodyDtoType = z.infer<typeof LogoutBodyDto>;
export type SessionActiveBodyDtoType = z.infer<typeof SessionActiveBodyDto>;
export type OAuthLoginBodyDtoType = z.infer<typeof OAuthLoginBodyDto>;
export type TwoFactorLoginDtoType = z.infer<typeof TwoFactorLoginDto>;
export type TwoFactorConfirmDtoType = z.infer<typeof TwoFactorConfirmDto>;
export type TwoFactorDisableDtoType = z.infer<typeof TwoFactorDisableDto>;
