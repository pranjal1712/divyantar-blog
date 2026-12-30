import type {Request, Response} from 'express';
import {searchSeededIndianCities} from '../data/indianCities.ts';
import type {BirthPlace} from '../src/types/divtara.ts';

const NOMINATIM_ORIGIN = 'https://nominatim.openstreetmap.org';
const NOMINATIM_PATH = '/search';
const GOOGLE_PLACES_ORIGIN = 'https://places.googleapis.com';
const GOOGLE_PLACES_SEARCH_PATH = '/v1/places:searchText';
const MIN_NOMINATIM_INTERVAL_MS = 1000;

export interface RateLimiterDeps {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  minIntervalMs?: number;
}

/**
 * Serializes outgoing Nominatim requests so no more than 1 request per second
 * is ever dispatched across concurrent callers.
 */
export class NominatimRateLimiter {
  private lastCallAt = 0;
  private queue: Promise<void> = Promise.resolve();
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly minIntervalMs: number;

  constructor(deps: RateLimiterDeps = {}) {
    this.now = deps.now ?? (() => Date.now());
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.minIntervalMs = deps.minIntervalMs ?? MIN_NOMINATIM_INTERVAL_MS;
  }

  schedule<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const current = this.now();
      const elapsed = current - this.lastCallAt;
      if (this.lastCallAt > 0 && elapsed < this.minIntervalMs) {
        await this.sleep(this.minIntervalMs - elapsed);
      }
      this.lastCallAt = this.now();
      return task();
    });

    this.queue = run.then(
      () => undefined,
      () => undefined
    );

    return run;
  }
}

interface NominatimItem {
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    county?: string;
    state_district?: string;
    state?: string;
    country?: string;
  };
}

interface GooglePlaceItem {
  displayName?: {text?: string};
  formattedAddress?: string;
  location?: {latitude?: number; longitude?: number};
  addressComponents?: Array<{longText?: string; types?: string[]}>;
}

