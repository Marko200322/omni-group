export type ContactChannelResult = { ok: boolean; skipped?: boolean };

/** Unconfigured channels report `{ ok: true, skipped: true }`; only a real hand-off counts as delivered. */
export function contactDeliveredByAnyChannel(results: ContactChannelResult[]): boolean {
  return results.some((r) => r.ok && !r.skipped);
}
