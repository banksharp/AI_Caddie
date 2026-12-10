// deno-lint-ignore-file no-explicit-any -- tests read loosely-typed JSON bodies.
import { assertEquals } from 'jsr:@std/assert@1';
import { authRoute, calls, json, on, pgError, quiet, read, request, type Route, routes, serve } from '../helpers/fake.ts';
import { handler } from '../../course-search/handler.ts';

Deno.env.set('OVERPASS_ENDPOINTS', 'https://overpass.test/i');
Deno.env.set('NOMINATIM_GAP_MS', '0');

const row = (id: number, name: string, lat = 32.9, lng = -117.25) =>
  ({ id, name, city: null, region: null, center_lat: lat, center_lng: lng, hole_data_status: 'unknown', hole_count: null, source: 'osm' });
const NEAR = { lat: 32.9, lng: -117.25 };
let n = 0;
/** Each call gets its own user so the per-user rate limit never interferes. */
const post = async (body: unknown, raw?: string) =>
  await quiet(async () => await read(await handler(request(body, { raw, auth: `user-u${++n}` }))));

const byName = (rows: unknown[] | Response): Route => on('POST /rest/v1/rpc/search_courses_by_name', () => Array.isArray(rows) ? json(rows) : rows);
/** The upsert, plus the read of already-saved places that comes before it (default: none saved). */
const upsert = (fn: (body: any) => unknown[] | Response, saved: unknown[] | Response = []): Route => routes(
  (r) => r.method === 'GET' && r.path === '/rest/v1/courses' && r.url.searchParams.has('osm_id')
    ? (Array.isArray(saved) ? json(saved) : saved)
    : undefined,
  on('POST /rest/v1/courses', (r) => {
    const out = fn(r.body);
    return Array.isArray(out) ? json(out, 201) : out;
  }),
);
const reverse = (address: Record<string, string> | Response): Route =>
  on('GET https://nominatim.openstreetmap.org/reverse', () => address instanceof Response ? address : json({ address }));
const placeUpdate = (res: Response = json(undefined, 204)): Route => on('PATCH /rest/v1/courses', () => res);
const lookups = () => calls.filter((c) => c.path.endsWith('/reverse')).map((c) => c.url.searchParams.get('lat'));
const updates = () => calls.filter((c) => c.method === 'PATCH').map((c) => [c.url.searchParams.get('id'), c.url.searchParams.get('city'), c.body]);
const nearbyRows = (rows: unknown[] | Response): Route => on('GET /rest/v1/courses', () => Array.isArray(rows) ? json(rows) : rows);
const cell = (c: unknown | null): Route => on('GET /rest/v1/course_search_cells', () => json(c ? [c] : []));
const cellUpsert = (res: Response = json(undefined, 201)): Route => on('POST /rest/v1/course_search_cells', () => res);
const photon = (features: unknown[] | Response): Route => on('GET https://photon.komoot.io/api/', () => Array.isArray(features) ? json({ features }) : features);
const nominatim = (res: Response): Route => on('GET https://nominatim.openstreetmap.org/search', () => res);
const overpass = (res: Response): Route => on('POST https://overpass.test/i', () => res);
const photonFeature = (id: number, name: string, lat = 32.95, lng = -117.25) =>
  ({ properties: { osm_type: 'W', osm_id: id, osm_key: 'leisure', osm_value: 'golf_course', name }, geometry: { coordinates: [lng, lat] } });

Deno.test('course-search: OPTIONS and 401', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
  serve(authRoute);
  assertEquals((await handler(request({ query: 'abc' }, { auth: null }))).status, 401);
});

