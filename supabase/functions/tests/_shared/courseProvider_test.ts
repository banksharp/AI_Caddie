import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { addressToPlace, elementsToSummaries, geometryQuery, nominatimToSummary, photonToSummary } from '../../_shared/courseProvider.ts';

const round = (n: number) => Math.round(n * 1e6) / 1e6;

Deno.test('elementsToSummaries: bbox center, node coords, unnamed, node-in-area dedupe', () => {
  const s = elementsToSummaries([
    { type: 'way', id: 10, tags: { leisure: 'golf_course', name: 'Alpha', 'addr:city': 'Town', 'addr:state': 'CA', 'addr:country': 'US' }, bounds: { minlat: 1, minlon: 2, maxlat: 3, maxlon: 4 } },
    { type: 'node', id: 11, tags: { leisure: 'golf_course', name: 'Alpha dup' }, lat: 2, lon: 3 },
    { type: 'node', id: 12, tags: { leisure: 'golf_course' }, lat: 10, lon: 20 },
    { type: 'relation', id: 13, tags: { leisure: 'park' }, bounds: { minlat: 0, minlon: 0, maxlat: 1, maxlon: 1 } },
  ]);
  assertEquals(s.map((c) => `${c.osm_type}/${c.osm_id}`), ['way/10', 'node/12']);
  assertEquals(s[0], {
    source: 'osm', osm_type: 'way', osm_id: 10, name: 'Alpha', city: 'Town', region: 'CA', country: 'US',
    center_lat: 2, center_lng: 3, bbox_south: 1, bbox_west: 2, bbox_north: 3, bbox_east: 4,
  });
  assertEquals(s[1].name, 'Golf course');
  assertEquals(s[1].bbox_south, null);
});

Deno.test('nominatimToSummary maps address and bbox', () => {
  const s = nominatimToSummary({
    osm_type: 'relation', osm_id: 5, lat: '32.9', lon: '-117.2', name: 'Torrey Pines Golf Course',
    boundingbox: ['32.8', '33.0', '-117.3', '-117.1'],
    address: { city: 'San Diego', state: 'California', 'ISO3166-2-lvl4': 'US-CA', country_code: 'us' },
  })!;
  assertEquals(s.region, 'CA');
  assertEquals(s.country, 'US');
  assertEquals(s.city, 'San Diego');
  assertEquals([s.bbox_south, s.bbox_north, s.bbox_west, s.bbox_east], [32.8, 33.0, -117.3, -117.1]);
  assertEquals(nominatimToSummary({ osm_type: 'area' }), null);
});

Deno.test('photonToSummary maps type, address and extent', () => {
  const s = photonToSummary({
    properties: {
      osm_type: 'W', osm_id: 35679036, name: 'Torrey Pines South Course', city: 'La Jolla', state: 'CA', countrycode: 'US',
      extent: [-117.3, 33.0, -117.1, 32.8],
    },
    geometry: { coordinates: [-117.2455, 32.8969] },
  })!;
  assertEquals([s.osm_type, s.osm_id, s.name, s.city, s.region, s.country], ['way', 35679036, 'Torrey Pines South Course', 'La Jolla', 'CA', 'US']);
  assertEquals([s.bbox_south, s.bbox_north, s.bbox_west, s.bbox_east], [32.8, 33.0, -117.3, -117.1]);
  assertEquals([s.center_lat, round(s.center_lng)], [32.9, -117.2]);
  const node = photonToSummary({ properties: { osm_type: 'N', osm_id: 2 }, geometry: { coordinates: [-73.44, 40.74] } })!;
  assertEquals([node.osm_type, node.center_lat, node.center_lng, node.bbox_south, node.name], ['node', 40.74, -73.44, null, 'Golf course']);
  assertEquals(photonToSummary({ properties: { osm_type: 'X', osm_id: 3 }, geometry: { coordinates: [0, 0] } }), null);
});

Deno.test('geometryQuery pads the bbox and includes the boundary element', () => {
  const q = geometryQuery({
    osm_type: 'way', osm_id: 77, center_lat: 0, center_lng: 0,
    bbox_south: 0, bbox_west: 0, bbox_north: 0.01, bbox_east: 0.01,
  });
  assert(q.startsWith('[out:json][timeout:25];(way(77);'));
  assert(q.includes('(-0.001347,-0.001347,0.011347,0.011347)'));
  assert(q.endsWith('out geom qt;'));
  const q2 = geometryQuery({
    osm_type: 'node', osm_id: 1, center_lat: 1, center_lng: 2,
    bbox_south: null, bbox_west: null, bbox_north: null, bbox_east: null,
  });
  assert(q2.includes('(around:1200,1.000000,2.000000)'));
  assert(!q2.includes('node(1)'));
});

