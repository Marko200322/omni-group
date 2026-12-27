import fs from 'fs';
import os from 'os';
import path from 'path';
import { INDUSTRY_CATEGORIES } from '../../modules/billing/lib/category-pricing';
import { scanClientText } from '../../modules/billing/lib/client-text-hygiene';
import {
  assessDocumentQuality,
  DOC_SUBSTANCE_THRESHOLDS,
  documentSubstancePasses,
} from '../../modules/billing/lib/deliverable-handlers/artifact-helpers';
import { resolveIndustryDocumentSubstance } from '../../modules/billing/lib/industry-document-substance';
import {
  createGooglePlacesClient,
  GooglePlacesError,
  googleReviewLink,
  placesClientFromEnv,
  type PlaceDetails,
  type PlaceSearchResult,
  type PlacesClient,
} from '../../modules/billing/lib/local-growth/google-places';
import {
  LocalGrowthIntakeError,
  readLocalGrowthIntake,
  resolveLocalGrowthCheckoutIntake,
} from '../../modules/billing/lib/local-growth/local-growth-intake';
import { hasLocalGrowthIndustryProfile } from '../../modules/billing/lib/local-growth/local-growth-industry';
import {
  effectivePhrases,
  getOrRunLocalGrowthMeasurement,
  measurementForDelivery,
  placeMatchScore,
  runLocalGrowthMeasurement,
  snapshotOf,
  type LocalGrowthMeasurement,
} from '../../modules/billing/lib/local-growth/local-growth-measurement';
import { LOCAL_GROWTH_PLANS } from '../../modules/billing/lib/local-growth/local-growth-plans';
import { buildLocalGrowthReport } from '../../modules/billing/lib/local-growth/local-growth-report';
import { checkLocalSiteSignals } from '../../modules/billing/lib/local-growth/local-presence';
import { resolveIndustryBuyerPains } from '../../modules/billing/lib/industry-buyer-pains';
import { getPackageIndustryContext, PACKAGE_PROBLEM_SPECS } from '../../modules/billing/lib/package-industry-problems';
import type { SeoFetcher } from '../../modules/billing/lib/seo-audit/seo-http';

const STANDARD = LOCAL_GROWTH_PLANS['local-growth'];
const PLUS = LOCAL_GROWTH_PLANS['local-growth-plus'];
const intake = { businessName: 'Brightwater Plumbing', city: 'Leeds', siteUrl: 'https://brightwater.example/', searchPhrases: ['emergency plumber'] };

function place(id: string, name: string, extra: Partial<PlaceSearchResult> = {}): PlaceSearchResult {
  return { id, name, address: `1 High St, Leeds`, rating: 4.5, reviewCount: 40, websiteUri: null, mapsUri: null, primaryType: 'Plumber', ...extra };
}

const details: PlaceDetails = {
  ...place('place-bw', 'Brightwater Plumbing Ltd', { websiteUri: 'https://brightwater.example/', rating: 4.6, reviewCount: 23 }),
  address: '12 Kirkgate, Leeds LS1 6BY, UK',
  mapsUri: 'https://maps.google.com/?cid=1',
  phone: '0113 496 0000',
  businessStatus: 'OPERATIONAL',
  hasOpeningHours: true,
  photoCount: 6,
  hasDescription: false,
  reviews: [
    { rating: 5, relativeTime: '2 weeks ago', publishTime: null, authorFirstName: 'Sarah', hasText: true, languageCode: 'en' },
    { rating: 2, relativeTime: 'a month ago', publishTime: null, authorFirstName: 'Tom', hasText: true, languageCode: 'en' },
    { rating: 3, relativeTime: '3 months ago', publishTime: null, authorFirstName: null, hasText: false, languageCode: null },
  ],
};

