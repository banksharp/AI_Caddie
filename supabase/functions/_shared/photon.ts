// Photon (OpenStreetMap search by komoot) name search, filtered to leisure=golf_course.
// Matches partial names and takes a location bias, which Nominatim's free-text search does not.
// Public instance, fair use: the app only calls course-search on submit, and results are cached
// in `courses`. https://photon.komoot.io/

import { USER_AGENT } from './overpass.ts';

export interface PhotonFeature {
  properties?: {
    osm_type?: string; // 'N' | 'W' | 'R'
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    city?: string;
    state?: string;
    countrycode?: string;
    extent?: number[]; // west, north, east, south
  };
  geometry?: { coordinates?: number[] }; // lng, lat
}

const PHOTON_URL = 'https://photon.komoot.io/api/';

/** Searches golf courses by name, nearest first when `near` is given. */
export async function searchGolfCourses(
  q: string,
  opts: { near?: { lat: number; lng: number }; fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<PhotonFeature[]> {
  const params = new URLSearchParams({ q, osm_tag: 'leisure:golf_course', limit: '15', lang: 'en' });
  if (opts.near) {
    params.set('lat', opts.near.lat.toFixed(2));
    params.set('lon', opts.near.lng.toFixed(2));
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 10_000);
  try {
    const res = await (opts.fetch ?? fetch)(`${PHOTON_URL}?${params}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`Photon HTTP ${res.status}`);
    }
    const body = await res.json() as { features?: PhotonFeature[] };
    return (Array.isArray(body?.features) ? body.features : []).filter(isGolfCourse);
  } finally {
    clearTimeout(timer);
  }
}

export function isGolfCourse(f: PhotonFeature): boolean {
  return f.properties?.osm_key === 'leisure' && f.properties?.osm_value === 'golf_course';
}
