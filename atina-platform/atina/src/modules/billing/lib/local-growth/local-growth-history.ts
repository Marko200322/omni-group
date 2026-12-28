import type { LocalGrowthSnapshot } from './local-growth-measurement';

export type LocalGrowthHistory = {
  /** 1-based paid month of this buyer's Local Growth plan. */
  monthNumber: number;
  previous: LocalGrowthSnapshot | null;
};

function readSnapshot(result: unknown): LocalGrowthSnapshot | null {
  const parsed = typeof result === 'string' ? (JSON.parse(result) as unknown) : result;
  const meta = (parsed as { metadata?: Record<string, unknown> } | null)?.metadata;
  const snap = meta?.localGrowthSnapshot as LocalGrowthSnapshot | undefined;
  return snap && typeof snap === 'object' && typeof snap.period === 'string' ? snap : null;
}

/**
 * Earlier fulfilled Local Growth months of the same buyer, counted by payment date so QA retries
 * and late completions keep the same month number. Either plan counts (upgrades keep history).
 */
export async function loadLocalGrowthHistory(userId: string, paymentId: string): Promise<LocalGrowthHistory> {
  const { query } = await import('../../../../database/connection');
  const { rows } = await query<{ result: unknown }>(
    `SELECT j.result
       FROM deliverable_fulfillment_jobs j
       JOIN payments p ON p.id = j.payment_id
      WHERE j.user_id = $1
        AND j.payment_id <> $2
        AND j.status = 'completed'
        AND starts_with(j.deliverable_id, 'local-growth')
        AND p.created_at < (SELECT created_at FROM payments WHERE id = $2)
      ORDER BY p.created_at DESC`,
    [userId, paymentId],
  );
  let previous: LocalGrowthSnapshot | null = null;
  for (const row of rows) {
    previous = readSnapshot(row.result);
    if (previous) break;
  }
  return { monthNumber: rows.length + 1, previous };
}
