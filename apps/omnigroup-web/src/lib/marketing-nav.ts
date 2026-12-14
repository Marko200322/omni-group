export type MarketingNavLink = { href: string; label: string };

/** Keep in step with isGermanMarketPath in de-market.ts. This file stays import-free so the node copy test can load it. */
function isGermanMarketPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === '/de' || pathname.startsWith('/de/');
}

export type MarketingNav = {
  links: MarketingNavLink[];
  portal: MarketingNavLink;
  register: MarketingNavLink;
  logoHref: string;
  menuLabel: string;
  /** English primary action. German chrome keeps register as the primary control. */
  getStarted?: MarketingNavLink;
};

const ENGLISH_NAV: MarketingNav = {
  links: [
    { href: '/products', label: 'Platform' },
    { href: '/services', label: 'Marketplace' },
    { href: '/solutions', label: 'Solutions' },
    { href: '/solutions', label: 'Industries' },
    { href: '/contact', label: 'Support' },
  ],
  portal: { href: '/login', label: 'Client portal' },
  register: { href: '/register', label: 'Create workspace' },
  getStarted: { href: '/contact', label: 'Get Started' },
  logoHref: '/',
  menuLabel: 'Menu',
};

/** German market chrome. Destinations stay on /de or on pages that exist in English (contact, login, register). */
const GERMAN_NAV: MarketingNav = {
  links: [
    { href: '/de', label: 'Start' },
    { href: '/contact', label: 'Kontakt' },
    { href: '/de/impressum', label: 'Impressum' },
    { href: '/de/datenschutz', label: 'Datenschutz' },
  ],
  portal: { href: '/login', label: 'Kundenportal' },
  register: { href: '/register', label: 'Konto anlegen' },
  logoHref: '/de',
  menuLabel: 'Menü',
};

export function marketingNavForPath(pathname: string | null | undefined): MarketingNav {
  return isGermanMarketPath(pathname) ? GERMAN_NAV : ENGLISH_NAV;
}

/** Visible label on the public assistant button. */
export function assistantAskLabel(pathname: string | null | undefined, assistantName: string): string {
  return isGermanMarketPath(pathname) ? `${assistantName} fragen` : `Ask ${assistantName}`;
}
