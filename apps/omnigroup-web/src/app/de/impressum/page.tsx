import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DE_ROUTES, deImpressumMissing, isDeMarketEnabled } from '@/lib/de-market';
import { getSiteCompany } from '@/lib/site-company';
import { marketingCanonical } from '@/lib/site-metadata';

const LAST_UPDATED = 'Dezember 2026';
const DEFAULT_REGISTER = 'Agentur für Wirtschaftsregister der Republik Serbien (Agencija za privredne registre, APR)';

export const metadata: Metadata = {
  title: 'Impressum',
  description: 'Anbieterkennzeichnung gemäß § 5 DDG für Omni Group Tech.',
  alternates: { canonical: marketingCanonical(DE_ROUTES.impressum) },
};

export default function GermanImpressumPage() {
  if (!isDeMarketEnabled()) notFound();
  const company = getSiteCompany();
  const missing = deImpressumMissing(company);
  const register = company.register || DEFAULT_REGISTER;

  return (
    <div className="px-4 py-16">
      <div className="mx-auto max-w-3xl">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-violet-300">Rechtliches</p>
        <h1 className="mt-2 font-display text-4xl font-bold text-gradient">Impressum</h1>
        <p className="mt-1 text-xs text-slate-600">Stand: {LAST_UPDATED}</p>

        {missing.length > 0 ? (
          <p className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
            Die Anbieterangaben sind noch unvollständig und werden vor dem Marktstart ergänzt.
          </p>
        ) : null}

        <div className="mt-10 space-y-8 text-slate-300">
          <section>
            <h2 className="text-xl font-semibold text-white">Angaben gemäß § 5 DDG</h2>
            <p className="mt-3 leading-relaxed">
              {company.legalName ? <strong>{company.legalName}</strong> : <span>{company.brand}</span>}
              {company.address ? (
                <>
                  <br />
                  {company.address}
                </>
              ) : null}
            </p>
            <p className="mt-3 text-sm text-slate-400">
              Anbieter dieser Website ist ein Unternehmen mit Sitz in der Republik Serbien (kein Mitgliedstaat der
              Europäischen Union).
            </p>
          </section>

          {company.representative ? (
            <section>
              <h2 className="text-xl font-semibold text-white">Vertretungsberechtigt</h2>
              <p className="mt-3">{company.representative}</p>
            </section>
          ) : null}

          <section>
            <h2 className="text-xl font-semibold text-white">Kontakt</h2>
            <p className="mt-3 leading-relaxed">
              E-Mail:{' '}
              <a href={`mailto:${company.supportEmail}`} className="text-violet-300 hover:text-white">
                {company.supportEmail}
              </a>
              {company.phone ? (
                <>
                  <br />
                  Telefon: {company.phone}
                </>
              ) : null}
              <br />
              Kontaktformular:{' '}
              <Link href="/contact" className="text-violet-300 hover:text-white">
                {company.siteUrl.replace(/^https?:\/\//, '')}/contact
              </Link>
            </p>
          </section>

          {company.registrationNumber ? (
            <section>
              <h2 className="text-xl font-semibold text-white">Registereintrag</h2>
              <p className="mt-3 leading-relaxed">
                Register: {register}
                <br />
                Registernummer (Matični broj): {company.registrationNumber}
              </p>
            </section>
          ) : null}

          {company.taxId ? (
            <section>
              <h2 className="text-xl font-semibold text-white">Steuerliche Angaben</h2>
              <p className="mt-3 leading-relaxed">
                Steueridentifikationsnummer (PIB, Republik Serbien): {company.taxId}
              </p>
              <p className="mt-2 text-sm text-slate-400">
                Eine deutsche Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG besteht nicht.
              </p>
            </section>
          ) : null}

          {company.representative ? (
            <section>
              <h2 className="text-xl font-semibold text-white">Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
              <p className="mt-3 leading-relaxed">
                {company.representative}
                {company.address ? (
                  <>
                    <br />
                    {company.address}
                  </>
                ) : null}
              </p>
            </section>
          ) : null}

          <section>
            <h2 className="text-xl font-semibold text-white">Verbraucherstreitbeilegung</h2>
            <p className="mt-3 leading-relaxed">
              Unser Angebot richtet sich an Unternehmen. Wir sind nicht bereit und nicht verpflichtet, an
              Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Weitere Informationen</h2>
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
              <Link href={DE_ROUTES.datenschutz} className="text-violet-300 hover:text-white">
                Datenschutzerklärung
              </Link>
              <Link href="/legal/terms" className="text-violet-300 hover:text-white">
                AGB (englisch)
              </Link>
              <Link href="/legal/impressum" className="text-violet-300 hover:text-white" hrefLang="en">
                Company details (English)
              </Link>
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
