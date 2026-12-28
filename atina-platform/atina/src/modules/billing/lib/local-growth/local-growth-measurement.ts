import fs from 'fs';
import path from 'path';
import type { LocalGrowthIntake } from './local-growth-intake';
import { defaultSearchPhrases } from './local-growth-industry';
import type { LocalGrowthPlan } from './local-growth-plans';
import { GooglePlacesError, type PlaceDetails, type PlaceSearchResult, type PlacesClient } from './google-places';
import { checkLocalSiteSignals, type LocalSiteSignals } from './local-presence';
import type { SeoFetcher } from '../seo-audit/seo-http';

export type LocalRanking = {
  phrase: string;
  /** 1-based position among Google's place results, null = not in the results checked. */
  position: number | null;
  resultsChecked: number;
  leader: { name: string; rating: number | null; reviewCount: number } | null;
};

export type LocalCompetitor = {
  name: string;
  position: number;
  rating: number | null;
  reviewCount: number;
  hasWebsite: boolean;
};

export type LocalGrowthMeasurement = {
  version: 1;
  measuredAt: string;
  planId: string;
  intake: LocalGrowthIntake;
  phrases: string[];
  /** `measured` = Google answered; the business may still be missing from Google (place = null). */
  status: 'measured' | 'not_measured';
  /** Internal reason when not measured (never shown to the client). */
  reason: string | null;
  place: PlaceDetails | null;
  /** Places returned for the business name when no listing matched. */
  candidates: Array<{ name: string; address: string | null }>;
  rankings: LocalRanking[];
  competitors: LocalCompetitor[];
  site: LocalSiteSignals | null;
  apiCalls: number;
};

export type LocalGrowthMeasureDeps = {
  places: PlacesClient | null;
  fetcher?: SeoFetcher;
  now?: () => Date;
};

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/** How well a Google listing matches the buyer's business (0 = not it). */
export function placeMatchScore(candidate: PlaceSearchResult, businessName: string, siteUrl: string | null): number {
  const want = norm(businessName);
  const got = norm(candidate.name);
  if (!want || !got) return 0;
  const siteHost = hostOf(siteUrl);
  const sameSite = Boolean(siteHost && hostOf(candidate.websiteUri) === siteHost);
  if (got === want) return sameSite ? 1 : 0.95;
  if (got.includes(want) || want.includes(got)) return sameSite ? 0.95 : 0.85;
  const a = new Set(want.split(' ').filter((t) => t.length > 1));
  const b = new Set(got.split(' ').filter((t) => t.length > 1));
  const shared = [...a].filter((t) => b.has(t)).length;
  const overlap = shared / Math.max(1, Math.min(a.size, b.size));
  if (sameSite) return Math.max(0.8, overlap);
  return overlap >= 0.75 ? overlap * 0.8 : 0;
}

export function effectivePhrases(
  intake: LocalGrowthIntake,
  plan: LocalGrowthPlan,
  industryCategory: string | null | undefined,
): string[] {
  const city = intake.city.toLowerCase();
  const given = intake.searchPhrases.map((p) => (p.toLowerCase().includes(city) ? p : `${p} ${intake.city}`));
  const out: string[] = [];
  for (const p of [...given, ...defaultSearchPhrases(industryCategory, intake.city)]) {
    if (out.some((x) => x.toLowerCase() === p.toLowerCase())) continue;
    out.push(p);
    if (out.length >= plan.searchPhrases) break;
  }
  return out;
}

export async function runLocalGrowthMeasurement(
  input: { intake: LocalGrowthIntake; plan: LocalGrowthPlan; industryCategory?: string | null },
  deps: LocalGrowthMeasureDeps,
): Promise<LocalGrowthMeasurement> {
  const now = deps.now ?? (() => new Date());
  const { intake, plan } = input;
  const phrases = effectivePhrases(intake, plan, input.industryCategory);
  const result: LocalGrowthMeasurement = {
    version: 1,
    measuredAt: now().toISOString(),
    planId: plan.id,
    intake,
    phrases,
    status: 'not_measured',
    reason: null,
    place: null,
    candidates: [],
    rankings: [],
    competitors: [],
    site: null,
    apiCalls: 0,
  };

  if (deps.places) {
    try {
      const found = await deps.places.searchText(`${intake.businessName} ${intake.city}`, { pageSize: 5 });
      result.apiCalls += 1;
      const best = found
        .map((c) => ({ c, score: placeMatchScore(c, intake.businessName, intake.siteUrl) }))
        .filter((x) => x.score > 0)
        .sort((x, y) => y.score - x.score)[0];
      if (best) {
        result.place = await deps.places.getPlace(best.c.id);
        result.apiCalls += 1;
      } else {
        result.candidates = found.slice(0, 3).map((c) => ({ name: c.name, address: c.address }));
      }

      for (const [i, phrase] of phrases.entries()) {
        const list = await deps.places.searchText(phrase, { pageSize: 20 });
        result.apiCalls += 1;
        const idx = result.place ? list.findIndex((p) => p.id === result.place!.id) : -1;
        const leader = list.find((p) => p.id !== result.place?.id) ?? null;
        result.rankings.push({
          phrase,
          position: idx >= 0 ? idx + 1 : null,
          resultsChecked: list.length,
          leader: leader ? { name: leader.name, rating: leader.rating, reviewCount: leader.reviewCount } : null,
        });
        if (i === 0 && plan.competitors > 0) {
          result.competitors = list
            .map((p, pos) => ({ p, pos }))
            .filter(({ p }) => p.id !== result.place?.id)
            .slice(0, plan.competitors)
            .map(({ p, pos }) => ({
              name: p.name,
              position: pos + 1,
              rating: p.rating,
              reviewCount: p.reviewCount,
              hasWebsite: Boolean(p.websiteUri),
            }));
        }
      }
      result.status = 'measured';
    } catch (err) {
      result.reason =
        err instanceof GooglePlacesError ? err.message : `places_error: ${err instanceof Error ? err.message : String(err)}`;
    }
  } else {
    result.reason = 'places_not_configured';
  }

  const siteUrl = intake.siteUrl ?? result.place?.websiteUri ?? null;
  if (siteUrl) {
    result.site = await checkLocalSiteSignals({
      url: siteUrl,
      city: intake.city,
      profilePhone: result.place?.phone,
      profileAddress: result.place?.address,
      fetcher: deps.fetcher,
    }).catch((err: unknown) => ({
      url: siteUrl,
      reachable: false,
      error: err instanceof Error ? err.message : String(err),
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
    }));
  }
  return result;
}

