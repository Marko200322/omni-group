import { parse } from 'node-html-parser';
import { extractPageSignals } from '../seo-audit/seo-html';
import { seoHttpFetch, type SeoFetcher } from '../seo-audit/seo-http';

export type LocalSiteSignals = {
  url: string;
  reachable: boolean;
  error: string | null;
  pagesChecked: string[];
  /** schema.org types found on the checked pages. */
  structuredDataTypes: string[];
  localBusinessMarkup: boolean;
  phoneLink: boolean;
  /** The Google profile phone number appears on the site (null when the profile has no phone). */
  phoneMatchesProfile: boolean | null;
  cityOnPage: boolean;
  cityInTitle: boolean;
  mapLink: boolean;
  reviewLink: boolean;
  /** Street part of the Google profile address appears on the site (null when unknown). */
  addressMatchesProfile: boolean | null;
};

const LOCAL_TYPE =
  /LocalBusiness|Store|Shop|Restaurant|Cafe|Bakery|Bar|Hotel|Lodging|Clinic|Dentist|Physician|Medical|Pharmacy|Salon|Spa|Gym|HealthClub|Fitness|RealEstateAgent|Attorney|Legal|Notary|Accounting|Financial|Insurance|Plumber|Electrician|Contractor|Roofing|Locksmith|HVAC|AutoRepair|AutoDealer|Veterinary|School|Preschool|ChildCare|Library|Service$|Professional/i;
const MAP_LINK = /google\.[a-z.]+\/maps|maps\.google\.|goo\.gl\/maps|maps\.app\.goo\.gl/i;
const REVIEW_LINK = /writereview|g\.page\/r\/|search\.google\.com\/local|\/maps\/place\/.*\/reviews/i;
const CONTACT_LINK = /contact|kontakt|impressum|about|location|find-us|visit/i;

function digits(s: string): string {
  return s.replace(/\D+/g, '');
}

function phoneMatches(pageDigits: string[], profilePhone: string | null): boolean | null {
  if (!profilePhone) return null;
  const want = digits(profilePhone).replace(/^0+/, '');
  if (want.length < 6) return null;
  const tail = want.slice(-7);
  return pageDigits.some((d) => d.includes(tail));
}

function streetPart(address: string | null): string | null {
  const first = address?.split(',')[0]?.trim() ?? '';
  return first.length >= 4 ? first.toLowerCase() : null;
}

type PageScan = {
  url: string;
  title: string;
  text: string;
  types: string[];
  hrefs: string[];
  iframeSrcs: string[];
  telDigits: string[];
};

function scanPage(url: string, html: string): PageScan {
  const signals = extractPageSignals(html);
  const root = parse(html, { comment: false });
  const rawHrefs = root.querySelectorAll('a[href]').map((a) => (a.getAttribute('href') ?? '').trim());
  return {
    url,
    title: signals.title ?? '',
    text: signals.bodyText,
    types: signals.structuredDataTypes,
    hrefs: rawHrefs.filter(Boolean),
    iframeSrcs: root.querySelectorAll('iframe[src]').map((f) => f.getAttribute('src') ?? ''),
    telDigits: rawHrefs.filter((h) => /^tel:/i.test(h)).map(digits),
  };
}

function contactPageUrl(home: PageScan): string | null {
  const origin = new URL(home.url).origin;
  for (const href of home.hrefs) {
    if (/^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
    let abs: URL;
    try {
      abs = new URL(href, home.url);
    } catch {
      continue;
    }
    if (abs.origin !== origin || abs.pathname === '/' || !CONTACT_LINK.test(abs.pathname)) continue;
    abs.hash = '';
    return abs.toString();
  }
  return null;
}

export async function checkLocalSiteSignals(input: {
  url: string;
  city: string;
  profilePhone?: string | null;
  profileAddress?: string | null;
  fetcher?: SeoFetcher;
}): Promise<LocalSiteSignals> {
  const fetcher = input.fetcher ?? seoHttpFetch;
  const empty: LocalSiteSignals = {
    url: input.url,
    reachable: false,
    error: null,
    pagesChecked: [],
    structuredDataTypes: [],
    localBusinessMarkup: false,
    phoneLink: false,
    phoneMatchesProfile: null,
    cityOnPage: false,
    cityInTitle: false,
    mapLink: false,
    reviewLink: false,
    addressMatchesProfile: null,
  };
  const home = await fetcher(input.url, { maxBytes: 1_500_000, timeoutMs: 15_000 });
  if (home.error || home.status !== 200 || !/html/i.test(home.contentType || 'text/html')) {
    return { ...empty, error: home.error ?? `HTTP ${home.status}` };
  }
  const pages = [scanPage(home.finalUrl || input.url, home.body)];
  const contactUrl = contactPageUrl(pages[0]!);
  if (contactUrl) {
    const contact = await fetcher(contactUrl, { maxBytes: 1_500_000, timeoutMs: 15_000 }).catch(() => null);
    if (contact && !contact.error && contact.status === 200) pages.push(scanPage(contact.finalUrl || contactUrl, contact.body));
  }

  const city = input.city.trim().toLowerCase();
  const allText = pages.map((p) => p.text).join(' \n ').toLowerCase();
  const pageDigits = [
    ...pages.flatMap((p) => p.telDigits),
    ...(allText.match(/[+(]?\d[\d\s()./-]{5,}\d/g)?.map(digits) ?? []),
  ];
  const types = [...new Set(pages.flatMap((p) => p.types))];
  const links = pages.flatMap((p) => [...p.hrefs, ...p.iframeSrcs]);
  const street = streetPart(input.profileAddress ?? null);

  return {
    ...empty,
    url: input.url,
    reachable: true,
    pagesChecked: pages.map((p) => p.url),
    structuredDataTypes: types,
    localBusinessMarkup: types.some((t) => LOCAL_TYPE.test(t)),
    phoneLink: pages.some((p) => p.telDigits.length > 0),
    phoneMatchesProfile: phoneMatches(pageDigits, input.profilePhone ?? null),
    cityOnPage: city.length >= 2 && allText.includes(city),
    cityInTitle: city.length >= 2 && pages[0]!.title.toLowerCase().includes(city),
    mapLink: links.some((l) => MAP_LINK.test(l)),
    reviewLink: links.some((l) => REVIEW_LINK.test(l)),
    addressMatchesProfile: street ? allText.includes(street) : null,
  };
}
