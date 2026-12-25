'use client';

import { useEffect, useState } from 'react';
import { COOKIE_CONSENT_EVENT, readCookieConsent } from '@/lib/cookie-consent';

/** True until the visitor chooses Essential only or Accept analytics. */
export function useCookieConsentPending(): boolean {
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const sync = () => setPending(readCookieConsent() === null);
    sync();
    window.addEventListener(COOKIE_CONSENT_EVENT, sync);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, sync);
  }, []);

  return pending;
}