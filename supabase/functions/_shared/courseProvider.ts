// Course data source abstraction. OpenStreetMap today; a paid provider can implement the same
// interface later (rows would use source = 'provider').

import type { LatLng } from './geo.ts';
import { type NominatimResult, reverseAddress, searchByName as nominatimSearch } from './nominatim.ts';
import {
  type GeoapifyFeature,
  geoapifyKey,
  golfCoursesNear as geoapifyNear,
  type GeoapifyProperties,
  reverseAddress as geoapifyReverse,
  searchGolfCourses as geoapifySearch,
} from './geoapify.ts';
import { boundaryFromElement, parseGolfFeatures, type ParsedCourse } from './osmGolf.ts';
import { type OverpassElement, OverpassError, overpassQuery } from './overpass.ts';
import { type PhotonFeature, searchGolfCourses as photonSearch } from './photon.ts';

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors';

/** Course metadata as stored in `courses` (insert/upsert shape). */
export interface CourseSummary {
  source: 'osm' | 'provider';
  osm_type: 'node' | 'way' | 'relation';
  osm_id: number;
  name: string;
  city: string | null;
  region: string | null;
  country: string | null;
  center_lat: number;
  center_lng: number;
  bbox_south: number | null;
  bbox_west: number | null;
  bbox_north: number | null;
  bbox_east: number | null;
}

export interface CourseRef {
  osm_type: string | null;
  osm_id: number | null;
  center_lat: number;
  center_lng: number;
  bbox_south: number | null;
  bbox_west: number | null;
  bbox_north: number | null;
  bbox_east: number | null;
}

export interface CourseGeometry extends ParsedCourse {
  boundary: LatLng[][] | null;
}

/** Where a course is, for labels like "San Diego, CA". */
export interface Place {
  city: string | null;
  region: string | null;
  country: string | null;
}

export interface CourseProvider {
  searchNearby(lat: number, lng: number, radiusM: number): Promise<CourseSummary[]>;
  /** The town and region at a point (fills in courses whose map data has no address). */
  placeAt(lat: number, lng: number): Promise<Place | null>;
  searchByName(query: string, near?: { lat: number; lng: number }): Promise<CourseSummary[]>;
  fetchCourseGeometry(course: CourseRef): Promise<CourseGeometry>;
}

const DEFAULT_NAME = 'Golf course';
const BBOX_PAD_M = 150;
const NO_BBOX_RADIUS_M = 1200;
/** Course map queries are big: busy public servers queue them, so allow longer than searches (the fetch claim lasts 2 minutes). */
const GEOMETRY_TIMEOUTS = { timeoutMs: 45_000, budgetMs: 100_000 };

const fin = (n: number) => n.toFixed(6);
const clean = (s: string | undefined | null) => {
  const t = (s ?? '').trim();
  return t ? t.slice(0, 200) : null;
};

/** Overpass `out tags bb` / `out` elements -> course summaries. Pure; exported for tests. */
export function elementsToSummaries(elements: OverpassElement[]): CourseSummary[] {
  const areas: CourseSummary[] = [];
  const nodes: CourseSummary[] = [];
  for (const el of elements) {
    const tags = el.tags ?? {};
    if (tags.leisure !== 'golf_course') continue;
    let center: LatLng | null = null;
    let bbox: [number, number, number, number] | null = null;
    if (el.bounds) {
      const b = el.bounds;
      bbox = [b.minlat, b.minlon, b.maxlat, b.maxlon];
      center = [(b.minlat + b.maxlat) / 2, (b.minlon + b.maxlon) / 2];
    } else if (typeof el.lat === 'number' && typeof el.lon === 'number') {
      center = [el.lat, el.lon];
    } else if (el.center) {
      center = [el.center.lat, el.center.lon];
    }
    if (!center) continue;
    const summary: CourseSummary = {
      source: 'osm',
      osm_type: el.type,
      osm_id: el.id,
      name: clean(tags.name) ?? DEFAULT_NAME,
      city: clean(tags['addr:city']),
      region: clean(tags['addr:state']),
      country: clean(tags['addr:country']),
      center_lat: center[0],
      center_lng: center[1],
      bbox_south: bbox?.[0] ?? null,
      bbox_west: bbox?.[1] ?? null,
      bbox_north: bbox?.[2] ?? null,
      bbox_east: bbox?.[3] ?? null,
    };
    (el.type === 'node' ? nodes : areas).push(summary);
  }
  // A course is sometimes mapped as both a node and an area: drop nodes inside an area's bbox.
  const keptNodes = nodes.filter((n) =>
    !areas.some((a) =>
      a.bbox_south !== null && n.center_lat >= a.bbox_south && n.center_lat <= a.bbox_north! &&
      n.center_lng >= a.bbox_west! && n.center_lng <= a.bbox_east!
    )
  );
  return [...areas, ...keptNodes];
}

const US_LIKE = new Set(['us', 'ca', 'au']);

