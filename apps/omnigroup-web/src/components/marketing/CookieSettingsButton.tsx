'use client';

import { openCookieSettings } from '@/lib/cookie-consent';

type Props = {
  className?: string;
  children?: React.ReactNode;
};

/** Reopens the cookie banner so the visitor can change or withdraw consent. */
export function CookieSettingsButton({ className, children = 'Cookie settings' }: Props) {
  return (
    <button type="button" onClick={openCookieSettings} className={className} data-cookie-settings>
      {children}
    </button>
  );
}