// ── OsmProvider, through the fake network ──
import { calls as netCalls, json as respond, on, quiet, routes, serve } from '../helpers/fake.ts';
import { getCourseProvider, OsmProvider } from '../../_shared/courseProvider.ts';

Deno.env.set('OVERPASS_ENDPOINTS', 'https://overpass.test/i');
const PHOTON = 'GET https://photon.komoot.io/api/';
const NOMINATIM = 'GET https://nominatim.openstreetmap.org/search';
const photonHit = { properties: { osm_type: 'W', osm_id: 7, osm_key: 'leisure', osm_value: 'golf_course', name: 'Photon Links' }, geometry: { coordinates: [-117.2, 32.9] } };
const nominatimHit = { osm_type: 'way', osm_id: 8, category: 'leisure', type: 'golf_course', name: 'Nominatim Links', lat: '32.9', lon: '-117.2' };
const hosts = () => netCalls.map((c) => new URL(c.path).hostname);

Deno.test('searchByName: Photon hits are returned without asking Nominatim', async () => {
  serve(routes(on(PHOTON, () => respond({ features: [photonHit] }))));
  const r = await new OsmProvider().searchByName('photon', { lat: 32.9, lng: -117.2 });
  assertEquals(r.map((c) => c.name), ['Photon Links']);
  assertEquals(hosts(), ['photon.komoot.io']);
});

Deno.test('searchByName: falls back to Nominatim when Photon finds nothing usable', async () => {
  for (const features of [[], [{ ...photonHit, properties: { ...photonHit.properties, osm_type: 'X' } }]]) {
    serve(routes(on(PHOTON, () => respond({ features })), on(NOMINATIM, () => respond([nominatimHit]))));
    const r = await new OsmProvider().searchByName('links');
    assertEquals(r.map((c) => c.name), ['Nominatim Links']);
    assertEquals(hosts(), ['photon.komoot.io', 'nominatim.openstreetmap.org']);
  }
});

Deno.test('searchByName: falls back to Nominatim when Photon errors, and logs the reason', async () => {
  const logged: unknown[] = [];
  const saved = console.error;
  console.error = (...a: unknown[]) => logged.push(a.join(' '));
  try {
    serve(routes(on(PHOTON, () => respond({}, 502)), on(NOMINATIM, () => respond([nominatimHit]))));
    assertEquals((await new OsmProvider().searchByName('links')).length, 1);
  } finally {
    console.error = saved;
  }
  assertEquals(logged, ['photon search failed: Photon HTTP 502']);
});

Deno.test('searchByName: when both fail, the Nominatim error reaches the caller', async () => {
  serve(routes(on(PHOTON, () => respond({}, 500)), on(NOMINATIM, () => respond({}, 503))));
  await quiet(() => assertRejects(() => new OsmProvider().searchByName('links'), Error, 'Nominatim HTTP 503'));
});

Deno.test('searchNearby: Overpass around query -> summaries', async () => {
  serve(on('POST https://overpass.test/i', () => respond({ elements: [{ type: 'node', id: 3, lat: 1, lon: 2, tags: { leisure: 'golf_course', name: 'N' } }] })));
  const r = await getCourseProvider().searchNearby(1, 2, 5000);
  assertEquals(r.map((c) => [c.osm_type, c.osm_id, c.name]), [['node', 3, 'N']]);
  assert(decodeURIComponent(String(netCalls[0].body)).includes('around:5000,1.000000,2.000000'));
});

Deno.test('fetchCourseGeometry: boundary from the course element; nodes have no boundary', async () => {
  const ring = [[0, 0], [0, 0.01], [0.01, 0.01], [0.01, 0], [0, 0]].map(([lat, lon]) => ({ lat, lon }));
  serve(on('POST https://overpass.test/i', () => respond({ elements: [{ type: 'way', id: 77, tags: { leisure: 'golf_course' }, geometry: ring }] })));
  const base = { center_lat: 0.005, center_lng: 0.005, bbox_south: 0, bbox_west: 0, bbox_north: 0.01, bbox_east: 0.01 };
  const g = await new OsmProvider().fetchCourseGeometry({ ...base, osm_type: 'way', osm_id: 77 });
  assertEquals([g.status, g.holes.length, g.boundary?.length], ['none', 0, 1]);
  const n = await new OsmProvider().fetchCourseGeometry({ ...base, osm_type: 'node', osm_id: 5 });
  assertEquals(n.boundary, null);
});

