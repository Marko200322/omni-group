import { query } from '../../../database/connection';
import { AppError } from '../../../utils/errors';
import logger from '../../../utils/logger';
import { buyerBlock, type BuyerBlock } from '../lib/buyer-sanctions';

export const BUYER_BLOCKED_MESSAGE =
  "We're sorry, but we can't accept registrations or orders from businesses based in this country or region " +
  'because of EU and UN sanctions. If you think this is a mistake, please contact us.';

/** 403 `BUYER_COUNTRY_BLOCKED`; the web shows its own copy of the polite message. */
export class BuyerBlockedError extends AppError {
  public readonly block: BuyerBlock;

  constructor(block: BuyerBlock) {
    super(BUYER_BLOCKED_MESSAGE, 403, 'BUYER_COUNTRY_BLOCKED', {
      scope: block.scope,
      country: block.country,
      ...(block.region ? { region: block.region } : {}),
    });
    this.block = block;
  }
}

export type BuyerSanctionsContext = {
  country: string | null | undefined;
  region?: string | null;
  source: 'registration' | 'checkout';
  /** Signed-in buyer (checkout); null for a registration attempt. */
  userId?: string | null;
  email?: string;
  /** Checkout kind, e.g. `stripe_plan`, `manual_deliverable`. */
  checkout?: string;
};

/**
 * Refuses sanctioned buyer countries/regions (`BLOCKED_BUYER_COUNTRIES`, `BLOCKED_BUYER_REGIONS`) and
 * writes a `buyer_country_blocked` audit event. The audit write never decides the outcome.
 */
export async function assertBuyerNotSanctioned(ctx: BuyerSanctionsContext): Promise<void> {
  const block = buyerBlock(ctx.country, ctx.region);
  if (!block) return;

  const entityType = ctx.userId ? 'user' : 'registration';
  const entityId = (ctx.userId ?? ctx.email ?? 'unknown').slice(0, 120);
  const payload = {
    source: ctx.source,
    scope: block.scope,
    country: block.country,
    region: block.region,
    ...(ctx.email ? { email: ctx.email } : {}),
    ...(ctx.checkout ? { checkout: ctx.checkout } : {}),
  };
  try {
    await query(
      `INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, severity, payload)
       VALUES ($1, 'buyer_country_blocked', $2, $3, 'warning', $4)`,
      [ctx.userId ?? null, entityType, entityId, JSON.stringify(payload)],
    );
  } catch (err) {
    logger.error('Failed to write buyer_country_blocked audit event', {
      error: err instanceof Error ? err.message : String(err),
      ...payload,
    });
  }
  logger.warn('Sanctioned buyer refused', { userId: ctx.userId ?? null, ...payload });
  throw new BuyerBlockedError(block);
}
