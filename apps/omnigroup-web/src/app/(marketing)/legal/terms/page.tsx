import type { Metadata } from 'next';
import { currentTerms } from '@/legal/terms';
import { TermsDocument } from '@/legal/terms/TermsDocument';
import { marketingOpenGraph, marketingTwitter } from '@/lib/site-metadata';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'Terms of Service for Omni Group Tech digital delivery services — business customers only.',
  openGraph: marketingOpenGraph('Terms of Service', 'Terms of Service for Omni Group Tech digital delivery services — business customers only.'),
  twitter: marketingTwitter('Terms of Service', 'Terms of Service for Omni Group Tech digital delivery services — business customers only.'),
};

export default function TermsPage() {
  return <TermsDocument terms={currentTerms()} />;
}