Deno.test('course-search: validates the body', async () => {
  serve(authRoute);
  const status = async (body: unknown, raw?: string) => (await post(body, raw)).status;
  assertEquals(await status(null, '{'), 400);
  assertEquals(await status(null, 'null'), 400);
  assertEquals(await status({}), 400);
  for (const c of [{ lat: 1 }, { lng: 1 }, { lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: 'x', lng: 0 }, { lat: -91, lng: 0 }, { lat: 0, lng: -181 }]) {
    assertEquals(await status(c), 400);
  }
  assertEquals(await status({ query: 5 }), 400);
  assertEquals(await status({ query: ' a ' }), 400);
  assertEquals(await status({ query: 'x'.repeat(81) }), 400);
  for (const radius_m of [0, -1, 'x']) assertEquals(await status({ ...NEAR, radius_m }), 400);
});

Deno.test('course-search: rate limited after 20 searches a minute', async () => {
  serve(routes(authRoute, byName([row(1, 'a'), row(2, 'b'), row(3, 'c')])));
  const statuses: number[] = [];
  for (let i = 0; i < 21; i++) statuses.push((await handler(request({ query: 'abc' }, { auth: 'user-limited' }))).status);
  assertEquals([statuses[19], statuses[20]], [200, 429]);
});

Deno.test('course-search: name search served from the cache when it has 3+ hits', async () => {
  serve(routes(authRoute, byName([row(1, 'Torrey North'), row(2, 'Torrey South'), row(3, 'Torrey Par 3')])));
  const r = await post({ query: '  Torrey\u0000  Pines ', ...NEAR });
  assertEquals([r.status, (r.body.courses as any[]).length, r.body.degraded], [200, 3, false]);
  assertEquals((r.body.courses as any[])[0].distance_m, 0);
  assertEquals(calls.find((c) => c.path.endsWith('search_courses_by_name'))!.body, { q: 'Torrey Pines', p_lat: 32.9, p_lng: -117.25, lim: 20 });
});

Deno.test('course-search: name search asks the provider, upserts, merges cached hits, nearest first', async () => {
  serve(routes(authRoute, byName([row(9, 'Cached Far', 34, -118), row(5, 'Dup')]),
    photon([photonFeature(5, 'Dup'), photonFeature(5, 'Dup'), photonFeature(6, 'New Near', 32.91)]),
    upsert((rows: any[]) => rows.map((x) => row(x.osm_id, x.name, x.center_lat, x.center_lng)))));
  const r = await post({ query: 'links', ...NEAR });
  assertEquals((r.body.courses as any[]).map((c) => c.id), [6, 5, 9]);
  const up = calls.find((c) => c.method === 'POST' && c.path === '/rest/v1/courses')!;
  assertEquals([(up.body as any[]).length, up.url.searchParams.get('on_conflict')], [2, 'osm_type,osm_id']);
});

Deno.test('course-search: name search without a location keeps provider order and null distances', async () => {
  serve(routes(authRoute, byName([]), photon([]), nominatim(json([])), upsert(() => [])));
  const r = await post({ query: 'nothing here' });
  assertEquals(r.body, { courses: [], degraded: false } as never);
  serve(routes(authRoute, byName([row(1, 'Cached')]), photon([photonFeature(2, 'P')]), upsert(() => [row(2, 'P')])));
  const r2 = await post({ query: 'pp' });
  assertEquals((r2.body.courses as any[]).map((c) => [c.id, c.distance_m]), [[2, null], [1, null]]);
});

Deno.test('course-search: provider down -> 503 with cached hits, degraded', async () => {
  serve(routes(authRoute, byName([row(1, 'Cached')]), photon(json({}, 500)), nominatim(json({}, 500))));
  const r = await post({ query: 'abc' });
  assertEquals([r.status, r.body.code, r.body.degraded, (r.body.courses as any[]).length], [503, 'provider_unavailable', true, 1]);
  serve(routes(authRoute, byName([]), photon([photonFeature(1, 'x')]), upsert(() => pgError('upsert broke'))));
  assertEquals((await post({ query: 'abc' })).status, 503);
});

Deno.test('course-search: name search database error -> 500', async () => {
  serve(routes(authRoute, byName(pgError('rpc broke'))));
  assertEquals(await post({ query: 'abc' }), { status: 500, body: { detail: 'Course search failed' } as never });
});

