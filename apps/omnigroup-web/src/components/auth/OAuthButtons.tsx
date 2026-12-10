'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { tapScale } from '@/lib/animations';

type Provider = { id: 'google' | 'github'; label: string };

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path
        fill="#EA4335"
        d="M12 10.2v3.6h5.1c-.2 1.2-.9 2.3-1.9 3l3.1 2.4c1.8-1.7 2.9-4.1 2.9-7 0-.7-.1-1.3-.2-1.9H12z"
      />
      <path
        fill="#34A853"
        d="M6.6 14.3l-.9.7-2.5 1.9C5 19.4 8.2 21.2 12 21.2c2.7 0 5-.9 6.7-2.4l-3.1-2.4c-.9.6-2 1-3.6 1-2.8 0-5.1-1.9-6-4.4z"
      />
      <path
        fill="#4A90E2"
        d="M3.2 7.1C2.4 8.7 2 10.3 2 12s.4 3.3 1.2 4.9l3.4-2.6C6.2 13.4 6 12.7 6 12s.2-1.4.6-2.3L3.2 7.1z"
      />
      <path
        fill="#FBBC05"
        d="M12 5.8c1.5 0 2.8.5 3.8 1.5l2.8-2.8C16.9 2.8 14.7 2 12 2 8.2 2 5 3.8 3.2 7.1l3.4 2.6C7 7.7 9.2 5.8 12 5.8z"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden>
      <path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.48 0-.24-.01-.87-.01-1.7-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.55-1.14-4.55-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.31.1-2.73 0 0 .84-.27 2.75 1.05A9.3 9.3 0 0 1 12 6.8c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.42.2 2.47.1 2.73.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .26.18.58.69.48A10.33 10.33 0 0 0 22 12.26C22 6.58 17.52 2 12 2z" />
    </svg>
  );
}

export function OAuthButtons({
  nextPath,
  disabled,
}: {
  nextPath?: string | null;
  disabled?: boolean;
}) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/auth/oauth/providers', { cache: 'no-store' });
        const data = (await res.json()) as { ok?: boolean; providers?: Provider[] };
        if (!cancelled && res.ok && Array.isArray(data.providers)) {
          setProviders(data.providers);
        }
      } catch {
        /* keep empty — password auth still works */
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!loaded || providers.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="relative flex items-center gap-3 py-1">
        <div className="h-px flex-1 bg-white/10" />
        <span className="text-[11px] uppercase tracking-wider text-slate-500">or continue with</span>
        <div className="h-px flex-1 bg-white/10" />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {providers.map((p) => {
          const href = nextPath
            ? `/api/auth/oauth/${p.id}?next=${encodeURIComponent(nextPath)}`
            : `/api/auth/oauth/${p.id}`;
          return (
            <motion.a
              key={p.id}
              href={disabled ? undefined : href}
              aria-disabled={disabled || undefined}
              className={`btn-glass inline-flex w-full items-center justify-center gap-2 text-sm ${
                disabled ? 'pointer-events-none opacity-60' : ''
              }`}
              whileHover={disabled ? undefined : { scale: 1.02 }}
              whileTap={disabled ? undefined : tapScale}
            >
              {p.id === 'google' ? <GoogleIcon /> : <GitHubIcon />}
              {p.label}
            </motion.a>
          );
        })}
      </div>
    </div>
  );
}
