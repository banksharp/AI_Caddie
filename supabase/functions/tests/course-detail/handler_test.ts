// deno-lint-ignore-file no-explicit-any -- tests read loosely-typed JSON bodies.
import { assertEquals } from 'jsr:@std/assert@1';
import { FakeTime } from 'jsr:@std/testing@1/time';
import { authRoute, calls, json, on, pgError, quiet, read, request, type Route, routes, serve } from '../helpers/fake.ts';
import { handler } from '../../course-detail/handler.ts';

Deno.env.set('OVERPASS_ENDPOINTS', 'https://overpass.test/i');

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
type Course = Record<string, unknown>;
const course = (p: Course = {}): Course => ({
  id: 1, name: 'Links', city: null, region: null, center_lat: 0.005, center_lng: 0.005,
  bbox_south: 0, bbox_west: 0, bbox_north: 0.01, bbox_east: 0.01, hole_data_status: 'unknown', hole_count: null,
  unassigned_greens: [], geometry_fetched_at: null, osm_type: 'way', osm_id: 77, source: 'osm', ...p,
});
const hole = { id: 1, course_id: 1, loop_key: '', hole_number: 1, par: 4, handicap: null, length_yds: 400, hole_line: null, tee_lat: null, tee_lng: null,
  green_center_lat: 1, green_center_lng: 2, green_front_lat: null, green_front_lng: null, green_back_lat: null, green_back_lng: null,
  green_polygon: null, tees: [], fairways: [], hazards: [], osm_way_id: 5 };

/** Course reads return successive states (the last one repeats). */
const courses = (...states: (Course | null | Response)[]): Route => {
  let i = 0;
  return on('GET /rest/v1/courses', () => {
    const s = states[Math.min(i++, states.length - 1)];
    return s instanceof Response ? s : json(s ? [s] : []);
  });
};
const holes = (res: Response = json([hole])): Route => on('GET /rest/v1/course_holes', () => res);
const claim = (res: Response | boolean): Route => on('POST /rest/v1/rpc/claim_course_fetch', () => typeof res === 'boolean' ? json(res) : res);
const replace = (res: Response = json(null)): Route => on('POST /rest/v1/rpc/replace_course_holes', () => res);
const patch: Route = on('PATCH /rest/v1/courses', () => json(undefined, 204));
const overpass = (res: Response): Route => on('POST https://overpass.test/i', () => res);
const post = async (body: unknown, raw?: string) => await quiet(async () => await read(await handler(request(body, { raw }))));

Deno.test('course-detail: OPTIONS, 401 and body validation', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
  serve(authRoute);
  assertEquals((await handler(request({ course_id: 1 }, { auth: null }))).status, 401);
  assertEquals((await post(null, '{')).status, 400);
  for (const course_id of [undefined, 0, 1.5, '1']) assertEquals((await post({ course_id })).status, 400);
  assertEquals((await post({ course_id: 1, refresh: 'yes' })).status, 400);
});

Deno.test('course-detail: 404 for an unknown course; 500 when the read fails', async () => {
  serve(routes(authRoute, courses(null)));
  assertEquals((await post({ course_id: 1 })).status, 404);
  serve(routes(authRoute, courses(pgError('down'))));
  assertEquals(await post({ course_id: 1 }), { status: 500, body: { detail: 'Course detail failed' } as never });
});

Deno.test('course-detail: non-OSM courses are served as stored', async () => {
  serve(routes(authRoute, courses(course({ source: 'user', hole_data_status: 'ready', unassigned_greens: null })), holes()));
  const r = await post({ course_id: 1 });
  assertEquals([r.body.status, r.body.unassigned_greens, (r.body.holes as any[]).length, r.body.attribution], ['ready', [], 1, '© OpenStreetMap contributors']);
  serve(routes(authRoute, courses(course({ osm_id: null })), holes(json([]))));
  assertEquals((await post({ course_id: 1 })).body.status, 'none');
});

Deno.test('course-detail: fresh data is served without fetching; refresh needs 7+ day old data', async () => {
  serve(routes(authRoute, courses(course({ hole_data_status: 'ready', geometry_fetched_at: ago(1), unassigned_greens: [[1, 2]] })), holes()));
  const r = await post({ course_id: 1, refresh: true });
  assertEquals([r.status, r.body.status, r.body.unassigned_greens], [200, 'ready', [[1, 2]]]);
  assertEquals(calls.some((c) => c.path.includes('claim_course_fetch')), false);
  assertEquals((r.body.holes as any[])[0].hole_number, 1);
});