Deno.test('course-search: nearby served from a fresh cell, filtered to the radius and sorted', async () => {
  serve(routes(authRoute, cell({ searched_at: new Date().toISOString(), radius_m: 25000, course_ids: [1] }),
    nearbyRows([row(2, 'Far', 33.1, -117.25), row(1, 'Near', 32.901, -117.25), row(3, 'Outside', 35, -117.25)])));
  const r2 = await post({ ...NEAR, radius_m: 25000 });
  assertEquals((r2.body.courses as any[]).map((c) => c.id), [1, 2]);
  assertEquals(calls.find((c) => c.path === '/rest/v1/course_search_cells')!.url.searchParams.get('cell_key'), 'eq.32.9:-117.3');
});

Deno.test('course-search: a fresh cell searched at a smaller radius is not reused', async () => {
  serve(routes(authRoute, cell({ searched_at: new Date().toISOString(), radius_m: 25000, course_ids: [1] }), overpass(json({ elements: [] })),
    cellUpsert(), nearbyRows([])));
  assertEquals((await post({ ...NEAR, radius_m: 30000.4 })).status, 200);
  const stored = calls.find((c) => c.method === 'POST' && c.path === '/rest/v1/course_search_cells')!.body as any;
  assertEquals(stored.radius_m, 30000);
});

Deno.test('course-search: stale or missing cell searches Overpass, stores the cell, reads back', async () => {
  const overpassEls = { elements: [{ type: 'node', id: 4, lat: 32.9, lon: -117.25, tags: { leisure: 'golf_course', name: 'O' } }] };
  serve(routes(authRoute, cell({ searched_at: '2000-01-01T00:00:00Z', radius_m: 50000 }), overpass(json(overpassEls)),
    upsert(() => [row(4, 'O')]), cellUpsert(), nearbyRows([row(4, 'O')])));
  const r = await post({ ...NEAR, radius_m: 99999 });
  assertEquals((r.body.courses as any[]).map((c) => c.id), [4]);
  const stored = calls.find((c) => c.method === 'POST' && c.path === '/rest/v1/course_search_cells')!.body as any;
  assertEquals([stored.cell_key, stored.course_ids, stored.radius_m], ['32.9:-117.3', [4], 50000]);
  assert(decodeURIComponent(String(calls.find((c) => c.path.includes('overpass'))!.body)).includes('around:58000,'));
  serve(routes(authRoute, cell(null), overpass(json({ elements: [] })), cellUpsert(pgError('cell broke')), nearbyRows([])));
  assertEquals((await post(NEAR)).status, 200);
});

Deno.test('course-search: Overpass down -> 503 with whatever the cache has (or nothing)', async () => {
  serve(routes(authRoute, cell(null), overpass(json({}, 400)), nearbyRows([row(1, 'Near')])));
  const r = await post(NEAR);
  assertEquals([r.status, r.body.degraded, (r.body.courses as any[]).length], [503, true, 1]);
  serve(routes(authRoute, cell(null), overpass(json({}, 400)), nearbyRows(pgError('down'))));
  assertEquals(((await post(NEAR)).body.courses as any[]).length, 0);
});

