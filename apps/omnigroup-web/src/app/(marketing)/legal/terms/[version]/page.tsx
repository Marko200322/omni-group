import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TERMS_ARCHIVE, archivedTerms } from '@/legal/terms';
import { TermsDocument } from '@/legal/terms/TermsDocument';

export const dynamicParams = false;

export function generateStaticParams() {
  return TERMS_ARCHIVE.map((t) => ({ version: t.version }));
}

export async function generateMetadata({ params }: { params: Promise<{ version: string }> }): Promise<Metadata> {
  const { version } = await params;
  return {
    title: `Terms of Service — version ${version}`,
    alternates: { canonical: '/legal/terms' },
  };
}

export default async function ArchivedTermsPage({ params }: { params: Promise<{ version: string }> }) {
  const { version } = await params;
  const terms = archivedTerms(version);
  if (!terms) notFound();
  return <TermsDocument terms={terms} />;
}