Deno.test('course-detail: claims and fetches; TTL and force are passed to the claim', async () => {
  const ring = [[0, 0], [0, 0.01], [0.01, 0.01], [0.01, 0], [0, 0]].map(([lat, lon]) => ({ lat, lon }));
  serve(routes(authRoute, courses(course({ hole_data_status: 'none', geometry_fetched_at: ago(40) }), course({ hole_data_status: 'none', geometry_fetched_at: ago(0) })),
    claim(true), overpass(json({ elements: [{ type: 'way', id: 77, geometry: ring }] })), replace(), holes(json([]))));
  const r = await post({ course_id: 1 });
  assertEquals([r.status, r.body.status], [200, 'none']);
  assertEquals(calls.find((c) => c.path.includes('claim_course_fetch'))!.body, { p_course_id: 1, p_ttl: '3 days', p_force: false });
  const rep = calls.find((c) => c.path.includes('replace_course_holes'))!.body as any;
  assertEquals([rep.p_status, rep.p_holes, rep.p_error, rep.p_boundary.length], ['none', [], null, 1]);

  serve(routes(authRoute, courses(course({ hole_data_status: 'ready', geometry_fetched_at: ago(10) })), claim(false), holes()));
  await post({ course_id: 1, refresh: true });
  assertEquals(calls.find((c) => c.path.includes('claim_course_fetch'))!.body, { p_course_id: 1, p_ttl: '180 days', p_force: true });
});

Deno.test('course-detail: an empty answer is checked again after 3 days (a busy server can return nothing)', async () => {
  serve(routes(authRoute, courses(course({ hole_data_status: 'none', geometry_fetched_at: ago(5) })), claim(false), holes(json([]))));
  await post({ course_id: 1 });
  assertEquals(calls.find((c) => c.path.includes('claim_course_fetch'))!.body, { p_course_id: 1, p_ttl: '3 days', p_force: false });
  serve(routes(authRoute, courses(course({ hole_data_status: 'none', geometry_fetched_at: ago(2) })), holes(json([]))));
  await post({ course_id: 1 });
  assertEquals(calls.some((c) => c.path.includes('claim_course_fetch')), false);
});

Deno.test('course-detail: claim error -> 500; claim refused during an error cooldown -> 503', async () => {
  serve(routes(authRoute, courses(course()), claim(pgError('nope'))));
  assertEquals((await post({ course_id: 1 })).status, 500);
  serve(routes(authRoute, courses(course({ hole_data_status: 'error' })), claim(false), holes(json([]))));
  const r = await post({ course_id: 1 });
  assertEquals([r.status, r.body.status, r.body.detail], [503, 'error', 'Course data is temporarily unavailable']);
});

async function withFakeTime<T>(fn: () => Promise<T>): Promise<T> {
  const time = new FakeTime();
  try {
    const p = fn();
    let done = false;
    p.finally(() => (done = true));
    while (!done) await time.tickAsync(500);
    return await p;
  } finally {
    time.restore();
  }
}

Deno.test("course-detail: while another request fetches, waits for its result", async () => {
  for (const [final, status, http] of [['ready', 'ready', 200], ['error', 'error', 503], ['fetching', 'fetching', 200]] as const) {
    serve(routes(authRoute, courses(course({ hole_data_status: 'fetching' }), course({ hole_data_status: 'fetching' }), course({ hole_data_status: final })), claim(false), holes(json([]))));
    const r = await withFakeTime(() => post({ course_id: 1 }));
    assertEquals([r.status, r.body.status], [http, status]);
  }
});

Deno.test('course-detail: gives up waiting after 20 s and reports fetching', async () => {
  serve(routes(authRoute, courses(course({ hole_data_status: 'fetching' })), claim(false), holes(json([]))));
  const r = await withFakeTime(() => post({ course_id: 1 }));
  assertEquals(r.body.status, 'fetching');
  assertEquals(calls.filter((c) => c.path === '/rest/v1/courses').length, 1 + Math.ceil(20_000 / 1500));
});

Deno.test('course-detail: a failed first fetch becomes error (503) and records the reason', async () => {
  serve(routes(authRoute, courses(course(), course({ hole_data_status: 'error' })), claim(true), overpass(json({}, 400)), patch, holes(json([]))));
  const r = await post({ course_id: 1 });
  assertEquals([r.status, r.body.status], [503, 'error']);
  const p = calls.find((c) => c.method === 'PATCH')!.body as any;
  assertEquals([p.hole_data_status, typeof p.fetch_error], ['error', 'string']);
});

Deno.test('course-detail: a failed refresh keeps the cached holes', async () => {
  const old = course({ hole_data_status: 'partial', geometry_fetched_at: ago(200) });
  serve(routes(authRoute, courses(old), claim(true), overpass(json({ elements: [{ type: 'way', id: 77, geometry: [] }] })), replace(pgError('write failed')), patch, holes()));
  const r = await post({ course_id: 1 });
  assertEquals([r.status, r.body.status], [200, 'partial']);
  assertEquals((calls.find((c) => c.method === 'PATCH')!.body as any).hole_data_status, 'partial');
});

Deno.test('course-detail: holes read failure -> 500', async () => {
  serve(routes(authRoute, courses(course({ source: 'user' })), holes(pgError('x'))));
  assertEquals((await post({ course_id: 1 })).status, 500);
});
