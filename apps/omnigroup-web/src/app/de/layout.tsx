import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Navbar } from '@/components/Navbar';
import { DeFooter } from '@/components/marketing/DeFooter';
import { isDeMarketEnabled } from '@/lib/de-market';
import { getSiteCompany } from '@/lib/site-company';
import { marketingCanonical } from '@/lib/site-metadata';

export const metadata: Metadata = {
  openGraph: {
    siteName: 'Omni Group Tech',
    locale: 'de_DE',
    type: 'website',
  },
  alternates: {
    languages: {
      de: marketingCanonical('/de'),
      en: marketingCanonical('/'),
    },
  },
};

export default function GermanMarketLayout({ children }: { children: React.ReactNode }) {
  if (!isDeMarketEnabled()) notFound();
  const company = getSiteCompany();
  return (
    <div lang="de" className="flex min-h-screen flex-col">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.lang='de'" }} />
      <Navbar />
      <main className="flex-1">{children}</main>
      <DeFooter legalName={company.legalName} address={company.address} supportEmail={company.supportEmail} />
    </div>
  );
}