/** Nominatim address -> place. US/Canada/Australia regions use the short state code (CA, ON, NSW). */
export function addressToPlace(a: Record<string, string>): Place {
  const cc = (a.country_code ?? '').toLowerCase();
  const iso = a['ISO3166-2-lvl4'];
  const region = US_LIKE.has(cc) && iso?.includes('-') ? iso.split('-')[1] : (a.state ?? null);
  return {
    city: clean(a.city ?? a.town ?? a.village ?? a.hamlet ?? a.suburb ?? a.county),
    region: clean(region),
    country: cc ? cc.toUpperCase() : null,
  };
}

/** Nominatim result -> course summary. Pure; exported for tests. */
export function nominatimToSummary(r: NominatimResult): CourseSummary | null {
  const type = r.osm_type;
  if (type !== 'node' && type !== 'way' && type !== 'relation') return null;
  const lat = Number(r.lat), lng = Number(r.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || typeof r.osm_id !== 'number') return null;
  const bb = (r.boundingbox ?? []).map(Number);
  const hasBox = bb.length === 4 && bb.every(Number.isFinite);
  const a = r.address ?? {};
  return {
    source: 'osm',
    osm_type: type,
    osm_id: r.osm_id,
    name: clean(r.name) ?? clean(a.golf_course) ?? clean(a.leisure) ?? DEFAULT_NAME,
    ...addressToPlace(a),
    center_lat: hasBox ? (bb[0] + bb[1]) / 2 : lat,
    center_lng: hasBox ? (bb[2] + bb[3]) / 2 : lng,
    bbox_south: hasBox ? bb[0] : null,
    bbox_north: hasBox ? bb[1] : null,
    bbox_west: hasBox ? bb[2] : null,
    bbox_east: hasBox ? bb[3] : null,
  };
}

const OSM_TYPES = { N: 'node', W: 'way', R: 'relation' } as const;
const GEOAPIFY_OSM_TYPES = { n: 'node', w: 'way', r: 'relation' } as const;

/** Geoapify address properties -> place (same rules as addressToPlace). */
export function geoapifyPlace(p: GeoapifyProperties): Place {
  const cc = (p.country_code ?? '').toLowerCase();
  return {
    city: clean(p.city ?? p.town ?? p.village ?? p.hamlet ?? p.county),
    region: clean(US_LIKE.has(cc) && p.state_code ? p.state_code : p.state),
    country: cc ? cc.toUpperCase() : null,
  };
}

/** Geoapify Places feature -> course summary, or null without OSM ids or coordinates. Pure; exported for tests. */
export function geoapifyToSummary(f: GeoapifyFeature): CourseSummary | null {
  const p = f.properties ?? {};
  const raw = p.datasource?.raw ?? {};
  const type = GEOAPIFY_OSM_TYPES[raw.osm_type as keyof typeof GEOAPIFY_OSM_TYPES];
  if (!type || typeof raw.osm_id !== 'number' || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return null;
  return {
    source: 'osm',
    osm_type: type,
    osm_id: raw.osm_id,
    name: clean(p.name) ?? clean(raw.name) ?? DEFAULT_NAME,
    ...geoapifyPlace(p),
    center_lat: p.lat as number,
    center_lng: p.lon as number,
    bbox_south: null,
    bbox_west: null,
    bbox_north: null,
    bbox_east: null,
  };
}

const NAME_FILLER = new Set(['golf', 'course', 'courses', 'club', 'links', 'country', 'the', 'gc', 'cc']);

/** Courses whose names contain every distinctive word of the query come first (stable), duplicates dropped. */
function matchingFirst(query: string, courses: CourseSummary[]): CourseSummary[] {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !NAME_FILLER.has(w));
  const unique = [...new Map(courses.map((c) => [`${c.osm_type}/${c.osm_id}`, c])).values()];
  const matches = (c: CourseSummary) => words.every((w) => c.name.toLowerCase().includes(w));
  return [...unique.filter(matches), ...unique.filter((c) => !matches(c))];
}

