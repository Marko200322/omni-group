import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CookieSettingsButton } from '@/components/marketing/CookieSettingsButton';
import { FadeIn } from '@/components/motion/FadeIn';
import { getSiteCompany } from '@/lib/site-company';
import { marketingOpenGraph, marketingTwitter } from '@/lib/site-metadata';

const LAST_UPDATED = 'December 2026';

export const metadata: Metadata = {
  title: 'Cookie Policy',
  description: 'Cookie Policy for Omni Group Tech — essential cookies, optional analytics only with consent.',
  openGraph: marketingOpenGraph('Cookie Policy', 'How Omni Group Tech uses cookies and similar technologies.'),
  twitter: marketingTwitter('Cookie Policy', 'How Omni Group Tech uses cookies and similar technologies.'),
};

const ESSENTIAL = [
  { name: 'og_session', kind: 'Cookie (HTTP-only)', purpose: 'Keeps you signed in to the client portal', lifetime: 'Until the session expires or you sign out' },
  { name: 'og_csrf', kind: 'Cookie', purpose: 'Protects forms and checkout against cross-site request forgery', lifetime: 'Until you close the browser' },
  { name: 'og_oauth_state, og_oauth_next, og_oauth_2fa', kind: 'Cookies (HTTP-only)', purpose: 'Secure sign-in with an external account provider', lifetime: 'A few minutes' },
  { name: 'ogt_cookie_consent', kind: 'Local storage', purpose: 'Remembers your cookie choice', lifetime: 'Until you clear site data' },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold text-white">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed">{children}</div>
    </section>
  );
}

export default function CookiesPage() {
  const company = getSiteCompany();

  return (
    <div className="px-4 py-16">
      <FadeIn className="mx-auto max-w-3xl">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-violet-300">Legal</p>
        <h1 className="mt-2 font-display text-4xl font-bold text-gradient">Cookie Policy</h1>
        <p className="mt-3 text-sm text-slate-500">
          This policy explains which cookies and similar technologies (local and session storage) {company.brand}{' '}
          uses and how you control them.
        </p>
        <p className="mt-1 text-xs text-slate-600">Last updated: {LAST_UPDATED}</p>

        <div className="prose prose-invert mt-10 max-w-none space-y-8 text-slate-300">
          <Section title="1. Essential cookies and storage">
            <p>
              These are strictly necessary for sign-in, security, and remembering your choice, so they do not need
              consent. Blocking them may prevent login and checkout from working.
            </p>
            <ul className="space-y-3">
              {ESSENTIAL.map((row) => (
                <li key={row.name} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <p className="font-mono text-sm text-white">{row.name}</p>
                  <p className="mt-1 text-sm">{row.purpose}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {row.kind} · {row.lifetime}
                  </p>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="2. Campaign values in session storage">
            <p>
              When you arrive through a link that carries campaign parameters (utm_source, utm_medium, utm_campaign,
              utm_content, utm_term, gclid, fbclid), we keep those values in session storage under{' '}
              <span className="font-mono">og_attribution</span> for the current tab only. If you then send the contact
              form, they are submitted with it so we know which campaign brought you. Nothing is stored when the link has
              no such parameters, and the values are deleted when you close the tab.
            </p>
          </Section>

          <Section title="3. Analytics and advertising (only with consent)">
            <p>
              If Plausible, Google Tag Manager, Google Ads, or Meta Pixel IDs are configured, those scripts measure
              visits and conversion events such as sign-up and checkout start. They load only after you choose
              Accept analytics in the cookie banner and only when those IDs are present. If you choose Essential only, none of
              them load. These providers may set their own cookies and may process data outside your country; see the
              transfer section of our{' '}
              <Link href="/legal/privacy" className="text-violet-300 hover:text-white">
                Privacy Policy
              </Link>
              .
            </p>
            <p>
              The legal basis is your consent (Art. 6(1)(a) GDPR / UK GDPR and the ePrivacy rules). For California
              residents, choosing Essential only is also how you opt out of “sharing” for cross-context behavioral
              advertising.
            </p>
          </Section>

          <Section title="4. Changing or withdrawing your choice">
            <p>
              You can change your choice or withdraw consent at any time with{' '}
              <CookieSettingsButton className="text-violet-300 underline hover:text-white" /> — the same link is in
              the site footer and the client portal menu. If you switch from Accept analytics to Essential only, we
              delete the optional tracking cookies (such as _ga, _gid, _gcl_*, _fbp, and _fbc) that this site can reach
              and reload the page so the tracking scripts stop. Withdrawal does not affect processing before it.
            </p>
            <p>You can also block or delete cookies for all sites in your browser settings.</p>
          </Section>

          <Section title="5. Contact">
            <p>
              Questions:{' '}
              <a href={`mailto:${company.supportEmail}`} className="text-violet-300 hover:text-white">
                {company.supportEmail}
              </a>
              . See also our{' '}
              <Link href="/legal/privacy" className="text-violet-300 hover:text-white">
                Privacy Policy
              </Link>
              .
            </p>
            {company.legalName ? <p className="text-sm text-slate-500">{company.impressumLine()}</p> : null}
          </Section>
        </div>
      </FadeIn>
    </div>
  );
}
