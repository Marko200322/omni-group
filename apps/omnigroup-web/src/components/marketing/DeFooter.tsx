import Link from 'next/link';
import { OmniGroupLogo } from '@/components/brand/OmniGroupLogo';
import { CookieSettingsButton } from '@/components/marketing/CookieSettingsButton';
import { DE_ROUTES } from '@/lib/de-market';

type Props = {
  legalName: string;
  address: string;
  supportEmail: string;
};

const PAGES = [
  { href: DE_ROUTES.landing, label: 'Pakete & Preise' },
  { href: '/contact', label: 'Kontakt' },
  { href: '/login', label: 'Kundenportal' },
];

const LEGAL = [
  { href: DE_ROUTES.impressum, label: 'Impressum' },
  { href: DE_ROUTES.datenschutz, label: 'Datenschutz' },
  { href: '/legal/terms', label: 'AGB (englisch)' },
  { href: '/legal/cookies', label: 'Cookies (englisch)' },
];

export function DeFooter({ legalName, address, supportEmail }: Props) {
  return (
    <footer className="relative border-t border-white/[0.06] bg-black/50 py-14">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-500/30 to-transparent" />
      <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 md:flex-row md:justify-between">
        <div>
          <OmniGroupLogo href={DE_ROUTES.landing} size="sm" />
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-400">
            Digitalpakete mit festem Lieferumfang und Listenpreisen in Euro. Anbieter ist ein Unternehmen mit Sitz in
            der Republik Serbien.
          </p>
          <p className="mt-3 text-sm">
            <a href={`mailto:${supportEmail}`} className="text-violet-300 hover:text-white">
              {supportEmail}
            </a>
          </p>
          {legalName || address ? (
            <p className="mt-2 text-xs text-slate-500">{[legalName, address].filter(Boolean).join(' · ')}</p>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-10 text-sm sm:grid-cols-3">
          <div className="flex flex-col gap-2">
            <span className="font-medium text-white">Angebot</span>
            {PAGES.map(({ href, label }) => (
              <Link key={href} href={href} className="text-slate-400 transition hover:text-white">
                {label}
              </Link>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <span className="font-medium text-white">Rechtliches</span>
            {LEGAL.map(({ href, label }) => (
              <Link key={href} href={href} className="text-slate-400 transition hover:text-white">
                {label}
              </Link>
            ))}
            <CookieSettingsButton className="text-left text-slate-400 transition hover:text-white">
              Cookie-Einstellungen
            </CookieSettingsButton>
          </div>
          <div className="flex flex-col gap-2">
            <span className="font-medium text-white">Sprache</span>
            <Link href={DE_ROUTES.landing} className="text-white">
              Deutsch
            </Link>
            <Link href="/" className="text-slate-400 transition hover:text-white" hrefLang="en">
              English
            </Link>
          </div>
        </div>
      </div>
      <p className="mt-10 text-center text-xs text-slate-600">
        © {new Date().getFullYear()} Omni Group Tech ·{' '}
        <Link href={DE_ROUTES.impressum} className="hover:text-slate-400">
          Impressum
        </Link>
        {' · '}
        <Link href={DE_ROUTES.datenschutz} className="hover:text-slate-400">
          Datenschutz
        </Link>
      </p>
    </footer>
  );
}
