import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DATA_PROCESSORS } from '@/lib/data-processors';
import { DATA_CATEGORIES_DE, DATA_PROCESSORS_DE } from '@/lib/data-processors-de';
import { DE_ROUTES, isDeMarketEnabled } from '@/lib/de-market';
import { getSiteCompany } from '@/lib/site-company';
import { marketingCanonical } from '@/lib/site-metadata';

const LAST_UPDATED = 'Dezember 2026';

export const metadata: Metadata = {
  title: 'Datenschutzerklärung',
  description: 'Informationen zur Verarbeitung personenbezogener Daten nach Art. 13 DSGVO.',
  alternates: { canonical: marketingCanonical(DE_ROUTES.datenschutz) },
};

const LEGAL_BASES = [
  {
    purpose: 'Bearbeitung von Anfragen, Vertragsanbahnung und -erfüllung (Konto, Bestellung, Lieferung, Support)',
    basis: 'Art. 6 Abs. 1 lit. b DSGVO',
  },
  {
    purpose: 'Rechnungsstellung und Aufbewahrung nach steuer- und handelsrechtlichen Vorschriften',
    basis: 'Art. 6 Abs. 1 lit. c DSGVO',
  },
  {
    purpose: 'Sicherheit und Stabilität der Plattform (Protokolle, Begrenzung von Anfragen je IP-Adresse)',
    basis: 'Art. 6 Abs. 1 lit. f DSGVO – berechtigtes Interesse am sicheren Betrieb',
  },
  {
    purpose: 'Technisch notwendige Cookies (Sitzung, CSRF-Schutz, Cookie-Einstellung)',
    basis: '§ 25 Abs. 2 Nr. 2 TDDDG; Art. 6 Abs. 1 lit. b bzw. f DSGVO',
  },
  {
    purpose: 'Analyse- und Werbe-Pixel (nur wenn konfiguriert)',
    basis: 'Einwilligung – § 25 Abs. 1 TDDDG, Art. 6 Abs. 1 lit. a DSGVO; jederzeit widerruflich',
  },
];

