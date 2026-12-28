import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BASE_DELIVERABLE_CATALOG } from '@/lib/deliverable-catalog';
import { getClientOffer, getPublicListPriceEur } from '@/lib/client-offers';
import {
  DE_CATEGORY_LABELS,
  DE_CATEGORY_ORDER,
  DE_PACKAGE_COPY,
  DE_ROUTES,
  deBillingLabel,
  deSaleStatusLabel,
  formatEurDe,
  isDeMarketEnabled,
  type DeCategory,
} from '@/lib/de-market';
import { marketingCanonical } from '@/lib/site-metadata';
import { BusinessOnlyNotice } from '@/components/marketing/BusinessOnlyNotice';

const TITLE = 'Digitalpakete für Unternehmen – feste Preise in Euro';
const DESCRIPTION =
  'Omni Group Tech: 23 Pakete für Einrichtung, Beratung, Website, Marketing und Support – mit festem Lieferumfang und Listenpreisen in Euro.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: marketingCanonical(DE_ROUTES.landing) },
  openGraph: { title: TITLE, description: DESCRIPTION, url: marketingCanonical(DE_ROUTES.landing), locale: 'de_DE' },
};

type DeOffer = {
  id: string;
  title: string;
  name: string;
  description: string;
  category: DeCategory;
  priceEur: number;
  billing: string;
  saleStatus: string;
  detailsHref: string;
  contactHref: string;
};

function buildOffers(): DeOffer[] {
  return BASE_DELIVERABLE_CATALOG.map((d) => {
    const offer = getClientOffer(d.id);
    const copy = DE_PACKAGE_COPY[d.id];
    return {
      id: d.id,
      title: copy?.title ?? d.name,
      name: d.name,
      description: copy?.description ?? d.description,
      category: d.category as DeCategory,
      priceEur: getPublicListPriceEur(d.id),
      billing: d.billing,
      saleStatus: offer?.saleStatus ?? 'REQUEST_QUOTE',
      detailsHref: offer?.detailsHref ?? '/pricing',
      contactHref: offer?.contactHref ?? '/contact',
    };
  });
}

const STEPS = [
  {
    title: 'Paket auswählen',
    text: 'Wählen Sie ein Paket und legen Sie ein Kundenkonto an – oder senden Sie uns eine Anfrage, wenn Sie den Umfang vorab klären möchten.',
  },
  {
    title: 'Proforma-Rechnung und Zahlung',
    text: 'Sie erhalten eine Proforma-Rechnung mit Bankverbindung (IBAN/SWIFT). Geben Sie Ihre USt-IdNr. an, damit die Rechnung den Hinweis zur Steuerschuldnerschaft enthält.',
  },
  {
    title: 'Lieferung im Kundenportal',
    text: 'Nach Zahlungseingang starten wir die Lieferung. Unterlagen, Aufgaben und Rechnungen finden Sie in Ihrem Kundenportal.',
  },
];

