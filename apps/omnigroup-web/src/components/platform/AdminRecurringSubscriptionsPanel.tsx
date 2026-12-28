'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { GlassCard } from '@/components/ui/GlassCard';
import { csrfFetch } from '@/lib/csrf-fetch';
import {
  RECURRING_STATE_LABEL,
  formatRecurringDate,
  formatRecurringMoney,
  type AdminRecurringSubscription,
} from '@/lib/recurring-billing';

const STATUS_FILTERS = ['', 'active', 'suspended', 'cancelled', 'expired', 'approval_pending'] as const;

type PlanSyncResult = { mode?: string; plans?: Array<{ planKey: string; variant: string; interval: string; currency: string; amount: number | null; paypalPlanId: string | null; error?: string }> };

/** PayPal subscriptions across all clients: state, paid-through, sync from PayPal, cancel, PayPal plan sync. */
export function AdminRecurringSubscriptionsPanel({ disabled }: { disabled?: boolean }) {
  const [rows, setRows] = useState<AdminRecurringSubscription[]>([]);
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (disabled) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: '50', ...(status ? { status } : {}) });
      const res = await csrfFetch(`/api/atina/admin/recurring-subscriptions?${qs.toString()}`);
      const body = (await res.json()) as { ok: boolean; data?: AdminRecurringSubscription[]; error?: string; detail?: string };
      if (!body.ok) throw new Error(body.detail ?? body.error ?? 'load_failed');
      setRows(body.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [disabled, status]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const act = async (id: string, action: 'sync' | 'cancel') => {
    setBusyId(id);
    setMessage(null);
    setError(null);
    try {
      const res = await csrfFetch(`/api/atina/admin/recurring-subscriptions/${encodeURIComponent(id)}/${action}`, { method: 'POST' });
      const body = (await res.json()) as { ok: boolean; error?: string; detail?: string; data?: { recordedPayments?: number } };
      if (!body.ok) throw new Error(body.detail ?? body.error ?? `${action}_failed`);
      setMessage(
        action === 'sync'
          ? `Synced from PayPal${body.data?.recordedPayments ? ` — ${body.data.recordedPayments} missed payment(s) recorded` : ''}.`
          : 'Cancelled at PayPal. The paid period stays active; the lapse hook runs after it ends.',
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const syncPlans = async () => {
    setBusyId('plans');
    setMessage(null);
    setError(null);
    try {
      const res = await csrfFetch('/api/atina/admin/paypal-plans', { method: 'POST' });
      const body = (await res.json()) as { ok: boolean; error?: string; detail?: string; data?: PlanSyncResult };
      if (!body.ok) throw new Error(body.detail ?? body.error ?? 'paypal_plans_sync_failed');
      const plans = body.data?.plans ?? [];
      const failed = plans.filter((p) => !p.paypalPlanId);
      setMessage(
        `PayPal ${body.data?.mode ?? ''} plans ready: ${plans.length - failed.length}/${plans.length}` +
          (failed.length ? ` — failed: ${failed.map((p) => `${p.planKey}/${p.variant}/${p.interval}/${p.currency}`).join(', ')}` : ''),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Plan sync failed');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <GlassCard delay={0.42}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">PayPal subscriptions</h2>
          <p className="mt-1 text-sm text-slate-400">
            Automatic renewals. Each paid period is confirmed like any payment (invoice + that period&apos;s delivery).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-xs text-white"
            value={status}
            onChange={(e) => setStatus(e.target.value as (typeof STATUS_FILTERS)[number])}
            disabled={disabled || loading}
            aria-label="Status filter"
          >
            {STATUS_FILTERS.map((s) => (
              <option key={s || 'all'} value={s}>
                {s || 'all'}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={disabled || busyId !== null}
            className="btn-ghost text-xs text-violet-300 disabled:opacity-50"
            onClick={() => void syncPlans()}
            title="Create the PayPal product and plan for every list price now (otherwise created on first checkout)"
          >
            {busyId === 'plans' ? 'Syncing plans…' : 'Sync PayPal plans'}
          </button>
          <button
            type="button"
            disabled={disabled || loading}
            className="btn-ghost flex items-center gap-1 text-violet-300 disabled:opacity-50"
            onClick={() => void refresh()}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Refresh
          </button>
        </div>
      </div>

      {disabled && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          Sign in with an admin account (not demo) to view subscriptions.
        </p>
      )}

      {!disabled && rows.length === 0 && !loading && <p className="text-sm text-slate-500">No PayPal subscriptions yet.</p>}

      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1 pr-3">Client</th>
                <th className="py-1 pr-3">Plan</th>
                <th className="py-1 pr-3">State</th>
                <th className="py-1 pr-3">Price</th>
                <th className="py-1 pr-3">Paid through</th>
                <th className="py-1 pr-3">Periods</th>
                <th className="py-1 pr-3">PayPal</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-white/5" data-testid="admin-recurring-row">
                  <td className="py-2 pr-3">{r.userEmail ?? r.userId}</td>
                  <td className="py-2 pr-3">{r.name}</td>
                  <td className="py-2 pr-3">
                    {RECURRING_STATE_LABEL[r.state]}
                    {r.failedPayments ? ` (${r.failedPayments} failed)` : ''}
                  </td>
                  <td className="py-2 pr-3">
                    {formatRecurringMoney(r.amount, r.currency)}/{r.interval === 'YEAR' ? 'yr' : 'mo'}
                  </td>
                  <td className="py-2 pr-3">{formatRecurringDate(r.paidThrough) ?? '—'}</td>
                  <td className="py-2 pr-3">{r.paidPeriods}</td>
                  <td className="py-2 pr-3 font-mono">{r.paypalSubscriptionId ?? '—'}</td>
                  <td className="py-2 whitespace-nowrap">
                    <button
                      type="button"
                      className="btn-ghost text-xs text-violet-300 disabled:opacity-50"
                      disabled={disabled || busyId !== null || !r.paypalSubscriptionId}
                      onClick={() => void act(r.id, 'sync')}
                    >
                      {busyId === r.id ? '…' : 'Sync'}
                    </button>
                    {r.canCancel && (
                      <button
                        type="button"
                        className="btn-ghost text-xs text-rose-300 disabled:opacity-50"
                        disabled={disabled || busyId !== null}
                        onClick={() => {
                          if (window.confirm(`Cancel automatic renewal for ${r.userEmail ?? r.userId}?`)) void act(r.id, 'cancel');
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {message && <p className="mt-3 text-sm text-emerald-300">{message}</p>}
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
    </GlassCard>
  );
}
