import logger from '../../../utils/logger';
import { CARE_PLAN_TIERS, STANDALONE_CARE_TIER_ID, type MaintenanceTierId } from './package-maintenance-tiers';

/** The Care tier a payment pays for: `maintenanceTierId` (PayPal Care subscription), else the standalone tier. */
export function careTierIdFromMetadata(metadata: unknown): MaintenanceTierId {
  const raw = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>).maintenanceTierId : null;
  return typeof raw === 'string' && Object.prototype.hasOwnProperty.call(CARE_PLAN_TIERS, raw)
    ? (raw as MaintenanceTierId)
    : STANDALONE_CARE_TIER_ID;
}

/**
 * Read from the payment rather than the fulfillment input, so retries and staff re-runs (which rebuild the input
 * from the job row) deliver the same tier.
 */
export async function loadPaidCareTierId(paymentId: string): Promise<MaintenanceTierId> {
  try {
    const { query } = await import('../../../database/connection');
    const { rows } = await query<{ metadata: unknown }>('SELECT metadata FROM payments WHERE id = $1', [paymentId]);
    const raw = rows[0]?.metadata;
    return careTierIdFromMetadata(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch (err) {
    logger.warn('Care tier lookup failed; delivering the standalone tier', {
      paymentId,
      error: err instanceof Error ? err.message : String(err),
    });
    return STANDALONE_CARE_TIER_ID;
  }
}