Deno.test('elementsToSummaries: center-only elements, untagged and position-less ones skipped', () => {
  const r = elementsToSummaries([
    { type: 'way', id: 1, tags: { leisure: 'golf_course' }, center: { lat: 1, lon: 2 } },
    { type: 'way', id: 2 },
    { type: 'way', id: 3, tags: { leisure: 'golf_course' } },
  ]);
  assertEquals(r.map((s) => [s.osm_id, s.center_lat, s.center_lng]), [[1, 1, 2]]);
});

Deno.test('nominatimToSummary: rejects bad coordinates or ids; name and region fallbacks', () => {
  assertEquals(nominatimToSummary({ osm_type: 'way', osm_id: 1, lat: 'x', lon: '1' }), null);
  assertEquals(nominatimToSummary({ osm_type: 'way', osm_id: 1, lat: '1', lon: 'y' }), null);
  assertEquals(nominatimToSummary({ osm_type: 'way', lat: '1', lon: '1' }), null);
  const a = nominatimToSummary({ osm_type: 'node', osm_id: 1, lat: '1', lon: '2', address: { golf_course: 'Addr Links', state: 'Fife', country_code: 'gb', village: 'V' } })!;
  assertEquals([a.name, a.region, a.country, a.city], ['Addr Links', 'Fife', 'GB', 'V']);
  const b = nominatimToSummary({ osm_type: 'node', osm_id: 1, lat: '1', lon: '2', address: { leisure: 'Leisure Name' } })!;
  assertEquals([b.name, b.region, b.country], ['Leisure Name', null, null]);
  assertEquals(nominatimToSummary({ osm_type: 'node', osm_id: 1, lat: '1', lon: '2' })!.name, 'Golf course');
});

Deno.test('photonToSummary: missing properties or geometry -> null', () => {
  assertEquals(photonToSummary({}), null);
  assertEquals(photonToSummary({ properties: { osm_type: 'W', osm_id: 1 } }), null);
  assertEquals(photonToSummary({ properties: { osm_type: 'R', osm_id: 1, extent: [1, 2, 3] }, geometry: { coordinates: [5, 6] } })!.bbox_south, null);
});

Deno.test('fetchCourseGeometry: relation boundaries are looked up by type and id', async () => {
  serve(on('POST https://overpass.test/i', () => respond({ elements: [] })));
  const g = await new OsmProvider().fetchCourseGeometry({ osm_type: 'relation', osm_id: 9, center_lat: 0, center_lng: 0, bbox_south: null, bbox_west: null, bbox_north: null, bbox_east: null });
  assertEquals(g.boundary, null);
  assert(decodeURIComponent(String(netCalls[0].body)).includes('relation(9);'));
});

Deno.test('addressToPlace: city chain down to county; US-style regions use the state code', () => {
  assertEquals(addressToPlace({ city: 'San Diego', state: 'California', 'ISO3166-2-lvl4': 'US-CA', country_code: 'us' }),
    { city: 'San Diego', region: 'CA', country: 'US' });
  assertEquals(addressToPlace({ county: 'Polk County', state: 'Iowa', country_code: 'us' }),
    { city: 'Polk County', region: 'Iowa', country: 'US' });
  assertEquals(addressToPlace({ village: 'St Andrews', state: 'Scotland', 'ISO3166-2-lvl4': 'GB-SCT', country_code: 'gb' }),
    { city: 'St Andrews', region: 'Scotland', country: 'GB' });
  assertEquals(addressToPlace({}), { city: null, region: null, country: null });
});

Deno.test('placeAt: Nominatim reverse -> place; no address -> null', async () => {
  const REVERSE = 'GET https://nominatim.openstreetmap.org/reverse';
  serve(on(REVERSE, () => respond({ address: { town: 'Altoona', 'ISO3166-2-lvl4': 'US-IA', country_code: 'us' } })));
  assertEquals(await getCourseProvider().placeAt(41.66, -93.45), { city: 'Altoona', region: 'IA', country: 'US' });
  serve(on(REVERSE, () => respond({ error: 'Unable to geocode' })));
  assertEquals(await getCourseProvider().placeAt(0, 0), null);
});
