import 'server-only';

import { cache } from 'react';
import { resolveAtinaApiBase } from './atina-api-base';
import { bffForwardHeaders } from './bff-forward-headers';
import { getGeneratedVerticalsIndex } from './generated-verticals';
import { getPublicListPriceEur } from './client-offers';
import { DELIVERABLE_CATALOG } from './deliverable-catalog';
import { recommendSkusForIndustry } from './industry-sku-map';
import { buildVerticalLandingCopy } from './vertical-landing-copy';

type AtinaEnvelope<T> = {
  success?: boolean;
  data?: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
};

/**
 * Public pages (client sites, solutions) are rendered server-side, so without the visitor IP every
 * view lands in the web container's single API rate-limit bucket and a 429 renders as a 404.
 */
async function fetchPublic<T>(path: string, init?: RequestInit): Promise<T | null> {
  const apiBase = resolveAtinaApiBase();
  const forward = await bffForwardHeaders();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${apiBase}/api/v1/public-site${path}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', ...forward },
      signal: controller.signal,
      ...init,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as AtinaEnvelope<T>;
    return json.data ?? (json as unknown as T);
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export type SolutionListItem = {
  slug: string;
  name: string;
  category: string;
  status: string;
  valueProp: string | null;
  href: string;
  updatedAt: string;
};

export type SolutionListResponse = {
  items: SolutionListItem[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

export type VerticalDeliveryPack = {
  verticalSlug: string;
  category: string;
  displayName: string;
  valueProp: string;
  keywords: string[];
  outreachHooks: string[];
  recommendedDeliverables: Array<{
    id: string;
    name?: string;
    nameSr?: string;
    clientPriceEur: number;
    billing: string;
    why?: string;
  }>;
  verticalPackageQuoteEur: number;
  workflowSteps: Array<{ step: string; moduleSlug: string; action: string; config?: Record<string, unknown> }>;
};

export type SolutionDetail = {
  slug: string;
  name: string;
  category: string;
  status: string;
  deliveryPack: VerticalDeliveryPack;
};

export type ClientSitePage = {
  slug: string;
  title: string;
  body: string;
  kind?: string;
};

export type ClientPublicSite = {
  slug: string;
  title: string;
  tagline: string | null;
  siteType: string;
  branding: Record<string, unknown>;
  pages: ClientSitePage[];
  status: string;
  publicUrl: string;
  customDomain?: string | null;
  customDomainVerified?: boolean;
};

export function fetchSolutionsList(query?: { page?: number; limit?: number; q?: string; category?: string }) {
  const params = new URLSearchParams();
  if (query?.page) params.set('page', String(query.page));
  if (query?.limit) params.set('limit', String(query.limit));
  if (query?.q) params.set('q', query.q);
  if (query?.category) params.set('category', query.category);
  const qs = params.toString();
  return fetchPublic<SolutionListResponse>(`/solutions${qs ? `?${qs}` : ''}`);
}

/** Deduped per request: generateMetadata and the page both read the same record. */
export const fetchSolution = cache((slug: string) =>
  fetchPublic<SolutionDetail>(`/solutions/${encodeURIComponent(slug)}`),
);

export function fallbackSolutionFromIndex(slug: string): SolutionDetail | null {
  const entry = getGeneratedVerticalsIndex().verticals.find((v) => v.slug === slug && v.hasPage);
  if (!entry) return null;
  const name = entry.name?.trim() || slug.replace(/-/g, ' ');
  const generated = buildVerticalLandingCopy({
    slug,
    name,
    category: entry.category ?? 'vertical',
  });
  const valueProp = generated.lede;
  return {
    slug,
    name,
    category: entry.category ?? 'vertical',
    status: 'deployed',
    deliveryPack: {
      verticalSlug: slug,
      category: entry.category ?? 'vertical',
      displayName: name,
      valueProp,
      keywords: [],
      outreachHooks: [],
      recommendedDeliverables: recommendSkusForIndustry(entry.category ?? 'professional').map((row) => {
        const d = DELIVERABLE_CATALOG.find((item) => item.id === row.id);
        return {
          id: row.id,
          name: d?.name ?? row.id,
          nameSr: d?.nameSr ?? row.id,
          clientPriceEur: getPublicListPriceEur(row.id),
          billing: d?.billing ?? 'one_time',
          why: row.why,
        };
      }),
      verticalPackageQuoteEur: getPublicListPriceEur('vertical-package'),
      workflowSteps: [],
    },
  };
}

export const fetchClientSite = cache((slug: string) =>
  fetchPublic<ClientPublicSite>(`/client-sites/${encodeURIComponent(slug)}`),
);

/** Site served on a client's own (verified) domain — see app/client-domain. */
export const fetchClientSiteByDomain = cache((host: string) =>
  fetchPublic<ClientPublicSite>(`/custom-domains/${encodeURIComponent(host)}/site`),
);
