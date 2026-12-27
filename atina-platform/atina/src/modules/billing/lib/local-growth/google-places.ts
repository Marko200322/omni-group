/**
 * Minimal Google Places API (New) client: Text Search and Place Details with field masks.
 * Key: GOOGLE_PLACES_API_KEY. GOOGLE_PLACES_API_BASE_URL overrides the endpoint (tests, local mocks).
 */

export type PlaceSearchResult = {
  id: string;
  name: string;
  address: string | null;
  rating: number | null;
  reviewCount: number;
  websiteUri: string | null;
  mapsUri: string | null;
  primaryType: string | null;
};

export type PlaceReview = {
  rating: number;
  /** Google's relative label, e.g. "2 weeks ago". */
  relativeTime: string | null;
  publishTime: string | null;
  authorFirstName: string | null;
  /** True when the review has text (the text itself is not kept: it may be in any language). */
  hasText: boolean;
  languageCode: string | null;
};

export type PlaceDetails = PlaceSearchResult & {
  phone: string | null;
  businessStatus: string | null;
  hasOpeningHours: boolean;
  photoCount: number;
  hasDescription: boolean;
  reviews: PlaceReview[];
};

export type PlacesClient = {
  searchText(query: string, opts?: { pageSize?: number }): Promise<PlaceSearchResult[]>;
  getPlace(placeId: string): Promise<PlaceDetails>;
};

export class GooglePlacesError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const DEFAULT_BASE_URL = 'https://places.googleapis.com/v1';
const TIMEOUT_MS = 15_000;

const SEARCH_FIELDS = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.rating',
  'places.userRatingCount',
  'places.websiteUri',
  'places.googleMapsUri',
  'places.primaryTypeDisplayName',
].join(',');

const DETAIL_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'rating',
  'userRatingCount',
  'websiteUri',
  'googleMapsUri',
  'primaryTypeDisplayName',
  'nationalPhoneNumber',
  'businessStatus',
  'regularOpeningHours',
  'photos',
  'editorialSummary',
  'reviews',
].join(',');

export function isGooglePlacesConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GOOGLE_PLACES_API_KEY?.trim());
}

type RawText = { text?: string; languageCode?: string } | undefined;
type RawPlace = {
  id?: string;
  displayName?: RawText;
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  websiteUri?: string;
  googleMapsUri?: string;
  primaryTypeDisplayName?: RawText;
  nationalPhoneNumber?: string;
  businessStatus?: string;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  photos?: unknown[];
  editorialSummary?: RawText;
  reviews?: Array<{
    rating?: number;
    relativePublishTimeDescription?: string;
    publishTime?: string;
    text?: RawText;
    originalText?: RawText;
    authorAttribution?: { displayName?: string };
  }>;
};

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function firstName(display: string | undefined): string | null {
  const first = str(display)?.split(/\s+/)[0] ?? null;
  return first ? first.slice(0, 40) : null;
}

export function parseSearchPlace(raw: RawPlace): PlaceSearchResult | null {
  const id = str(raw.id);
  const name = str(raw.displayName?.text);
  if (!id || !name) return null;
  return {
    id,
    name,
    address: str(raw.formattedAddress),
    rating: num(raw.rating),
    reviewCount: num(raw.userRatingCount) ?? 0,
    websiteUri: str(raw.websiteUri),
    mapsUri: str(raw.googleMapsUri),
    primaryType: str(raw.primaryTypeDisplayName?.text),
  };
}

export function parsePlaceDetails(raw: RawPlace): PlaceDetails {
  const base = parseSearchPlace(raw);
  if (!base) throw new GooglePlacesError('Place details response has no id or name');
  return {
    ...base,
    phone: str(raw.nationalPhoneNumber),
    businessStatus: str(raw.businessStatus),
    hasOpeningHours: (raw.regularOpeningHours?.weekdayDescriptions?.length ?? 0) > 0,
    photoCount: Array.isArray(raw.photos) ? raw.photos.length : 0,
    hasDescription: Boolean(str(raw.editorialSummary?.text)),
    reviews: (raw.reviews ?? [])
      .map((r) => ({
        rating: Math.max(1, Math.min(5, Math.round(num(r.rating) ?? 0))),
        relativeTime: str(r.relativePublishTimeDescription),
        publishTime: str(r.publishTime),
        authorFirstName: firstName(r.authorAttribution?.displayName),
        hasText: Boolean(str(r.originalText?.text) ?? str(r.text?.text)),
        languageCode: str(r.originalText?.languageCode) ?? str(r.text?.languageCode),
      }))
      .filter((r) => r.rating >= 1),
  };
}

export function createGooglePlacesClient(opts: {
  apiKey: string;
  baseUrl?: string;
  languageCode?: string;
  fetchImpl?: typeof fetch;
}): PlacesClient {
  const baseUrl = (opts.baseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const doFetch = opts.fetchImpl ?? fetch;
  const languageCode = opts.languageCode ?? 'en';

  async function call(url: string, init: RequestInit, fieldMask: string): Promise<unknown> {
    let res: Response;
    try {
      res = await doFetch(url, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': opts.apiKey,
          'X-Goog-FieldMask': fieldMask,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new GooglePlacesError(`Places request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const msg = /"message"\s*:\s*"([^"]{1,200})"/.exec(body)?.[1] ?? res.statusText;
      throw new GooglePlacesError(`Places API ${res.status}: ${msg}`, res.status);
    }
    return res.json();
  }

  return {
    async searchText(query, searchOpts) {
      const body = await call(
        `${baseUrl}/places:searchText`,
        {
          method: 'POST',
          body: JSON.stringify({ textQuery: query, pageSize: searchOpts?.pageSize ?? 20, languageCode }),
        },
        SEARCH_FIELDS,
      );
      const places = (body as { places?: RawPlace[] })?.places ?? [];
      return places.map(parseSearchPlace).filter((p): p is PlaceSearchResult => p != null);
    },
    async getPlace(placeId) {
      const body = await call(
        `${baseUrl}/places/${encodeURIComponent(placeId)}?languageCode=${encodeURIComponent(languageCode)}`,
        { method: 'GET' },
        DETAIL_FIELDS,
      );
      return parsePlaceDetails(body as RawPlace);
    },
  };
}

export function placesClientFromEnv(env: NodeJS.ProcessEnv = process.env): PlacesClient | null {
  const apiKey = env.GOOGLE_PLACES_API_KEY?.trim();
  if (!apiKey) return null;
  return createGooglePlacesClient({ apiKey, baseUrl: env.GOOGLE_PLACES_API_BASE_URL });
}

/** Google's public "write a review" link for a place id. */
export function googleReviewLink(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
}
