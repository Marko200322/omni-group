import { defaultSearchPhrases } from '../../modules/billing/lib/local-growth/local-growth-industry';
import type { LocalGrowthMeasurement } from '../../modules/billing/lib/local-growth/local-growth-measurement';
import { LOCAL_GROWTH_PLANS, type LocalGrowthPlanId } from '../../modules/billing/lib/local-growth/local-growth-plans';

/** A measured month as Google Places would return it, for document-quality tests that do not call Google. */
export function sampleLocalGrowthMeasurement(
  planId: LocalGrowthPlanId,
  businessName: string,
  industryCategory: string,
  city = 'Leeds',
): LocalGrowthMeasurement {
  const plan = LOCAL_GROWTH_PLANS[planId];
  const phrases = defaultSearchPhrases(industryCategory, city).slice(0, plan.searchPhrases);
  const site = 'https://sample-business.example';
  return {
    version: 1,
    measuredAt: '2027-02-10T09:00:00.000Z',
    planId,
    intake: { businessName, city, siteUrl: site, searchPhrases: [] },
    phrases,
    status: 'measured',
    reason: null,
    place: {
      id: 'place-sample',
      name: businessName,
      address: `12 Market Street, ${city}`,
      rating: 4.4,
      reviewCount: 23,
      websiteUri: site,
      mapsUri: 'https://maps.google.com/?cid=1',
      primaryType: 'store',
      phone: '+44 113 496 0000',
      businessStatus: 'OPERATIONAL',
      hasOpeningHours: true,
      photoCount: 6,
      hasDescription: false,
      reviews: [
        { rating: 5, relativeTime: '2 weeks ago', publishTime: '2027-01-27T10:00:00Z', authorFirstName: 'Ana', hasText: true, languageCode: 'en' },
        { rating: 3, relativeTime: 'a month ago', publishTime: '2027-01-08T10:00:00Z', authorFirstName: 'Tom', hasText: true, languageCode: 'en' },
      ],
    },
    candidates: [],
    rankings: phrases.map((phrase, i) => ({
      phrase,
      position: i === 0 ? 3 : i === 1 ? null : 7,
      resultsChecked: 20,
      leader: { name: `${city} Leaders Ltd`, rating: 4.8, reviewCount: 180 },
    })),
    competitors:
      plan.competitors > 0
        ? [
            { name: `${city} Leaders Ltd`, position: 1, rating: 4.8, reviewCount: 180, hasWebsite: true },
            { name: `North ${city} Partners`, position: 2, rating: 4.6, reviewCount: 95, hasWebsite: true },
            { name: `${city} Corner Studio`, position: 4, rating: 4.2, reviewCount: 41, hasWebsite: false },
          ].slice(0, plan.competitors)
        : [],
    site: {
      url: site,
      reachable: true,
      error: null,
      pagesChecked: [site],
      structuredDataTypes: ['Organization'],
      localBusinessMarkup: false,
      phoneLink: true,
      phoneMatchesProfile: true,
      cityOnPage: true,
      cityInTitle: false,
      mapLink: false,
      reviewLink: false,
      addressMatchesProfile: true,
    },
    apiCalls: plan.searchPhrases + 2,
  };
}
