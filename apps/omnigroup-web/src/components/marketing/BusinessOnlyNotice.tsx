import Link from 'next/link';
import { Building2 } from 'lucide-react';

export const BUSINESS_ONLY_COPY = {
  en: {
    title: 'For businesses only (B2B)',
    body:
      'Omni Group Tech sells exclusively to companies and other business customers. We do not sell to consumers; ' +
      'checkout asks for your company name, country and, where your country has one, your VAT ID.',
    terms: 'B2B terms',
  },
  de: {
    title: 'Nur für Unternehmen (B2B)',
    body:
      'Omni Group Tech verkauft ausschließlich an Unternehmer im Sinne von § 14 BGB und andere gewerbliche Kunden, ' +
      'nicht an Verbraucher. Beim Kauf geben Sie Firmenname, Land und – sofern vorhanden – Ihre USt-IdNr. an.',
    terms: 'B2B-Bedingungen (englisch)',
  },
} as const;

type Props = {
  locale?: keyof typeof BUSINESS_ONLY_COPY;
  className?: string;
  compact?: boolean;
};

/** "For businesses only" statement for pricing, registration and checkout. */
export function BusinessOnlyNotice({ locale = 'en', className = '', compact = false }: Props) {
  const copy = BUSINESS_ONLY_COPY[locale];
  return (
    <div
      className={`flex items-start gap-3 rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-4 py-3 text-sm text-slate-300 ${className}`}
      data-business-only-notice={locale}
      lang={locale}
    >
      <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" aria-hidden />
      <p>
        <span className="font-medium text-white">{copy.title}.</span>{' '}
        {compact ? null : <>{copy.body} </>}
        <Link href="/legal/terms" className="text-cyan-300 underline-offset-2 hover:underline">
          {copy.terms}
        </Link>
      </p>
    </div>
  );
}
