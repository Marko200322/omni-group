'use client';

import { useEffect, useState } from 'react';
import {
  COOKIE_BANNER_EVENT,
  COOKIE_CONSENT_EVENT,
  isCookieBannerOpen,
  readCookieConsent,
} from '@/lib/cookie-consent';

/** True while the cookie banner is on screen: no choice yet, or reopened from "Cookie settings". */
export function useCookieBannerVisible(): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const sync = () => setVisible(readCookieConsent() === null || isCookieBannerOpen());
    sync();
    window.addEventListener(COOKIE_CONSENT_EVENT, sync);
    window.addEventListener(COOKIE_BANNER_EVENT, sync);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, sync);
      window.removeEventListener(COOKIE_BANNER_EVENT, sync);
    };
  }, []);

  return visible;
}
