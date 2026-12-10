// Geoapify (keyed, OpenStreetMap-based): name search and town lookups for courses.
// The free public Photon and Nominatim servers refuse Supabase's shared server IPs (HTTP 403,
// production 2026-12-09); Geoapify is keyed, so it serves them. Free plan: 3,000 credits a day,
// commercial use with a "Powered by Geoapify" link (CoursePicker). https://www.geoapify.com/
//
// Name search is two steps, because neither endpoint does it alone (checked against the live API):
// - /v1/geocode/search finds a name anywhere, but returns bus stops and restaurants too, and no OSM ids;
// - /v2/places filters to sport.golf_course and returns OSM ids, but only around a location.
// So: geocode the name, then list golf courses within 3 km of each distinct spot (at most 3).

import { haversineMeters } from './geo.ts';
import { USER_AGENT } from './overpass.ts';

export interface GeoapifyProperties {
  name?: string;
  lat?: number;
  lon?: number;
  city?: string;
  town?: string;
  village?: string;
  hamlet?: string;
  county?: string;
  state?: string;
  state_code?: string;
  country_code?: string;
  datasource?: { raw?: { osm_type?: string; osm_id?: number; name?: string } };
}

export interface GeoapifyFeature {
  properties?: GeoapifyProperties;
}

interface FetchOpts {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const API = 'https://api.geoapify.com';
const SPOTS = 3;
const SAME_SPOT_M = 2000;
const AROUND_SPOT_M = 3000;

/** The GEOAPIFY_API_KEY secret, or null when it isn't set. */
export function geoapifyKey(): string | null {
  return Deno.env.get('GEOAPIFY_API_KEY') || null;
}

async function getJson(path: string, params: Record<string, string>, key: string, opts: FetchOpts): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 10_000);
  try {
    const query = new URLSearchParams({ ...params, apiKey: key });
    const res = await (opts.fetch ?? fetch)(`${API}${path}?${query}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`Geoapify HTTP ${res.status}`); // never the URL: it holds the key
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Golf courses (Places features) for a course name, optionally biased toward `near`. */
export async function searchGolfCourses(
  query: string,
  key: string,
  opts: FetchOpts & { near?: { lat: number; lng: number } } = {},
): Promise<GeoapifyFeature[]> {
  const params: Record<string, string> = {
    // "golf" helps a bare name ("st andrews") but misleads when the query already names a course.
    text: /\b(golf|course|club|links)\b/i.test(query) ? query : `${query} golf`,
    limit: String(SPOTS),
    format: 'json',
  };
  if (opts.near) params.bias = `proximity:${opts.near.lng},${opts.near.lat}`;
  const geo = await getJson('/v1/geocode/search', params, key, opts);
  const spots: [number, number][] = [];
  for (const r of (geo.results as { lat?: unknown; lon?: unknown }[] | undefined) ?? []) {
    if (typeof r.lat !== 'number' || typeof r.lon !== 'number') continue;
    const spot: [number, number] = [r.lat, r.lon];
    if (spots.some((s) => haversineMeters(s, spot) < SAME_SPOT_M)) continue;
    spots.push(spot);
    if (spots.length === SPOTS) break;
  }
  const features: GeoapifyFeature[] = [];
  for (const [lat, lon] of spots) {
    const places = await getJson('/v2/places', {
      categories: 'sport.golf_course',
      filter: `circle:${lon},${lat},${AROUND_SPOT_M}`,
      bias: `proximity:${lon},${lat}`,
      limit: '10',
    }, key, opts);
    features.push(...((places.features as GeoapifyFeature[] | undefined) ?? []));
  }
  return features;
}

/** Golf courses (Places features) within `radiusM` of a point, nearest first. */
export async function golfCoursesNear(
  lat: number,
  lng: number,
  radiusM: number,
  key: string,
  opts: FetchOpts = {},
): Promise<GeoapifyFeature[]> {
  const places = await getJson('/v2/places', {
    categories: 'sport.golf_course',
    filter: `circle:${lng},${lat},${Math.round(radiusM)}`,
    bias: `proximity:${lng},${lat}`,
    limit: '200',
  }, key, opts);
  return (places.features as GeoapifyFeature[] | undefined) ?? [];
}

/** The address properties at a point (town level), or null when there is none. */
export async function reverseAddress(lat: number, lng: number, key: string, opts: FetchOpts = {}): Promise<GeoapifyProperties | null> {
  const body = await getJson('/v1/geocode/reverse', { lat: lat.toFixed(5), lon: lng.toFixed(5), format: 'json' }, key, opts);
  return (body.results as GeoapifyProperties[] | undefined)?.[0] ?? null;
}