function fakePlaces(): PlacesClient & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    async searchText(query) {
      queries.push(query);
      if (query.startsWith('Brightwater')) return [place('other', 'Bright Water Cafe'), place('place-bw', 'Brightwater Plumbing Ltd', { websiteUri: 'https://brightwater.example/' })];
      return [
        place('c1', 'Leeds Plumbing Co', { reviewCount: 180, rating: 4.8, websiteUri: 'https://lpc.example/' }),
        place('c2', 'Aire Valley Heating', { reviewCount: 95 }),
        place('place-bw', 'Brightwater Plumbing Ltd'),
        place('c3', 'Pipe Pros', { reviewCount: 12 }),
      ];
    },
    async getPlace(id) {
      expect(id).toBe('place-bw');
      return details;
    },
  };
}

const htmlHome = `<!doctype html><html><head><title>Brightwater Plumbing | Plumber in Leeds</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Plumber","name":"Brightwater"}</script></head>
<body><h1>Plumber in Leeds</h1><p>Call <a href="tel:+441134960000">0113 496 0000</a>.</p><a href="/contact">Contact</a></body></html>`;
const htmlContact = `<html><body><p>12 Kirkgate, Leeds LS1 6BY</p><iframe src="https://www.google.com/maps/embed?pb=1"></iframe></body></html>`;

const fetcher: SeoFetcher = async (url) => {
  const body = url.endsWith('/contact') ? htmlContact : htmlHome;
  return { url, finalUrl: url, status: 200, redirects: [], contentType: 'text/html', headers: {}, body, bytes: body.length, ttfbMs: 10, totalMs: 10, truncated: false };
};

const fixedNow = () => new Date('2027-02-10T09:00:00.000Z');

describe('local growth intake', () => {
  it('requires business name and city, normalizes site and phrases, and ignores other packages', () => {
    expect(resolveLocalGrowthCheckoutIntake({ deliverableId: 'seo-audit', localBusinessName: 'X' })).toBeNull();
    expect(() => resolveLocalGrowthCheckoutIntake({ deliverableId: 'local-growth', localCity: 'Leeds' })).toThrow(LocalGrowthIntakeError);
    expect(() => resolveLocalGrowthCheckoutIntake({ deliverableId: 'local-growth__pets', localBusinessName: 'Paws' })).toThrow(/city/);
    expect(() =>
      resolveLocalGrowthCheckoutIntake({ deliverableId: 'local-growth', localBusinessName: 'Paws', localCity: 'Leeds', localSiteUrl: 'http://127.0.0.1/' }),
    ).toThrow(/Website/);
    expect(
      resolveLocalGrowthCheckoutIntake({
        deliverableId: 'local-growth-plus__pets',
        localBusinessName: '  Paws\u0000 & Co ',
        localCity: 'Leeds',
        localSiteUrl: 'paws.example',
        localSearchPhrases: ['vet', 'VET', ' dog grooming ', 'x', 'cat vet', 'pet shop', 'kennels', 'dog walker'],
      }),
    ).toEqual({
      businessName: 'Paws & Co',
      city: 'Leeds',
      siteUrl: 'https://paws.example/',
      searchPhrases: ['vet', 'dog grooming', 'cat vet', 'pet shop', 'kennels'],
    });
  });

  it('reuses the previous intake on a renewal without new fields', () => {
    expect(resolveLocalGrowthCheckoutIntake({ deliverableId: 'local-growth' }, intake)).toBe(intake);
    expect(readLocalGrowthIntake({ localGrowth: intake })).toEqual(intake);
    expect(readLocalGrowthIntake({ localGrowth: { businessName: 'A' } })).toBeNull();
  });
});

