// Nominatim (OpenStreetMap geocoder): name search (fallback for Photon, see photon.ts) and
// reverse lookup of a course's town (coursePlaces.ts paces those at one a second).
// Usage policy: max 1 request/second, a real User-Agent, and no search-as-you-type —
// the app only calls course-search on submit, and results are cached in `courses`.
// https://operations.osmfoundation.org/policies/nominatim/

import { USER_AGENT } from './overpass.ts';

export interface NominatimResult {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  category?: string;
  class?: string;
  type?: string;
  name?: string;
  display_name?: string;
  boundingbox?: [string, string, string, string]; // south, north, west, east
  address?: Record<string, string>;
}

/**
 * The public Nominatim server, or LocationIQ (hosted Nominatim, same API) when the
 * LOCATIONIQ_API_KEY secret is set. The public server refuses Supabase's shared server IPs
 * (HTTP 403, seen in production 2026-12-09); LocationIQ is keyed, so it serves them.
 * LocationIQ's free plan needs a "Search by LocationIQ.com" link in the app (CoursePicker).
 */
function geocoder(path: 'search' | 'reverse'): { name: string; url: string; params: Record<string, string> } {
  const key = Deno.env.get('LOCATIONIQ_API_KEY');
  return key
    ? { name: 'LocationIQ', url: `https://us1.locationiq.com/v1/${path}`, params: { key, format: 'json' } }
    : { name: 'Nominatim', url: `https://nominatim.openstreetmap.org/${path}`, params: { format: 'jsonv2' } };
}

/** Searches golf courses by name. Returns only leisure=golf_course results. */
export async function searchByName(
  q: string,
  opts: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<NominatimResult[]> {
  // "<name> golf course" finds courses that a bare "<name> golf" misses (checked against the live API).
  const api = geocoder('search');
  const params = new URLSearchParams({
    ...api.params,
    q: /\bgolf\b/i.test(q) ? q : `${q} golf course`,
    limit: '10',
    addressdetails: '1',
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
  try {
    const res = await (opts.fetch ?? fetch)(`${api.url}?${params}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`${api.name} HTTP ${res.status}`);
    }
    const results = await res.json() as NominatimResult[];
    return (Array.isArray(results) ? results : []).filter(isGolfCourse);
  } finally {
    clearTimeout(timer);
  }
}

/** The address (town level) at a point, or null when Nominatim has none. */
export async function reverseAddress(
  lat: number,
  lng: number,
  opts: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<Record<string, string> | null> {
  const api = geocoder('reverse');
  const params = new URLSearchParams({
    ...api.params,
    lat: lat.toFixed(5),
    lon: lng.toFixed(5),
    zoom: '10', // city/town level
    addressdetails: '1',
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
  try {
    const res = await (opts.fetch ?? fetch)(`${api.url}?${params}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`${api.name} HTTP ${res.status}`);
    }
    const body = await res.json() as { address?: Record<string, string> };
    return body.address ?? null;
  } finally {
    clearTimeout(timer);
  }
}

export function isGolfCourse(r: NominatimResult): boolean {
  const cat = r.category ?? r.class;
  return cat === 'leisure' && r.type === 'golf_course';
}
