'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  COOKIE_BANNER_EVENT,
  COOKIE_SETTINGS_OPEN_EVENT,
  readCookieConsent,
  writeCookieConsent,
  type CookieConsentLevel,
} from '@/lib/cookie-consent';

export function CookieBanner() {
  const [visible, setVisible] = useState(false);
  const [current, setCurrent] = useState<CookieConsentLevel | null>(null);
  const [focusOnOpen, setFocusOnOpen] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);
  const firstButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const choice = readCookieConsent();
    setCurrent(choice);
    setVisible(choice === null);

    const reopen = () => {
      setCurrent(readCookieConsent());
      setVisible(true);
      setFocusOnOpen(true);
    };
    window.addEventListener(COOKIE_SETTINGS_OPEN_EVENT, reopen);
    return () => window.removeEventListener(COOKIE_SETTINGS_OPEN_EVENT, reopen);
  }, []);

  useEffect(() => {
    const banner = bannerRef.current;
    if (!visible || !banner) return;
    const root = document.documentElement;
    const syncHeight = () => root.style.setProperty('--cookie-banner-height', `${banner.offsetHeight}px`);
    syncHeight();
    root.dataset.cookieBanner = 'open';
    window.dispatchEvent(new Event(COOKIE_BANNER_EVENT));
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncHeight);
    observer?.observe(banner);
    return () => {
      observer?.disconnect();
      delete root.dataset.cookieBanner;
      root.style.removeProperty('--cookie-banner-height');
      window.dispatchEvent(new Event(COOKIE_BANNER_EVENT));
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || !focusOnOpen) return;
    firstButtonRef.current?.focus();
    setFocusOnOpen(false);
  }, [visible, focusOnOpen]);

  useEffect(() => {
    if (!visible || current === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVisible(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, current]);

  if (!visible) return null;

  const choose = (level: CookieConsentLevel) => {
    const withdrawn = writeCookieConsent(level);
    setCurrent(level);
    setVisible(false);
    // Already-loaded tracker scripts cannot be unloaded in place.
    if (withdrawn) window.location.reload();
  };

  return (
    <div
      ref={bannerRef}
      role="dialog"
      aria-label="Cookie notice"
      data-testid="cookie-banner"
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-white/10 bg-[#0a0a12]/95 p-4 backdrop-blur-md print:hidden"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-300">
          Essential cookies keep login and checkout working. Optional analytics or ads load only after you accept
          them and only if those IDs are configured. See our{' '}
          <Link href="/legal/cookies" className="text-violet-300 underline hover:text-white">
            Cookie Policy
          </Link>
          .
        </p>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            ref={firstButtonRef}
            type="button"
            className={`btn-glass text-sm ${current === 'essential' ? 'ring-1 ring-violet-400/60' : ''}`}
            aria-pressed={current === null ? undefined : current === 'essential'}
            onClick={() => choose('essential')}
          >
            Essential only
          </button>
          <button
            type="button"
            className={`btn-primary text-sm ${current === 'analytics' ? 'ring-1 ring-white/60' : ''}`}
            aria-pressed={current === null ? undefined : current === 'analytics'}
            onClick={() => choose('analytics')}
          >
            Accept analytics
          </button>
          {current !== null ? (
            <button
              type="button"
              className="btn-ghost text-sm text-slate-400"
              onClick={() => setVisible(false)}
            >
              Close
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
