// deno-lint-ignore-file no-explicit-any -- tests read loosely-typed JSON bodies.
import { assertEquals } from 'jsr:@std/assert@1';
import { authRoute, calls, json, on, pgError, quiet, read, request, type Route, routes, serve } from '../helpers/fake.ts';
import { handler } from '../../course-search/handler.ts';

Deno.env.set('OVERPASS_ENDPOINTS', 'https://overpass.test/i');

const row = (id: number, name: string, lat = 32.9, lng = -117.25) =>
  ({ id, name, city: null, region: null, center_lat: lat, center_lng: lng, hole_data_status: 'unknown', hole_count: null, source: 'osm' });
const NEAR = { lat: 32.9, lng: -117.25 };
let n = 0;
/** Each call gets its own user so the per-user rate limit never interferes. */
const post = async (body: unknown, raw?: string) =>
  await quiet(async () => await read(await handler(request(body, { raw, auth: `user-u${++n}` }))));

const byName = (rows: unknown[] | Response): Route => on('POST /rest/v1/rpc/search_courses_by_name', () => Array.isArray(rows) ? json(rows) : rows);
const upsert = (fn: (body: any) => unknown[] | Response): Route => on('POST /rest/v1/courses', (r) => {
  const out = fn(r.body);
  return Array.isArray(out) ? json(out, 201) : out;
});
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
  serve(routes(authRoute, cell({ searched_at: new Date().toISOString(), radius_m: 25000 }),
    nearbyRows([row(2, 'Far', 33.1, -117.25), row(1, 'Near', 32.901, -117.25), row(3, 'Outside', 35, -117.25)])));
  const r2 = await post({ ...NEAR, radius_m: 25000 });
  assertEquals((r2.body.courses as any[]).map((c) => c.id), [1, 2]);
  assertEquals(calls.find((c) => c.path === '/rest/v1/course_search_cells')!.url.searchParams.get('cell_key'), 'eq.32.9:-117.3');
});

Deno.test('course-search: a fresh cell searched at a smaller radius is not reused', async () => {
  serve(routes(authRoute, cell({ searched_at: new Date().toISOString(), radius_m: 25000 }), overpass(json({ elements: [] })),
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

function assert(v: unknown): asserts v {
  if (!v) throw new Error('assertion failed');
}
