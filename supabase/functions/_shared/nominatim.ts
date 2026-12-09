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

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';

/** Searches golf courses by name. Returns only leisure=golf_course results. */
export async function searchByName(
  q: string,
  opts: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<NominatimResult[]> {
  // "<name> golf course" finds courses that a bare "<name> golf" misses (checked against the live API).
  const params = new URLSearchParams({
    q: /\bgolf\b/i.test(q) ? q : `${q} golf course`,
    format: 'jsonv2',
    limit: '10',
    addressdetails: '1',
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
  try {
    const res = await (opts.fetch ?? fetch)(`${NOMINATIM_URL}?${params}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`Nominatim HTTP ${res.status}`);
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
  const params = new URLSearchParams({
    lat: lat.toFixed(5),
    lon: lng.toFixed(5),
    zoom: '10', // city/town level
    format: 'jsonv2',
    addressdetails: '1',
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
  try {
    const res = await (opts.fetch ?? fetch)(`${REVERSE_URL}?${params}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`Nominatim HTTP ${res.status}`);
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
