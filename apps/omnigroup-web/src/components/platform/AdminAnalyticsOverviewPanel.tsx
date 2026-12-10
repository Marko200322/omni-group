'use client';

import { useCallback, useEffect, useState } from 'react';
import { LineChart, RefreshCw } from 'lucide-react';
import { GlassCard } from '@/components/ui/GlassCard';
import { formatEur } from '@/lib/category-pricing';

type AnalyticsOverview = {
  summary?: {
    totalUsers?: number;
    totalRevenue?: number;
    activeSubscriptions?: number;
  };
  userGrowth?: Array<{ date?: string; count?: number }>;
  revenue?: Array<{ date?: string; total?: number }>;
  planDistribution?: Array<{ plan?: string; count?: number }>;
};

type Props = { disabled?: boolean };

export function AdminAnalyticsOverviewPanel({ disabled }: Props) {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (disabled) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/atina/analytics/admin/overview', { cache: 'no-store' });
      const body = (await res.json()) as {
        ok?: boolean;
        data?: AnalyticsOverview;
        error?: string;
        detail?: string;
      };
      if (!res.ok || body.ok === false) {
        setData(null);
        setError(body.detail ?? body.error ?? `analytics_unavailable_${res.status}`);
        return;
      }
      setData(body.data ?? null);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'analytics_unavailable');
    } finally {
      setLoading(false);
    }
  }, [disabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const summary = data?.summary;
  const revenueTail = (data?.revenue ?? []).slice(-7);
  const growthTail = (data?.userGrowth ?? []).slice(-7);

  return (
    <GlassCard className="p-4" id="analytics-overview">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
            <LineChart className="h-4 w-4 text-violet-300" />
            Analytics overview (live API)
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Full completed payments total from Atina analytics — not the SaaS-only admin overview card.
          </p>
        </div>
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => void refresh()}
          className="btn-glass px-2 py-1 text-xs disabled:opacity-50"
        >
          <RefreshCw className={`inline h-3 w-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {disabled ? (
        <p className="text-xs text-slate-500">Sign in as admin to load analytics.</p>
      ) : null}
      {error ? <p className="mb-3 text-xs text-amber-400">{error}</p> : null}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
          <p className="text-xs text-slate-500">Users</p>
          <p className="mt-1 text-xl font-bold text-white">
            {summary?.totalUsers != null ? summary.totalUsers.toLocaleString('en-US') : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
          <p className="text-xs text-slate-500">Total revenue (completed)</p>
          <p className="mt-1 text-xl font-bold text-white">
            {summary?.totalRevenue != null ? formatEur(summary.totalRevenue) : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
          <p className="text-xs text-slate-500">Active subscriptions</p>
          <p className="mt-1 text-xl font-bold text-white">
            {summary?.activeSubscriptions != null
              ? summary.activeSubscriptions.toLocaleString('en-US')
              : '—'}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Revenue (last {revenueTail.length || 0} buckets)
          </p>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-slate-300">
            {revenueTail.length === 0 ? (
              <li className="text-slate-500">No series yet</li>
            ) : (
              revenueTail.map((r, i) => (
                <li key={`${r.date ?? i}`} className="flex justify-between gap-2">
                  <span className="text-slate-500">{r.date ?? '—'}</span>
                  <span>{formatEur(Number(r.total ?? 0))}</span>
                </li>
              ))
            )}
          </ul>
        </div>
        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            User growth (last {growthTail.length || 0})
          </p>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-slate-300">
            {growthTail.length === 0 ? (
              <li className="text-slate-500">No series yet</li>
            ) : (
              growthTail.map((r, i) => (
                <li key={`${r.date ?? i}`} className="flex justify-between gap-2">
                  <span className="text-slate-500">{r.date ?? '—'}</span>
                  <span>{Number(r.count ?? 0).toLocaleString('en-US')}</span>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>

      {(data?.planDistribution?.length ?? 0) > 0 ? (
        <div className="mt-4 rounded-xl border border-white/5 bg-white/[0.02] p-3">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Plan distribution</p>
          <ul className="mt-2 flex flex-wrap gap-2 text-xs text-slate-300">
            {data!.planDistribution!.map((p) => (
              <li
                key={p.plan ?? 'unknown'}
                className="rounded border border-white/10 px-2 py-1"
              >
                {p.plan ?? '—'} · {p.count ?? 0}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </GlassCard>
  );
}
