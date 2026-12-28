'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileSignature, FileText } from 'lucide-react';
import { clientBillingDocumentsNote } from '@/lib/client-document-copy';

type DocRow = {
  id: string;
  kind: string;
  title: string;
  invoiceNumber?: string | null;
  amount?: number | null;
  currency?: string | null;
  status?: string | null;
  createdAt?: string | null;
  href?: string;
  vatNote?: string;
};

type DocsPayload = {
  documents?: DocRow[];
  sellerVatReady?: boolean;
  vatStatus?: string;
};

const DOCUMENT_KIND_LABELS: Record<string, string> = {
  tax_invoice: 'Tax invoice',
  payment_receipt: 'Payment receipt',
  invoice: 'Invoice',
};

type OrderDocRow = {
  id: string;
  kind: 'proforma' | 'order_form' | 'enterprise_agreement' | 'partner_agreement';
  title: string;
  status: string;
  createdAt: string;
  templateVersion?: string | null;
  prevailingLanguage?: 'sr' | 'en' | null;
  acceptedAt?: string | null;
  acceptanceMethod?: 'click' | 'esign' | null;
  canAccept: boolean;
  downloads: { issued: boolean; signed: boolean; audit: boolean };
};

const ORDER_DOC_STATUS: Record<string, string> = {
  issued: 'Awaiting your acceptance',
  sent_for_signature: 'E-signature request sent by email',
  accepted: 'Accepted',
  signed: 'Signed',
  declined: 'Declined',
  expired: 'Signature request expired',
};

function pdfHref(id: string, variant: 'issued' | 'signed' | 'audit') {
  return `/api/atina/order-documents/${id}/pdf?variant=${variant}`;
}

function OrderDocumentsSection() {
  const [rows, setRows] = useState<OrderDocRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/atina/order-documents', { cache: 'no-store' });
      const json = (await res.json()) as { ok?: boolean; data?: { documents?: OrderDocRow[] }; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error ?? 'order_documents_failed');
        return;
      }
      setRows(json.data?.documents ?? []);
    } catch {
      setError('network_error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function accept(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/atina/order-documents/${id}/accept`, { method: 'POST' });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) setError(json.error ?? 'accept_failed');
      setConfirming(null);
      await load();
    } catch {
      setError('network_error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-cyan-500/15 p-2 text-cyan-300">
          <FileSignature className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-white">Proforma &amp; contracts</h3>
          <p className="mt-1 text-xs text-slate-400">
            Every order comes with a proforma invoice and an order contract (with the data processing agreement as an annex).
            Accept the contract before paying; the accepted copy records the time, your IP address, browser and the document fingerprint.
          </p>
        </div>
      </div>
      {rows === null && !error ? <p className="mt-3 text-xs text-slate-500">Loading contracts…</p> : null}
      {error ? <p className="mt-3 text-xs text-rose-300">Could not complete the request ({error}).</p> : null}
      {rows && rows.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">No contracts yet. They are issued with your first order.</p>
      ) : null}
      <ul className="mt-3 space-y-2">
        {(rows ?? []).map((d) => (
          <li key={d.id} className="rounded-lg border border-white/10 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium text-white">{d.title}</p>
                <p className="text-xs text-slate-500">
                  {d.createdAt.slice(0, 10)}
                  {d.kind !== 'proforma' ? ` · ${ORDER_DOC_STATUS[d.status] ?? d.status}` : ''}
                  {d.acceptedAt ? ` · ${d.acceptedAt.slice(0, 10)}` : ''}
                  {d.prevailingLanguage ? ` · prevailing language: ${d.prevailingLanguage === 'sr' ? 'Serbian' : 'English'}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <a href={pdfHref(d.id, 'issued')} className="text-violet-300 underline-offset-2 hover:underline">
                  Download
                </a>
                {d.downloads.signed ? (
                  <a href={pdfHref(d.id, 'signed')} className="text-violet-300 underline-offset-2 hover:underline">
                    {d.status === 'signed' ? 'Signed copy' : 'Accepted copy'}
                  </a>
                ) : null}
                {d.downloads.audit ? (
                  <a href={pdfHref(d.id, 'audit')} className="text-violet-300 underline-offset-2 hover:underline">
                    Audit trail
                  </a>
                ) : null}
                {d.canAccept && confirming !== d.id ? (
                  <button
                    type="button"
                    onClick={() => setConfirming(d.id)}
                    className="rounded-md bg-violet-600 px-2.5 py-1 font-medium text-white hover:bg-violet-500"
                  >
                    Accept
                  </button>
                ) : null}
              </div>
            </div>
            {confirming === d.id ? (
              <div className="mt-2 rounded-md border border-violet-400/30 bg-violet-500/10 p-2 text-xs text-slate-200">
                <p>
                  I have read the downloaded contract and its annexes and accept them on behalf of the company named in it.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void accept(d.id)}
                    className="rounded-md bg-violet-600 px-2.5 py-1 font-medium text-white hover:bg-violet-500 disabled:opacity-50"
                  >
                    {busy ? 'Accepting…' : 'I accept'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirming(null)}
                    className="rounded-md border border-white/15 px-2.5 py-1 text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ClientDocumentsPanel() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DocsPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/atina/documents?limit=20&page=1', { cache: 'no-store' });
        const json = (await res.json()) as { ok?: boolean; data?: DocsPayload; error?: string };
        if (!res.ok || !json.ok) {
          if (!cancelled) setError(json.error ?? 'documents_failed');
          return;
        }
        if (!cancelled) setData(json.data ?? null);
      } catch {
        if (!cancelled) setError('network_error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const docs = data?.documents ?? [];

  return (
    <div className="mt-6 space-y-4">
      <OrderDocumentsSection />
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-violet-500/15 p-2 text-violet-300">
            <FileText className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-white">Billing documents</h3>
            <p className="mt-1 text-xs text-slate-400">
              {clientBillingDocumentsNote(Boolean(data?.sellerVatReady))}
            </p>
          </div>
        </div>
        {loading ? <p className="mt-3 text-xs text-slate-500">Loading documents…</p> : null}
        {error ? <p className="mt-3 text-xs text-rose-300">Could not load documents ({error}).</p> : null}
        {!loading && !error && docs.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No documents yet. Receipts appear after a confirmed plan or package payment.
          </p>
        ) : null}
        <ul className="mt-3 space-y-2">
          {docs.map((d) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm"
            >
              <div>
                <p className="font-medium text-white">{d.title}</p>
                <p className="text-xs text-slate-500">
                  {DOCUMENT_KIND_LABELS[d.kind] ?? d.kind.replace(/_/g, ' ')}
                  {d.amount != null ? ` · ${d.currency ?? 'EUR'} ${d.amount}` : ''}
                  {d.status ? ` · ${d.status}` : ''}
                </p>
              </div>
              {d.href ? (
                <a
                  href={d.href}
                  {...(d.href.startsWith('/api/') ? { target: '_blank', rel: 'noreferrer' } : {})}
                  className="text-xs text-violet-300 underline-offset-2 hover:underline"
                >
                  Open
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