export default function GermanPrivacyPage() {
  if (!isDeMarketEnabled()) notFound();
  const company = getSiteCompany();
  const mail = (
    <a href={`mailto:${company.supportEmail}`} className="text-violet-300 hover:text-white">
      {company.supportEmail}
    </a>
  );

  return (
    <div className="px-4 py-16">
      <div className="mx-auto max-w-3xl">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-violet-300">Rechtliches</p>
        <h1 className="mt-2 font-display text-4xl font-bold text-gradient">Datenschutzerklärung</h1>
        <p className="mt-3 text-sm text-slate-500">
          Diese Erklärung informiert Sie nach Art. 13 DSGVO darüber, welche Daten wir verarbeiten, wofür und auf
          welcher Rechtsgrundlage.
        </p>
        <p className="mt-1 text-xs text-slate-600">Stand: {LAST_UPDATED}</p>

        <div className="mt-10 space-y-8 text-slate-300">
          <section>
            <h2 className="text-xl font-semibold text-white">Verantwortlicher</h2>
            <p className="mt-3 leading-relaxed">
              {company.legalName ? <strong>{company.legalName}</strong> : <span>{company.brand}</span>}
              {company.address ? (
                <>
                  <br />
                  {company.address}
                </>
              ) : null}
              {company.representative ? (
                <>
                  <br />
                  Vertreten durch: {company.representative}
                </>
              ) : null}
              <br />
              E-Mail: {mail}
            </p>
            <p className="mt-2 text-sm text-slate-400">
              Vollständige Anbieterangaben finden Sie im{' '}
              <Link href={DE_ROUTES.impressum} className="text-violet-300 hover:text-white">
                Impressum
              </Link>
              .
            </p>
          </section>

          {company.euRepresentative ? (
            <section>
              <h2 className="text-xl font-semibold text-white">Vertreter in der EU (Art. 27 DSGVO)</h2>
              <p className="mt-3">{company.euRepresentative}</p>
            </section>
          ) : null}

          <section>
            <h2 className="text-xl font-semibold text-white">Sitz außerhalb der EU</h2>
            <p className="mt-3 leading-relaxed">
              Wir haben unseren Sitz in der Republik Serbien. Für Serbien besteht kein Angemessenheitsbeschluss der
              EU-Kommission. Da wir Dienstleistungen an Personen in der EU anbieten, gilt für unsere
              Verarbeitung die DSGVO (Art. 3 Abs. 2 DSGVO); daneben gilt das serbische Datenschutzgesetz (Zakon o
              zaštiti podataka o ličnosti). Die Daten, die Sie uns über diese Website übermitteln, werden unmittelbar
              von uns erhoben.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Welche Daten wir verarbeiten</h2>
            <ul className="mt-3 list-disc space-y-1 pl-5">
              {DATA_CATEGORIES_DE.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Zwecke und Rechtsgrundlagen</h2>
            <ul className="mt-3 space-y-3">
              {LEGAL_BASES.map((row) => (
                <li key={row.purpose} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <p className="text-sm">{row.purpose}</p>
                  <p className="mt-1 text-xs text-slate-500">{row.basis}</p>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Hosting</h2>
            <p className="mt-3 leading-relaxed">
              {company.hostingProvider
                ? `Website, Kundenportal und Datenbank werden bei folgendem Anbieter betrieben: ${company.hostingProvider}. Mit dem Anbieter besteht ein Vertrag zur Auftragsverarbeitung (Art. 28 DSGVO).`
                : 'Website, Kundenportal und Datenbank werden auf einem eigenen Server bei einem Hosting-Anbieter betrieben. Den Anbieter nennen wir hier vor dem Marktstart.'}
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Empfänger und Auftragsverarbeiter</h2>
            <p className="mt-3 leading-relaxed">
              Die folgende Liste enthält alle Dienste, an die unsere Plattform Daten übermitteln kann. Ein Eintrag
              bedeutet nicht, dass der Dienst immer aktiv ist – maßgeblich ist die Spalte „Wann“.
            </p>
            <ul className="mt-3 space-y-3">
              {DATA_PROCESSORS.map((row) => {
                const de = DATA_PROCESSORS_DE[row.id];
                return (
                  <li key={row.id} className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <p className="font-medium text-white">{de?.name ?? row.name}</p>
                    <p className="mt-1 text-sm">{de?.purpose ?? row.purpose}</p>
                    <p className="mt-1 text-xs text-slate-500">Daten: {de?.data ?? row.data}</p>
                    <p className="mt-1 text-xs text-slate-500">Wann: {de?.when ?? row.when}</p>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Sitzt ein Dienstleister außerhalb der EU bzw. des EWR (z. B. in den USA), erfolgt die Übermittlung auf
              Grundlage eines Angemessenheitsbeschlusses (etwa EU-U.S. Data Privacy Framework, soweit der Anbieter
              zertifiziert ist) oder von Standardvertragsklauseln (Art. 46 Abs. 2 lit. c DSGVO).
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Speicherdauer</h2>
            <p className="mt-3 leading-relaxed">
              Konto- und Rechnungsdaten speichern wir, solange sie für die Vertragsbeziehung erforderlich sind, und
              darüber hinaus für die Dauer gesetzlicher Aufbewahrungspflichten. Übrige Daten löschen oder
              anonymisieren wir, sobald sie nicht mehr benötigt werden.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Cookies</h2>
            <p className="mt-3 leading-relaxed">
              Wir verwenden technisch notwendige Cookies für Sitzung (og_session), CSRF-Schutz (og_csrf) und Ihre
              Cookie-Einstellung. Analyse- und Werbe-Pixel werden nur geladen, wenn sie konfiguriert sind und Sie im
              Cookie-Banner zugestimmt haben. Details:{' '}
              <Link href="/legal/cookies" className="text-violet-300 hover:text-white">
                Cookie Policy (englisch)
              </Link>
              .
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Ihre Rechte</h2>
            <p className="mt-3 leading-relaxed">
              Sie haben das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der
              Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) und Widerspruch gegen Verarbeitungen auf Grundlage
              berechtigter Interessen (Art. 21 DSGVO). Eine erteilte Einwilligung können Sie jederzeit mit Wirkung für
              die Zukunft widerrufen (Art. 7 Abs. 3 DSGVO). Wenden Sie sich dazu an {mail} oder nutzen Sie das{' '}
              <Link href="/contact" className="text-violet-300 hover:text-white">
                Kontaktformular
              </Link>
              .
            </p>
            <p className="mt-3 leading-relaxed">
              Sie können sich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO), insbesondere
              in dem Mitgliedstaat Ihres Aufenthaltsorts oder Arbeitsplatzes.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Automatisierte Entscheidungen</h2>
            <p className="mt-3 leading-relaxed">
              Eine automatisierte Entscheidungsfindung einschließlich Profiling im Sinne von Art. 22 DSGVO findet nicht
              statt. Der KI-Assistent im Kundenportal erstellt lediglich Entwürfe für angemeldete Nutzer.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white">Weitere Informationen</h2>
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
              <Link href={DE_ROUTES.impressum} className="text-violet-300 hover:text-white">
                Impressum
              </Link>
              <Link href="/legal/privacy" className="text-violet-300 hover:text-white" hrefLang="en">
                Privacy Policy (English)
              </Link>
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