Deno.test('course-search: a search result without a place keeps the place already saved', async () => {
  const saved = [
    { osm_type: 'way', osm_id: 500, city: 'Del Mar', region: 'CA', country: 'US' },
    { osm_type: 'node', osm_id: 501, city: 'Wrong Type', region: null, country: null },
  ];
  const overpassEls = { elements: [
    { type: 'way', id: 500, bounds: { minlat: 32.89, minlon: -117.26, maxlat: 32.91, maxlon: -117.24 }, tags: { leisure: 'golf_course', name: 'A', 'addr:state': 'California' } },
    { type: 'way', id: 501, bounds: { minlat: 33.89, minlon: -117.26, maxlat: 33.91, maxlon: -117.24 }, tags: { leisure: 'golf_course', name: 'B', 'addr:city': 'Escondido' } },
  ] };
  serve(routes(authRoute, cell(null), overpass(json(overpassEls)), upsert((rows: any[]) => rows.map((x) => row(x.osm_id, x.name)), saved),
    cellUpsert(), nearbyRows([])));
  await post(NEAR);
  const read = calls.find((c) => c.method === 'GET' && c.url.searchParams.has('osm_id'))!;
  assertEquals(read.url.searchParams.get('osm_id'), 'in.(500,501)');
  const up = calls.find((c) => c.method === 'POST' && c.path === '/rest/v1/courses')!.body as any[];
  // Saved city and country kept; the new region wins; a saved row of another OSM type isn't used.
  assertEquals(up.map((c) => [c.osm_id, c.city, c.region, c.country]), [[500, 'Del Mar', 'California', 'US'], [501, 'Escondido', null, null]]);
  // Reading the saved places fails like the upsert does.
  serve(routes(authRoute, byName([]), photon([photonFeature(1, 'x')]), upsert(() => [], pgError('read broke'))));
  assertEquals((await post({ query: 'abc' })).status, 503);
});

Deno.test('course-search: a search result without a course outline keeps the outline already saved', async () => {
  // Name search results (Photon/Geoapify) often have no bbox; the course map query needs it.
  const box = { bbox_south: 32.94, bbox_west: -117.26, bbox_north: 32.96, bbox_east: -117.24 };
  const saved = [{ osm_type: 'way', osm_id: 7, city: null, region: null, country: null, ...box }];
  serve(routes(authRoute, byName([]), photon([photonFeature(7, 'Boxed'), photonFeature(8, 'New')]),
    upsert((rows: any[]) => rows.map((x) => row(x.osm_id, x.name)), saved)));
  await post({ query: 'boxed' });
  const read = calls.find((c) => c.method === 'GET' && c.url.searchParams.has('osm_id'))!;
  assert(read.url.searchParams.get('select')!.includes('bbox_south'));
  const up = calls.find((c) => c.method === 'POST' && c.path === '/rest/v1/courses')!.body as any[];
  assertEquals(up.map((c) => [c.osm_id, c.bbox_south, c.bbox_west, c.bbox_north, c.bbox_east]), [
    [7, 32.94, -117.26, 32.96, -117.24],
    [8, null, null, null, null],
  ]);
});

Deno.test('course-search: courses without a town are looked up after the reply and saved', async () => {
  serve(routes(authRoute, cell({ searched_at: new Date().toISOString(), radius_m: 25000, course_ids: [1] }),
    nearbyRows([row(700, 'No Town', 32.91), { ...row(701, 'Has Town', 32.92), city: 'Solana Beach' }, { ...row(702, 'Has Region', 32.93), region: 'CA' }]),
    reverse({ town: 'Del Mar', 'ISO3166-2-lvl4': 'US-CA', country_code: 'us' }), placeUpdate()));
  const r = await post(NEAR);
  assertEquals((r.body.courses as any[]).map((c) => c.city), [null, 'Solana Beach', null]);
  assertEquals(lookups(), ['32.91000', '32.93000']);
  assertEquals(updates(), [['eq.700', 'is.null', { city: 'Del Mar', region: 'CA' }], ['eq.702', 'is.null', { city: 'Del Mar' }]]);

  // Looked up once per isolate: the next search doesn't ask again.
  serve(routes(authRoute, cell({ searched_at: new Date().toISOString(), radius_m: 25000, course_ids: [1] }), nearbyRows([row(700, 'No Town', 32.91)])));
  await post(NEAR);
  assertEquals(lookups(), []);

  // Name search results get the same treatment; Nominatim with no town -> nothing saved.
  serve(routes(authRoute, byName([row(703, 'A'), row(704, 'B'), row(705, 'C')]), reverse({ state: 'Iowa' }), placeUpdate()));
  await post({ query: 'abc' });
  assertEquals([lookups().length, updates()], [3, []]);
  serve(routes(authRoute, byName([]), photon([photonFeature(706, 'P')]), upsert(() => [row(706, 'P')]), reverse({ city: 'Encinitas' }), placeUpdate()));
  await post({ query: 'pp' });
  assertEquals(updates(), [['eq.706', 'is.null', { city: 'Encinitas' }]]);
});