export function mapNominatimResults(items: unknown): BirthPlace[] {
  if (!Array.isArray(items)) return [];
  const results: BirthPlace[] = [];

  for (const raw of items as NominatimItem[]) {
    const lat = Number(raw.lat);
    const lng = Number(raw.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;

    const addr = raw.address ?? {};
    const cityCandidate =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.municipality ||
      raw.name ||
      (raw.display_name ? raw.display_name.split(',')[0] : '');

    const city = String(cityCandidate || '').trim().slice(0, 100);
    if (!city) continue;

    const state = String(addr.state || addr.state_district || addr.county || '')
      .trim()
      .slice(0, 100);
    const country = String(addr.country || 'India').trim().slice(0, 60);

    results.push({
      city,
      state,
      country,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      source: 'nominatim',
    });
  }

  return results;
}

export function mapGooglePlacesResults(payload: unknown): BirthPlace[] {
  if (!payload || typeof payload !== 'object') return [];
  const list = (payload as {places?: unknown}).places;
  if (!Array.isArray(list)) return [];

  const results: BirthPlace[] = [];
  for (const item of list as GooglePlaceItem[]) {
    const lat = Number(item.location?.latitude);
    const lng = Number(item.location?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;

    const components = Array.isArray(item.addressComponents) ? item.addressComponents : [];
    const findComponent = (type: string) =>
      components.find((c) => Array.isArray(c.types) && c.types.includes(type))?.longText || '';

    const city = String(
      findComponent('locality') ||
        findComponent('administrative_area_level_2') ||
        item.displayName?.text ||
        (item.formattedAddress ? item.formattedAddress.split(',')[0] : '')
    )
      .trim()
      .slice(0, 100);
    if (!city) continue;

    const state = String(findComponent('administrative_area_level_1') || '').trim().slice(0, 100);
    const country = String(findComponent('country') || 'India').trim().slice(0, 60);

    results.push({
      city,
      state,
      country,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      ...(country.toLowerCase() === 'india' ? {timezone: 'Asia/Kolkata'} : {}),
      source: 'google_places',
    });
  }

  return results;
}

export interface PlacesSearchDeps {
  fetchImpl?: typeof fetch;
  rateLimiter?: NominatimRateLimiter;
  googlePlacesApiKey?: string;
}

const defaultRateLimiter = new NominatimRateLimiter();

/**
 * Birth place lookup with cost control:
 * 1) Always checks the built-in ~500 Indian cities catalog (with lat/lng/timezone) FIRST.
 *    If any built-in city matches, returns immediately with ZERO external API calls.
 * 2) Only if the city is NOT found in the built-in catalog:
 *    - Calls Google Places API (Text Search) if GOOGLE_PLACES_API_KEY is configured.
 *    - Otherwise falls back to rate-limited OpenStreetMap Nominatim.
 */
function rankAndFilterExternalPlaces(places: BirthPlace[], rawQuery: string): BirthPlace[] {
  const q = rawQuery.trim().toLowerCase();
  const isDevanagari = /[\u0900-\u097F]/.test(rawQuery);
  const tokens = q.split(/[\s,]+/).filter((t) => t.length >= 2);

  const filtered = places.filter((p) => {
    const isIndia = p.country.toLowerCase() === 'india';
    // If query is in Devanagari script and fell past our catalog, only accept India/Nepal results
    if (isDevanagari && !isIndia && p.country.toLowerCase() !== 'nepal') {
      return false;
    }
    if (isDevanagari) return true;
    const haystack = `${p.city} ${p.state} ${p.country}`.toLowerCase();
    return tokens.length === 0 || tokens.some((tok) => haystack.includes(tok));
  });

  return filtered.sort((a, b) => {
    const aExact = a.city.toLowerCase() === q ? 0 : a.city.toLowerCase().startsWith(q) ? 1 : 2;
    const bExact = b.city.toLowerCase() === q ? 0 : b.city.toLowerCase().startsWith(q) ? 1 : 2;
    if (aExact !== bExact) return aExact - bExact;
    const aIndia = a.country.toLowerCase() === 'india' ? 0 : 1;
    const bIndia = b.country.toLowerCase() === 'india' ? 0 : 1;
    return aIndia - bIndia;
  });
}

export async function searchPlacesServer(
  rawQuery: string,
  deps: PlacesSearchDeps = {}
): Promise<BirthPlace[]> {
  const query = rawQuery.trim().slice(0, 80);
  if (query.length < 2) return [];

  const seeded: BirthPlace[] = searchSeededIndianCities(query, 8).map((c) => ({
    city: c.name,
    state: c.state,
    country: c.country,
    lat: c.lat,
    lng: c.lng,
    timezone: c.timezone,
    source: 'cities',
  }));

  // First choice: if built-in Indian cities catalog matched, never incur external API cost
  if (seeded.length > 0) {
    return seeded;
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const googleKey =
    deps.googlePlacesApiKey !== undefined
      ? deps.googlePlacesApiKey.trim()
      : (process.env.GOOGLE_PLACES_API_KEY || '').trim();

  if (googleKey) {
    try {
      const target = new URL(GOOGLE_PLACES_SEARCH_PATH, GOOGLE_PLACES_ORIGIN);
      const response = await fetchImpl(target.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleKey,
          'X-Goog-FieldMask':
            'places.displayName,places.formattedAddress,places.location,places.addressComponents',
        },
        body: JSON.stringify({
          textQuery: query,
          pageSize: 6,
          languageCode: 'en',
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        const json = (await response.json()) as unknown;
        const mapped = rankAndFilterExternalPlaces(mapGooglePlacesResults(json), query);
        if (mapped.length > 0) {
          return mapped;
        }
      }
    } catch {
      // Fall through to Nominatim if Google Places errors
    }
  }

  const rateLimiter = deps.rateLimiter ?? defaultRateLimiter;

  try {
    const nominatimResults = await rateLimiter.schedule(async () => {
      const target = new URL(NOMINATIM_PATH, NOMINATIM_ORIGIN);
      target.searchParams.set('format', 'jsonv2');
      target.searchParams.set('addressdetails', '1');
      target.searchParams.set('limit', '6');
      target.searchParams.set('q', query);

      const response = await fetchImpl(target.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'en',
          'User-Agent': 'DivyantarApp/1.0 (contact@divyantar.app)',
        },
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) return [] as BirthPlace[];
      const json = (await response.json()) as unknown;
      return rankAndFilterExternalPlaces(mapNominatimResults(json), query);
    });

    return nominatimResults.slice(0, 8);
  } catch {
    // Do not log birth place query (DPDP privacy); gracefully return empty list
    return [];
  }
}

export function createPlacesSearchHandler(deps: PlacesSearchDeps = {}) {
  return async (req: Request, res: Response): Promise<void> => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 80) : '';
    if (query.length < 2) {
      res.json({places: []});
      return;
    }

    const places = await searchPlacesServer(query, deps);
    res.json({places});
  };
}