describe('google places client', () => {
  it('sends the key and field mask and parses search and details responses', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const body = url.includes(':searchText')
        ? { places: [{ id: 'p1', displayName: { text: 'Brightwater' }, rating: 4.2, userRatingCount: 7 }, { displayName: { text: 'no id' } }] }
        : {
            id: 'p1',
            displayName: { text: 'Brightwater' },
            nationalPhoneNumber: '0113 496 0000',
            regularOpeningHours: { weekdayDescriptions: ['Monday: 8–5'] },
            photos: [{}, {}],
            reviews: [{ rating: 4, relativePublishTimeDescription: 'a week ago', text: { text: 'Great', languageCode: 'en' }, authorAttribution: { displayName: 'Sarah Jones' } }],
          };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const client = createGooglePlacesClient({ apiKey: 'k-123', baseUrl: 'http://mock.local/v1/', fetchImpl });
    const found = await client.searchText('Brightwater Leeds', { pageSize: 5 });
    expect(found).toEqual([expect.objectContaining({ id: 'p1', name: 'Brightwater', rating: 4.2, reviewCount: 7 })]);
    expect(calls[0]!.url).toBe('http://mock.local/v1/places:searchText');
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers['X-Goog-Api-Key']).toBe('k-123');
    expect(headers['X-Goog-FieldMask']).toContain('places.userRatingCount');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ textQuery: 'Brightwater Leeds', pageSize: 5, languageCode: 'en' });
    const d = await client.getPlace('p1');
    expect(d).toMatchObject({ phone: '0113 496 0000', hasOpeningHours: true, photoCount: 2 });
    expect(d.reviews).toEqual([{ rating: 4, relativeTime: 'a week ago', publishTime: null, authorFirstName: 'Sarah', hasText: true, languageCode: 'en' }]);
  });

  it('turns HTTP errors into GooglePlacesError and needs a key from the environment', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 })) as unknown as typeof fetch;
    const client = createGooglePlacesClient({ apiKey: 'bad', fetchImpl });
    await expect(client.searchText('x')).rejects.toThrow(new GooglePlacesError('Places API 400: API key not valid'));
    expect(placesClientFromEnv({})).toBeNull();
    expect(placesClientFromEnv({ GOOGLE_PLACES_API_KEY: 'k' })).not.toBeNull();
    expect(googleReviewLink('ChIJ a')).toBe('https://search.google.com/local/writereview?placeid=ChIJ%20a');
  });
});

describe('local growth measurement', () => {
  it('matches listings by name or website, not by loose words', () => {
    expect(placeMatchScore(place('a', 'Brightwater Plumbing Ltd'), 'Brightwater Plumbing', null)).toBeGreaterThan(0.8);
    expect(placeMatchScore(place('a', 'Bright Water Cafe'), 'Brightwater Plumbing', null)).toBe(0);
    expect(placeMatchScore(place('a', 'BW Heating', { websiteUri: 'https://www.bw.example/x' }), 'Brightwater', 'https://bw.example/')).toBeGreaterThanOrEqual(0.8);
  });

  it('fills phrases with the city and industry defaults up to the plan limit', () => {
    expect(effectivePhrases(intake, STANDARD, 'home_services')).toEqual(['emergency plumber Leeds', 'plumber Leeds', 'emergency repairs Leeds']);
    expect(effectivePhrases({ ...intake, searchPhrases: [] }, PLUS, 'pets')).toHaveLength(5);
  });

  it('measures the profile, positions, competitors and website', async () => {
    const places = fakePlaces();
    const m = await runLocalGrowthMeasurement({ intake, plan: PLUS, industryCategory: 'home_services' }, { places, fetcher, now: fixedNow });
    expect(m.status).toBe('measured');
    expect(m.place?.id).toBe('place-bw');
    expect(m.rankings.map((r) => r.position)).toEqual([3, 3, 3, 3, 3]);
    expect(m.rankings[0]!.leader).toEqual({ name: 'Leeds Plumbing Co', rating: 4.8, reviewCount: 180 });
    expect(m.competitors.map((c) => [c.name, c.position])).toEqual([['Leeds Plumbing Co', 1], ['Aire Valley Heating', 2], ['Pipe Pros', 4]]);
    expect(m.apiCalls).toBe(7);
    expect(m.site).toMatchObject({
      reachable: true,
      localBusinessMarkup: true,
      phoneLink: true,
      phoneMatchesProfile: true,
      cityInTitle: true,
      mapLink: true,
      reviewLink: false,
      addressMatchesProfile: true,
    });
    expect(snapshotOf(m, '2027-02', 1)).toMatchObject({ found: true, reviewCount: 23, siteSignals: 7 });
    const json = JSON.stringify(measurementForDelivery(m, '2027-02', 1));
    expect(json).not.toContain('apiCalls');
    expect(json).not.toContain('Sarah');
  });

  it('is not measured without a Places client, and caches only measured runs', async () => {
    const m = await runLocalGrowthMeasurement({ intake: { ...intake, siteUrl: null }, plan: STANDARD }, { places: null, now: fixedNow });
    expect(m).toMatchObject({ status: 'not_measured', reason: 'places_not_configured', rankings: [], site: null });

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-cache-'));
    const cacheFile = path.join(dir, 'cache.json');
    const deps = { places: fakePlaces(), fetcher, now: fixedNow };
    const first = await getOrRunLocalGrowthMeasurement({ intake, plan: STANDARD }, cacheFile, deps);
    const second = await getOrRunLocalGrowthMeasurement({ intake, plan: STANDARD }, cacheFile, { ...deps, places: null });
    expect([first.cached, second.cached]).toEqual([false, true]);
    expect(second.measurement.place?.id).toBe('place-bw');
  });
});

