'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Globe, Loader2 } from 'lucide-react';
import { csrfFetch } from '@/lib/csrf-fetch';

type DomainStatus = {
  domain: string | null;
  verified: boolean;
  liveUrl: string | null;
  dnsTarget: { hostname: string; ipv4: string[] };
  instructions: string[];
  check?: { ok: boolean; reason: string | null; foundA: string[]; foundAAAA: string[]; foundCname: string[] };
};

const ERRORS: Record<string, string> = {
  domain_invalid: 'Check the domain, for example yourcompany.com (without https:// or a path).',
  domain_taken: 'This domain is already connected to another site.',
  site_not_found: 'Site not found.',
  unauthorized: 'Your session expired. Sign in again.',
};

const DNS_REASONS: Record<string, string> = {
  no_records: 'No DNS records found for this domain yet. Add the records below; changes can take a few hours.',
  points_elsewhere: 'The domain still points to another server. Update the A record to the address below.',
  extra_a_records: 'Some A records still point to your old host. Delete them and keep only ours.',
  stale_aaaa_records: 'An AAAA (IPv6) record still points to your old host. Delete it, then check again.',
  target_unknown: 'We could not read our server address right now. Try again in a few minutes.',
};

/** Connect + verify the client's own domain for a website-subscription site. */
export function CustomDomainForm({ slug, initialDomain }: { slug: string; initialDomain?: string | null }) {
  const base = `/api/atina/public-site/client-sites/${encodeURIComponent(slug)}/custom-domain`;
  const [status, setStatus] = useState<DomainStatus | null>(null);
  const [input, setInput] = useState(initialDomain ?? '');
  const [busy, setBusy] = useState<'save' | 'check' | 'remove' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const apply = useCallback(async (res: Response) => {
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; data?: DomainStatus; error?: string };
    if (!res.ok || !json.ok || !json.data) {
      setMessage(ERRORS[json.error ?? ''] ?? 'Something went wrong. Try again.');
      return null;
    }
    setStatus(json.data);
    if (json.data.domain) setInput(json.data.domain);
    return json.data;
  }, []);

  useEffect(() => {
    void fetch(base).then(apply);
  }, [base, apply]);

  const save = async () => {
    setBusy('save');
    setMessage(null);
    try {
      await apply(
        await csrfFetch(base, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain: input }),
        }),
      );
    } finally {
      setBusy(null);
    }
  };

  const check = async () => {
    setBusy('check');
    setMessage(null);
    try {
      const data = await apply(await csrfFetch(`${base}/verify`, { method: 'POST' }));
      if (data?.check && !data.check.ok) {
        setMessage(DNS_REASONS[data.check.reason ?? ''] ?? 'DNS records do not match yet.');
      }
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('remove');
    setMessage(null);
    try {
      const data = await apply(await csrfFetch(base, { method: 'DELETE' }));
      if (data) setInput('');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-2 w-full rounded-md border border-slate-700/60 bg-slate-900/40 p-3">
      <p className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
        <Globe className="h-3.5 w-3.5 text-cyan-300" /> Your domain
      </p>
      {status?.verified && status.liveUrl ? (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" /> Live on{' '}
          <a href={status.liveUrl} target="_blank" rel="noreferrer" className="underline hover:text-white">
            {status.domain} <ExternalLink className="inline h-3 w-3" />
          </a>
        </p>
      ) : null}
      <form
        className="mt-2 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="yourcompany.com"
          aria-label="Your domain"
          className="min-w-[12rem] flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white placeholder:text-slate-600"
        />
        <button
          type="submit"
          disabled={busy !== null || !input.trim()}
          className="rounded bg-cyan-500/20 px-2.5 py-1 text-xs text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-50"
        >
          {busy === 'save' ? <Loader2 className="inline h-3 w-3 animate-spin" /> : 'Save domain'}
        </button>
        {status?.domain ? (
          <>
            <button
              type="button"
              onClick={() => void check()}
              disabled={busy !== null}
              className="rounded bg-emerald-500/15 px-2.5 py-1 text-xs text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              {busy === 'check' ? <Loader2 className="inline h-3 w-3 animate-spin" /> : 'Check DNS'}
            </button>
            <button
              type="button"
              onClick={() => void remove()}
              disabled={busy !== null}
              className="rounded px-2 py-1 text-xs text-slate-400 hover:text-rose-300 disabled:opacity-50"
            >
              Remove
            </button>
          </>
        ) : null}
      </form>
      {message ? <p className="mt-2 text-xs text-amber-300">{message}</p> : null}
      {status?.domain && !status.verified && status.instructions.length > 0 ? (
        <div className="mt-2 text-xs text-slate-400">
          <p className="text-slate-300">Add these records at your domain registrar, then press Check DNS:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {status.instructions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {!status?.domain ? (
        <p className="mt-2 text-[11px] text-slate-500">
          No domain yet? Reply in your kickoff ticket with the name you want and we register it for you.
        </p>
      ) : null}
    </div>
  );
}
