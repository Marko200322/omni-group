import Link from 'next/link';
import { FadeIn } from '@/components/motion/FadeIn';
import { getSiteCompany } from '@/lib/site-company';
import { B2B_TERMS_VERSION } from '@/lib/b2b-buyer';
import { TERMS_ARCHIVE, type ArchivedTerms } from '@/legal/terms';

export function TermsDocument({ terms }: { terms: ArchivedTerms }) {
  const company = getSiteCompany();
  const provider = company.legalName || company.brand;
  const archived = terms.version !== B2B_TERMS_VERSION;
  const { Body } = terms;

  return (
    <div className="px-4 py-16">
      <FadeIn className="mx-auto max-w-3xl">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-violet-300">Legal</p>
        <h1 className="mt-2 font-display text-4xl font-bold text-gradient">Terms of Service</h1>
        <p className="mt-3 text-sm text-slate-500">
          These terms govern every order placed with {provider} (“we”, “us”) through {company.siteUrl}. By placing an
          order you accept them on behalf of your company.
        </p>
        <p className="mt-1 text-xs text-slate-600" data-terms-version={terms.version}>
          Version {terms.version} · Last updated: {terms.updated}
        </p>
        {archived ? (
          <p className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
            Archived version, kept for orders accepted under it. The current version is{' '}
            <Link href="/legal/terms" className="text-violet-300 hover:text-white">
              {B2B_TERMS_VERSION}
            </Link>
            .
          </p>
        ) : null}

        <div className="prose prose-invert mt-10 max-w-none space-y-8 text-slate-300">
          <Body company={company} />
        </div>

        <p className="mt-12 text-xs text-slate-600">
          All versions:{' '}
          {TERMS_ARCHIVE.map((t, i) => (
            <span key={t.version}>
              {i > 0 ? ' · ' : ''}
              <Link href={`/legal/terms/${t.version}`} className="text-violet-300 hover:text-white">
                {t.version}
              </Link>
            </span>
          ))}
        </p>
      </FadeIn>
    </div>
  );
}