/**
 * QA retries re-run the handler; a successful measurement is cached next to the order's artifacts
 * so Google is called once per paid month. Failed measurements are retried.
 */
export async function getOrRunLocalGrowthMeasurement(
  input: { intake: LocalGrowthIntake; plan: LocalGrowthPlan; industryCategory?: string | null },
  cacheFile: string,
  deps: LocalGrowthMeasureDeps,
): Promise<{ measurement: LocalGrowthMeasurement; cached: boolean }> {
  try {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as LocalGrowthMeasurement;
    if (cached?.version === 1 && cached.status === 'measured' && cached.planId === input.plan.id) {
      return { measurement: cached, cached: true };
    }
  } catch {
    /* no cache yet */
  }
  const measurement = await runLocalGrowthMeasurement(input, deps);
  if (measurement.status === 'measured') {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(measurement, null, 2));
  }
  return { measurement, cached: false };
}

/** Compact numbers kept on the job result so next month's pack can compare. */
export type LocalGrowthSnapshot = {
  period: string;
  monthNumber: number;
  measuredAt: string;
  found: boolean;
  rating: number | null;
  reviewCount: number | null;
  photoCount: number | null;
  rankings: Array<{ phrase: string; position: number | null }>;
  competitors: Array<{ name: string; rating: number | null; reviewCount: number }>;
  siteSignals: number | null;
};

export function siteSignalCount(site: LocalSiteSignals | null): number | null {
  if (!site?.reachable) return null;
  return [
    site.localBusinessMarkup,
    site.phoneLink,
    site.phoneMatchesProfile === true,
    site.addressMatchesProfile === true,
    site.cityOnPage,
    site.cityInTitle,
    site.mapLink,
    site.reviewLink,
  ].filter(Boolean).length;
}

export const SITE_SIGNAL_TOTAL = 8;

export function snapshotOf(m: LocalGrowthMeasurement, period: string, monthNumber: number): LocalGrowthSnapshot {
  return {
    period,
    monthNumber,
    measuredAt: m.measuredAt,
    found: Boolean(m.place),
    rating: m.place?.rating ?? null,
    reviewCount: m.place ? m.place.reviewCount : null,
    photoCount: m.place ? m.place.photoCount : null,
    rankings: m.rankings.map((r) => ({ phrase: r.phrase, position: r.position })),
    competitors: m.competitors.map((c) => ({ name: c.name, rating: c.rating, reviewCount: c.reviewCount })),
    siteSignals: siteSignalCount(m.site),
  };
}

/** Client-facing measurement file: no API internals, no review texts. */
export function measurementForDelivery(m: LocalGrowthMeasurement, period: string, monthNumber: number): unknown {
  return {
    period,
    month: monthNumber,
    measuredAt: m.measuredAt,
    business: m.intake.businessName,
    city: m.intake.city,
    googleProfile: m.place
      ? {
          name: m.place.name,
          address: m.place.address,
          rating: m.place.rating,
          reviewCount: m.place.reviewCount,
          phone: m.place.phone,
          website: m.place.websiteUri,
          mapsLink: m.place.mapsUri,
          openingHoursSet: m.place.hasOpeningHours,
          photosReturned: m.place.photoCount,
          newestReviews: m.place.reviews.map((r) => ({ rating: r.rating, when: r.relativeTime })),
        }
      : { found: false, possibleMatches: m.candidates },
    mapsPositions: m.rankings,
    competitors: m.competitors,
    website: m.site
      ? {
          url: m.site.url,
          reachable: m.site.reachable,
          pagesChecked: m.site.pagesChecked,
          localBusinessMarkup: m.site.localBusinessMarkup,
          structuredDataTypes: m.site.structuredDataTypes,
          phoneLink: m.site.phoneLink,
          phoneMatchesProfile: m.site.phoneMatchesProfile,
          cityOnPage: m.site.cityOnPage,
          cityInTitle: m.site.cityInTitle,
          mapLink: m.site.mapLink,
          reviewLink: m.site.reviewLink,
          addressMatchesProfile: m.site.addressMatchesProfile,
        }
      : null,
  };
}