describe('local site signals', () => {
  it('reports unreachable sites without throwing', async () => {
    const down: SeoFetcher = async (url) => ({ url, finalUrl: url, status: 0, redirects: [], contentType: '', headers: {}, body: '', bytes: 0, ttfbMs: 0, totalMs: 0, truncated: false, error: 'ECONNREFUSED' });
    expect(await checkLocalSiteSignals({ url: 'https://x.example/', city: 'Leeds', fetcher: down })).toMatchObject({ reachable: false, error: 'ECONNREFUSED' });
  });
});

async function measured(plan = STANDARD, industry = 'home_services'): Promise<LocalGrowthMeasurement> {
  return runLocalGrowthMeasurement({ intake, plan, industryCategory: industry }, { places: fakePlaces(), fetcher, now: fixedNow });
}

describe('local growth report', () => {
  const CATALOG_PRICE = /€\s?\d[\d,.]*\s*(?:one-time|per month)/;
  const NON_ISO_DATE = /\b\d{1,2}[./]\d{1,2}[./]\d{4}\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b/;

  it('month one includes the optimization sheet and review kit; later months compare', async () => {
    const m = await measured();
    const first = buildLocalGrowthReport({ clientName: 'Brightwater', industryLabel: 'Home services', industryCategory: 'home_services', plan: STANDARD, measurement: m, monthNumber: 1, previous: null, orderRef: 'ORD-ABC123-J1' });
    const headings = first.doc.sections.map((s) => s.heading);
    expect(headings).toEqual(expect.arrayContaining(['Profile optimization sheet', 'Review request kit', 'Baseline']));
    expect(headings).not.toContain('Competitor benchmark');
    expect(first.posts).toHaveLength(4);
    const blob = first.doc.sections.map((s) => s.body).join('\n');
    expect(blob).toContain('https://search.google.com/local/writereview?placeid=place-bw');
    expect(blob).toContain('ORD-ABC123-J1');
    expect(blob).toContain('"emergency plumber Leeds": #3');

    const previous = { ...snapshotOf(m, '2027-01', 1), reviewCount: 20, rankings: [{ phrase: 'emergency plumber Leeds', position: 5 }] };
    const second = buildLocalGrowthReport({ clientName: 'Brightwater', industryLabel: 'Home services', industryCategory: 'home_services', plan: STANDARD, measurement: m, monthNumber: 2, previous });
    const changes = second.doc.sections.find((s) => s.heading === 'Changes since last month')!.body;
    expect(changes).toContain('Reviews: 20 → 23 (+3)');
    expect(changes).toContain('"emergency plumber Leeds": #5 → #3');
    expect(second.doc.sections.map((s) => s.heading)).not.toContain('Review request kit');
    expect(second.posts.map((p) => p.title)).not.toEqual(first.posts.map((p) => p.title));
  });

  it('Plus adds the competitor benchmark, 8 posts and 2 service page drafts', async () => {
    const r = buildLocalGrowthReport({ clientName: 'Brightwater', industryLabel: 'Home services', industryCategory: 'home_services', plan: PLUS, measurement: await measured(PLUS), monthNumber: 1, previous: null });
    expect(r.posts).toHaveLength(8);
    expect(r.doc.sections.find((s) => s.heading === 'Competitor benchmark')!.body).toContain('#1 Leeds Plumbing Co: 4.8 / 5, 180 reviews');
    expect(r.doc.sections.find((s) => s.heading === 'Local service page drafts')!.body).toMatch(/Page 2: /);
  });

  it('explains a missing Google profile instead of inventing numbers', async () => {
    const m = await measured();
    const r = buildLocalGrowthReport({ clientName: 'Brightwater', industryLabel: 'Home services', plan: STANDARD, measurement: { ...m, place: null, candidates: [{ name: 'Bright Water Cafe', address: null }] }, monthNumber: 1, previous: null });
    const body = r.doc.sections.find((s) => s.heading === 'Google profile snapshot')!.body;
    expect(body).toContain('could not find a Google Business Profile');
    expect(body).toContain('Bright Water Cafe');
    expect(r.doc.sections.find((s) => s.heading === 'Review request kit')!.body).toContain('Ask for reviews');
  });

  it('passes substance, hygiene and audit text rules for both plans in all 50 industries', async () => {
    for (const plan of [STANDARD, PLUS]) {
      for (const cat of INDUSTRY_CATEGORIES) {
        expect({ slug: cat.slug, profile: hasLocalGrowthIndustryProfile(cat.slug) }).toEqual({ slug: cat.slug, profile: true });
        const label = resolveIndustryDocumentSubstance(cat.slug).labelEn;
        for (const monthNumber of [1, 2]) {
          const m = await measured(plan, cat.slug);
          const r = buildLocalGrowthReport({
            clientName: 'Brightwater',
            industryLabel: label,
            industryCategory: cat.slug,
            plan,
            measurement: m,
            monthNumber,
            previous: monthNumber > 1 ? snapshotOf(m, '2027-01', 1) : null,
            orderRef: 'ORD-ABC123-J1',
          });
          const text = [r.doc.title, r.doc.subtitle, ...r.doc.sections.map((s) => `${s.heading}\n${s.body}`), r.postsMarkdown].join('\n');
          const q = assessDocumentQuality(r.doc, { clientName: 'Brightwater', industryCategory: cat.slug });
          const row = {
            plan: plan.id,
            slug: cat.slug,
            monthNumber,
            substance: documentSubstancePasses(q, DOC_SUBSTANCE_THRESHOLDS[plan.id]!),
            hygiene: scanClientText(text, 'report.md'),
            catalogPrice: CATALOG_PRICE.test(text),
            nonIsoDate: NON_ISO_DATE.test(text),
            labelNamed: text.toLowerCase().includes(label.toLowerCase()),
            postsUnder1500: r.posts.every((p) => p.body.length <= 1500 && p.title.length <= 58),
          };
          expect(row).toEqual({ ...row, substance: true, hygiene: [], catalogPrice: false, nonIsoDate: false, labelNamed: true, postsUnder1500: true });
        }
      }
    }
  });
});

describe('local growth package problems', () => {
  it('never reuse an industry pain word for word (it would leak into other industries\' documents)', () => {
    const pains = new Set(INDUSTRY_CATEGORIES.flatMap((c) => resolveIndustryBuyerPains(c.slug).map((p) => p.text.toLowerCase())));
    for (const id of ['local-growth', 'local-growth-plus']) {
      const spec = PACKAGE_PROBLEM_SPECS[id];
      for (const text of [spec.primaryProblemTemplate, ...spec.secondaryProblems]) expect({ id, text, reused: pains.has(text.toLowerCase()) }).toEqual({ id, text, reused: false });
    }
  });

  it('do not claim included maintenance or upsell the Care plan', () => {
    for (const id of ['local-growth', 'local-growth-plus__home_services']) {
      const ctx = getPackageIndustryContext(id, 'home_services');
      expect(ctx).toMatchObject({ billing: 'monthly', maintenanceIncludedInPrice: false, optionalMaintenanceTiers: null });
    }
  });
});