Deno.test('course-search: a failed place lookup or update is logged, and the search still succeeds', async () => {
  serve(routes(authRoute, cell({ searched_at: new Date().toISOString(), radius_m: 25000, course_ids: [1] }),
    nearbyRows([row(710, 'A', 32.91), row(711, 'B', 32.92)]),
    on('GET https://nominatim.openstreetmap.org/reverse', (r) => r.url.searchParams.get('lat') === '32.91000' ? json({}, 429) : json({ address: { city: 'X' } })),
    placeUpdate(pgError('update broke'))));
  const r = await post(NEAR);
  assertEquals([r.status, lookups().length, updates().length], [200, 2, 1]);
});

Deno.test('course-search: lookups run through EdgeRuntime.waitUntil when the Supabase runtime has it', async () => {
  const waiting: Promise<unknown>[] = [];
  (globalThis as any).EdgeRuntime = { waitUntil: (p: Promise<unknown>) => waiting.push(p) };
  try {
    serve(routes(authRoute, byName([row(720, 'A'), row(721, 'B'), row(722, 'C')]), reverse({ city: 'Y' }), placeUpdate()));
    const r = await post({ query: 'abc' });
    assertEquals([r.status, waiting.length], [200, 1]);
    await quiet(() => Promise.all(waiting));
    assertEquals(updates().length, 3);
  } finally {
    delete (globalThis as any).EdgeRuntime;
  }
});

Deno.test('course-search: lookups are spaced one second apart by default; failed searches look nothing up', async () => {
  Deno.env.delete('NOMINATIM_GAP_MS');
  try {
    serve(routes(authRoute, byName([row(730, 'A'), { ...row(731, 'B'), city: 'Z' }, { ...row(732, 'C'), city: 'Z' }]), reverse({ city: 'Y' }), placeUpdate()));
    const t0 = Date.now();
    await post({ query: 'abc' });
    assert(Date.now() - t0 >= 1000);
  } finally {
    Deno.env.set('NOMINATIM_GAP_MS', '0');
  }
  serve(routes(authRoute, byName([row(740, 'Cached')]), photon(json({}, 500)), nominatim(json({}, 500))));
  assertEquals([(await post({ query: 'abc' })).status, lookups()], [503, []]);
  serve(routes(authRoute, cell(null), overpass(json({}, 400)), nearbyRows([row(741, 'Near')])));
  assertEquals([(await post(NEAR)).status, lookups()], [503, []]);
});

Deno.test('course-search: a cached cell with no courses is not trusted; Overpass is asked again', async () => {
  // Production, 2026-12-09: Overpass answered with nothing, and that empty cell would have hidden
  // every course around the golfer for 30 days.
  const overpassEls = { elements: [{ type: 'node', id: 750, lat: 32.9, lon: -117.25, tags: { leisure: 'golf_course', name: 'O' } }] };
  serve(routes(authRoute, cell({ searched_at: new Date().toISOString(), radius_m: 25000, course_ids: [] }), overpass(json(overpassEls)),
    upsert(() => [{ ...row(750, 'O'), city: 'X' }]), cellUpsert(), nearbyRows([{ ...row(750, 'O'), city: 'X' }])));
  const r = await post(NEAR);
  assertEquals((r.body.courses as any[]).map((c) => c.id), [750]);
  assert(calls.some((c) => c.path.includes('overpass')));
  assertEquals(calls.find((c) => c.path === '/rest/v1/course_search_cells')!.url.searchParams.get('select'), 'searched_at,radius_m,course_ids');
});

function assert(v: unknown): asserts v {
  if (!v) throw new Error('assertion failed');
}