/** Photon feature -> course summary. Pure; exported for tests. */
export function photonToSummary(f: PhotonFeature): CourseSummary | null {
  const p = f.properties ?? {};
  const type = OSM_TYPES[p.osm_type as keyof typeof OSM_TYPES];
  const [lng, lat] = f.geometry?.coordinates ?? [];
  if (!type || typeof p.osm_id !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const ext = p.extent ?? [];
  const hasBox = ext.length === 4 && ext.every(Number.isFinite);
  const [west, north, east, south] = ext;
  return {
    source: 'osm',
    osm_type: type,
    osm_id: p.osm_id,
    name: clean(p.name) ?? DEFAULT_NAME,
    city: clean(p.city),
    region: clean(p.state),
    country: clean(p.countrycode)?.toUpperCase() ?? null,
    center_lat: hasBox ? (south + north) / 2 : lat,
    center_lng: hasBox ? (west + east) / 2 : lng,
    bbox_south: hasBox ? south : null,
    bbox_west: hasBox ? west : null,
    bbox_north: hasBox ? north : null,
    bbox_east: hasBox ? east : null,
  };
}

function nearbyQuery(lat: number, lng: number, radiusM: number): string {
  const around = `(around:${Math.round(radiusM)},${fin(lat)},${fin(lng)})`;
  const sel = `["leisure"="golf_course"]`;
  // Nodes printed with coordinates; ways/relations print tags + bounds only (small response).
  return `[out:json][timeout:25];node${sel}${around};out;` +
    `(way${sel}${around};relation${sel}${around};);out tags bb;`;
}

/** Overpass query for one course's golf features (boundary element + features in its padded bbox). */
export function geometryQuery(course: CourseRef): string {
  const parts: string[] = [];
  if ((course.osm_type === 'way' || course.osm_type === 'relation') && course.osm_id) {
    parts.push(`${course.osm_type}(${course.osm_id});`);
  }
  let area: string;
  if (course.bbox_south !== null && course.bbox_west !== null && course.bbox_north !== null && course.bbox_east !== null) {
    const dLat = BBOX_PAD_M / 111_320;
    const dLng = BBOX_PAD_M / (111_320 * Math.max(0.01, Math.cos((course.center_lat * Math.PI) / 180)));
    area = `(${fin(course.bbox_south - dLat)},${fin(course.bbox_west - dLng)},${fin(course.bbox_north + dLat)},${fin(course.bbox_east + dLng)})`;
  } else {
    area = `(around:${NO_BBOX_RADIUS_M},${fin(course.center_lat)},${fin(course.center_lng)})`;
  }
  parts.push(
    `way["golf"~"^(hole|green|tee|fairway|bunker|water_hazard|lateral_water_hazard|out_of_bounds)$"]${area};`,
    `relation["golf"~"^(green|tee|fairway|bunker|water_hazard|lateral_water_hazard)$"]${area};`,
    `node["golf"="pin"]${area};`,
    `node["golf"="tee"]${area};`,
    `way["natural"="water"]${area};`,
    `relation["natural"="water"]${area};`,
  );
  return `[out:json][timeout:25];(${parts.join('')});out geom qt;`;
}

export class OsmProvider implements CourseProvider {
  /** Geoapify Places when GEOAPIFY_API_KEY is set (public Overpass is often too busy), else Overpass. */
  async searchNearby(lat: number, lng: number, radiusM: number): Promise<CourseSummary[]> {
    const key = geoapifyKey();
    if (key) {
      try {
        const hits = (await geoapifyNear(lat, lng, radiusM, key))
          .map(geoapifyToSummary).filter((s): s is CourseSummary => s !== null);
        if (hits.length) return hits;
      } catch (err) {
        console.error('geoapify nearby failed:', (err as Error).message);
      }
    }
    return elementsToSummaries(await overpassQuery(nearbyQuery(lat, lng, radiusM)));
  }

  /**
   * Geoapify when GEOAPIFY_API_KEY is set (the public servers below refuse Supabase's IPs), then
   * Photon (partial names, biased toward `near`), then Nominatim when Photon fails or finds nothing. Overpass is not used here: a name regex over a region times out on the public servers.
   */
  async searchByName(query: string, near?: { lat: number; lng: number }): Promise<CourseSummary[]> {
    const key = geoapifyKey();
    if (key) {
      try {
        const hits = (await geoapifySearch(query, key, { near }))
          .map(geoapifyToSummary).filter((s): s is CourseSummary => s !== null);
        if (hits.length) return matchingFirst(query, hits);
      } catch (err) {
        console.error('geoapify search failed:', (err as Error).message);
      }
    }
    try {
      const hits = (await photonSearch(query, { near }))
        .map(photonToSummary).filter((s): s is CourseSummary => s !== null);
      if (hits.length) return hits;
    } catch (err) {
      console.error('photon search failed:', (err as Error).message);
    }
    const results = await nominatimSearch(query);
    return results.map(nominatimToSummary).filter((s): s is CourseSummary => s !== null);
  }

  async placeAt(lat: number, lng: number): Promise<Place | null> {
    const key = geoapifyKey();
    if (key) {
      const props = await geoapifyReverse(lat, lng, key);
      return props ? geoapifyPlace(props) : null;
    }
    const address = await reverseAddress(lat, lng);
    return address ? addressToPlace(address) : null;
  }

  async fetchCourseGeometry(course: CourseRef): Promise<CourseGeometry> {
    const elements = await overpassQuery(geometryQuery(course), GEOMETRY_TIMEOUTS);
    let boundary: LatLng[][] | null = null;
    let boundaryId: string | undefined;
    if ((course.osm_type === 'way' || course.osm_type === 'relation') && course.osm_id) {
      const el = elements.find((e) => e.type === course.osm_type && e.id === course.osm_id);
      // The query asks for this element by id, so a real answer includes it. Without it the
      // server answered badly (busy Overpass can return nothing): fail so it's retried, rather
      // than saving "no hole data" for 30 days.
      if (!el) throw new OverpassError('Overpass reply is missing the course', 200, true);
      boundary = boundaryFromElement(el);
      boundaryId = `${course.osm_type === 'way' ? 'w' : 'r'}${course.osm_id}`;
    }
    return { ...parseGolfFeatures(elements, boundary, boundaryId), boundary };
  }
}

export function getCourseProvider(): CourseProvider {
  return new OsmProvider();
}