export default function GermanLandingPage() {
  if (!isDeMarketEnabled()) notFound();
  const offers = buildOffers();
  const minPrice = Math.min(...offers.map((o) => o.priceEur).filter((p) => p > 0));
  const readyCount = offers.filter((o) => o.saleStatus === 'READY_TO_BUY').length;

  return (
    <div className="px-4 py-16">
      <section className="mx-auto max-w-5xl text-center">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-violet-300">Für Unternehmen in Deutschland</p>
        <h1 className="mt-3 font-display text-4xl font-bold text-gradient md:text-5xl">
          Klar definierte Digitalpakete zu festen Preisen
        </h1>
        <p className="mx-auto mt-5 max-w-3xl text-base leading-relaxed text-slate-300">
          Omni Group Tech bietet {offers.length} Pakete – von Einrichtung und Beratung über Website und Marketing bis
          zu monatlichem Support. Für jedes Paket sind Lieferumfang und Listenpreis in Euro festgelegt; ebenso ist
          beschrieben, was nicht enthalten ist.
        </p>
        <BusinessOnlyNotice locale="de" className="mx-auto mt-6 max-w-3xl text-left" />
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a href="#pakete" className="btn-primary text-sm">
            Pakete ansehen
          </a>
          <Link href="/contact" className="btn-glass text-sm">
            Anfrage senden
          </Link>
        </div>
        <dl className="mx-auto mt-10 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="glass px-4 py-4">
            <dt className="text-xs text-slate-500">Pakete</dt>
            <dd className="mt-1 text-2xl font-bold text-white">{offers.length}</dd>
          </div>
          <div className="glass px-4 py-4">
            <dt className="text-xs text-slate-500">Preise ab</dt>
            <dd className="mt-1 text-2xl font-bold text-white">{formatEurDe(minPrice)}</dd>
          </div>
          <div className="glass px-4 py-4">
            <dt className="text-xs text-slate-500">Sofort buchbar</dt>
            <dd className="mt-1 text-2xl font-bold text-white">{readyCount}</dd>
          </div>
        </dl>
      </section>

      <section className="mx-auto mt-16 max-w-5xl">
        <h2 className="font-display text-2xl font-semibold text-white">So läuft die Zusammenarbeit ab</h2>
        <ol className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="glass p-5">
              <span className="text-xs font-semibold text-violet-300">Schritt {i + 1}</span>
              <p className="mt-2 font-medium text-white">{step.title}</p>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="pakete" className="mx-auto mt-16 max-w-5xl scroll-mt-24">
        <h2 className="font-display text-2xl font-semibold text-white">Pakete und Preise</h2>
        <p className="mt-2 text-sm text-slate-400">
          Alle Preise sind Nettopreise in Euro. Die Paketnamen im Kundenportal sind englisch und stehen jeweils unter
          dem deutschen Titel.
        </p>
        {DE_CATEGORY_ORDER.map((category) => {
          const group = offers.filter((o) => o.category === category);
          if (!group.length) return null;
          return (
            <div key={category} className="mt-10">
              <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-cyan-300/90">
                {DE_CATEGORY_LABELS[category]}
              </h3>
              <ul className="mt-4 grid gap-4 md:grid-cols-2">
                {group.map((o) => (
                  <li key={o.id} className="glass flex flex-col p-5" data-package-id={o.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-white">{o.title}</p>
                        <p className="text-xs text-slate-500" lang="en">
                          {o.name}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] ${
                          o.saleStatus === 'READY_TO_BUY'
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                        }`}
                      >
                        {deSaleStatusLabel(o.saleStatus)}
                      </span>
                    </div>
                    <p className="mt-3 flex-1 text-sm leading-relaxed text-slate-300">{o.description}</p>
                    <p className="mt-4">
                      <span className="text-xl font-bold text-white">{formatEurDe(o.priceEur)}</span>
                      <span className="ml-2 text-sm text-slate-500">{deBillingLabel(o.billing)}</span>
                    </p>
                    <div className="mt-4 flex flex-wrap gap-3 text-sm">
                      <Link href={o.detailsHref} className="text-violet-300 hover:text-white">
                        Details (englisch)
                      </Link>
                      <Link href={o.contactHref} className="text-slate-400 hover:text-white">
                        Anfrage zu diesem Paket
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      <section className="mx-auto mt-16 max-w-5xl">
        <div className="glass p-6 text-sm leading-relaxed text-slate-300">
          <h2 className="font-display text-xl font-semibold text-white">Gut zu wissen</h2>
          <ul className="mt-4 list-disc space-y-2 pl-5">
            <li>
              Anbieter und Rechnungssteller ist ein Unternehmen mit Sitz in der Republik Serbien (siehe{' '}
              <Link href={DE_ROUTES.impressum} className="text-violet-300 hover:text-white">
                Impressum
              </Link>
              ).
            </li>
            <li>
              Für Unternehmen mit USt-IdNr. in der EU enthält die Rechnung einen Hinweis auf die Steuerschuldnerschaft
              des Leistungsempfängers (Reverse-Charge); serbische Umsatzsteuer wird in diesem Fall nicht berechnet.
            </li>
            <li>Die Zahlung erfolgt per Banküberweisung nach Proforma-Rechnung; die Lieferung beginnt nach Zahlungseingang.</li>
            <li>Kundenportal, Lieferunterlagen und Paketdetails sind derzeit auf Englisch verfügbar.</li>
            <li>
              Hinweise zur Verarbeitung Ihrer Daten finden Sie in der{' '}
              <Link href={DE_ROUTES.datenschutz} className="text-violet-300 hover:text-white">
                Datenschutzerklärung
              </Link>
              .
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
