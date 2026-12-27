import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { ClientSiteView } from '@/components/marketing/ClientSiteView';
import { normalizeRequestHost } from '@/lib/client-domain-host';
import { fetchClientSiteByDomain } from '@/lib/public-site-api';

/**
 * Client site on the client's own domain. Caddy terminates TLS for verified domains (on-demand TLS)
 * and rewrites every page path on those hosts here; the API only answers for verified, published sites.
 */
async function requestHost(): Promise<string | null> {
  const h = await headers();
  return normalizeRequestHost(h.get('x-forwarded-host') ?? h.get('host'));
}

export async function generateMetadata(): Promise<Metadata> {
  const host = await requestHost();
  const site = host ? await fetchClientSiteByDomain(host) : null;
  if (!host || !site) return { title: { absolute: 'Site' }, robots: { index: false } };
  const title = site.title;
  const description = site.tagline ?? `${site.title} — professional website`;
  const url = `https://${host}`;
  return {
    title: { absolute: title },
    description,
    metadataBase: new URL(url),
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      siteName: title,
      locale: 'en_US',
      type: 'website',
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
  };
}

export const dynamic = 'force-dynamic';

export default async function ClientDomainPage() {
  const host = await requestHost();
  const site = host ? await fetchClientSiteByDomain(host) : null;
  if (!site) notFound();
  return <ClientSiteView site={site} />;
}
