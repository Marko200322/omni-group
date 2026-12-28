import { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../../config';
import { rateLimitKey } from '../../utils/rate-limit-key';

const toInt = (value: unknown, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

const clientKey = (req: Request): string => {
  return req.ip || req.socket.remoteAddress || 'unknown';
};

const skipRateLimit = (): boolean => process.env.RATE_LIMIT_DISABLED === 'true';

const authIdentityKey = (req: Request): string => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'no-email';
  return `${clientKey(req)}:${email}`;
};

const rateLimitHandler = (req: Request, res: Response): void => {
  const retryAfterHeader = res.getHeader('Retry-After');
  const retryAfterSeconds = typeof retryAfterHeader === 'string'
    ? Number(retryAfterHeader)
    : undefined;

  res.status(429).json({
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests',
      details: {
        route: req.originalUrl || req.path,
        retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
      },
    },
  });
};

export const authLimiter = rateLimit({
  windowMs: toInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
  max: toInt(process.env.AUTH_RATE_LIMIT_MAX, 10),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: authIdentityKey,
  skip: skipRateLimit,
});

export const passwordResetLimiter = rateLimit({
  windowMs: toInt(process.env.PASSWORD_RESET_WINDOW_MS, 60 * 60 * 1000),
  max: toInt(process.env.PASSWORD_RESET_MAX, 5),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: authIdentityKey,
  skip: skipRateLimit,
});

/**
 * Runs before `authenticate`, and BFF traffic shares the web container IP — so key by the
 * verified bearer user, otherwise one client could exhaust checkout for everyone.
 */
export const paymentsLimiter = rateLimit({
  windowMs: toInt(process.env.PAYMENTS_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
  max: toInt(process.env.PAYMENTS_RATE_LIMIT_MAX, 30),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: (req) => rateLimitKey(req.get('authorization'), clientKey(req)),
  skip: skipRateLimit,
});

export const webhookLimiter = rateLimit({
  windowMs: toInt(process.env.WEBHOOK_RATE_LIMIT_WINDOW_MS, 60 * 1000),
  max: toInt(process.env.WEBHOOK_RATE_LIMIT_MAX, 120),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: clientKey,
  skip: skipRateLimit,
});

export const adminMutationLimiter = rateLimit({
  windowMs: toInt(process.env.ADMIN_MUTATION_RATE_LIMIT_WINDOW_MS, config.rateLimit.windowMs),
  max: toInt(process.env.ADMIN_MUTATION_RATE_LIMIT_MAX, 40),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: (req) => `${clientKey(req)}:${req.user?.userId || 'anonymous'}`,
  skip: skipRateLimit,
});

export const publicChatLimiter = rateLimit({
  windowMs: toInt(process.env.PUBLIC_CHAT_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
  max: toInt(process.env.PUBLIC_CHAT_RATE_LIMIT_MAX, 40),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: clientKey,
  skip: skipRateLimit,
});

/** OMI / avatar chat — IP per-minute (reuses express-rate-limit; conservative defaults). */
export const omiChatIpMinuteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: toInt(process.env.OMI_IP_PER_MINUTE, 6),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: clientKey,
  skip: skipRateLimit,
});

/** OMI / avatar chat — IP per-hour. */
export const omiChatIpHourLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: toInt(process.env.OMI_IP_PER_HOUR, 40),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: clientKey,
  skip: skipRateLimit,
});

/** Authenticated OMI chat — per user+IP per minute. */
export const omiAuthChatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: toInt(process.env.OMI_AUTH_IP_PER_MINUTE, toInt(process.env.OMI_IP_PER_MINUTE, 10)),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: (req) => `${clientKey(req)}:${req.user?.userId || 'anonymous'}`,
  skip: skipRateLimit,
});

export const authSessionLimiter = rateLimit({
  windowMs: toInt(process.env.AUTH_SESSION_RATE_LIMIT_WINDOW_MS, 60 * 1000),
  max: toInt(process.env.AUTH_SESSION_RATE_LIMIT_MAX, 60),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  keyGenerator: (req) => `${clientKey(req)}:${req.user?.userId || 'anonymous'}`,
  skip: skipRateLimit,
});

/** Public outreach unsubscribe (link + RFC 8058 one-click POST). */
export const outreachUnsubscribeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: toInt(process.env.OUTREACH_UNSUBSCRIBE_RATE_LIMIT_MAX, 30),
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipRateLimit,
  keyGenerator: clientKey,
  handler: rateLimitHandler,
});
