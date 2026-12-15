import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { geoapifyKey, golfCoursesNear, reverseAddress, searchGolfCourses } from '../../_shared/geoapify.ts';
import { type Call, fakeFetch, json } from '../helpers/fakeFetch.ts';

const KEY = 'test-geoapify-key';
const course = (osm_id: number, name: string) =>
  ({ properties: { name, datasource: { raw: { osm_type: 'w', osm_id } } } });

Deno.test('geoapifyKey: the GEOAPIFY_API_KEY secret, or null when unset or empty', () => {
  Deno.env.set('GEOAPIFY_API_KEY', KEY);
  assertEquals(geoapifyKey(), KEY);
  Deno.env.set('GEOAPIFY_API_KEY', '');
  assertEquals(geoapifyKey(), null);
  Deno.env.delete('GEOAPIFY_API_KEY');
  assertEquals(geoapifyKey(), null);
});

Deno.test('searchGolfCourses: geocodes the name, then lists golf courses around each distinct spot', async () => {
  const calls: Call[] = [];
  const places = await searchGolfCourses('Pebble Beach', KEY, {
    near: { lat: 32.7, lng: -117.1 },
    fetch: fakeFetch([
      json({ results: [
        { lat: 36.5697, lon: -121.9497 },
        { lat: 36.5700, lon: -121.9500 }, // within 2 km of the first: same spot, skipped
        { lat: 'x', lon: 1 }, // unusable
        { lat: 36.5862, lon: -121.9693 }, // ~2.6 km away: searched
      ] }),
      json({ features: [course(1, 'Pebble Beach Golf Course'), course(2, 'The Hay')] }),
      json({ features: [course(3, 'Cypress Point')] }),
    ], calls),
  });
  assertEquals(places.map((p) => p.properties?.name), ['Pebble Beach Golf Course', 'The Hay', 'Cypress Point']);
  const geo = new URL(calls[0].url);
  assertEquals(geo.origin + geo.pathname, 'https://api.geoapify.com/v1/geocode/search');
  assertEquals(
    [geo.searchParams.get('text'), geo.searchParams.get('limit'), geo.searchParams.get('bias'), geo.searchParams.get('apiKey')],
    ['Pebble Beach golf', '3', 'proximity:-117.1,32.7', KEY],
  );
  const p1 = new URL(calls[1].url);
  assertEquals(p1.origin + p1.pathname, 'https://api.geoapify.com/v2/places');
  assertEquals(
    [p1.searchParams.get('categories'), p1.searchParams.get('filter'), p1.searchParams.get('bias')],
    ['sport.golf_course', 'circle:-121.9497,36.5697,3000', 'proximity:-121.9497,36.5697'],
  );
  assertEquals(calls.length, 3);
});

Deno.test('searchGolfCourses: a query that says golf is sent as is; no location -> no bias; at most 3 spots', async () => {
  const calls: Call[] = [];
  const spots = [0, 1, 2, 3].map((i) => ({ lat: i, lon: i }));
  await searchGolfCourses('Bethpage Golf', KEY, { fetch: fakeFetch([json({ results: spots }), json({ features: [] })], calls) });
  const geo = new URL(calls[0].url);
  assertEquals([geo.searchParams.get('text'), geo.searchParams.has('bias')], ['Bethpage Golf', false]);
  assertEquals(calls.length, 4);
  // Missing lists are empty.
  assertEquals(await searchGolfCourses('x', KEY, { fetch: fakeFetch([json({})], []) }), []);
  assertEquals(await searchGolfCourses('x', KEY, { fetch: fakeFetch([json({ results: [{ lat: 1, lon: 1 }] }), json({})], []) }), []);
});

Deno.test('searchGolfCourses: "golf" is added only when the query has no golf word (course, club, links...)', async () => {
  const sent = async (q: string) => {
    const calls: Call[] = [];
    await searchGolfCourses(q, KEY, { fetch: fakeFetch([json({ results: [] })], calls) });
    return new URL(calls[0].url).searchParams.get('text');
  };
  // Live API, 2026-12-09: "st andrews old course golf" geocoded to St Andrews, Rochford; without "golf" it found the Old Course.
  assertEquals(await sent('st andrews old course'), 'st andrews old course');
  assertEquals(await sent('Riviera Country Club'), 'Riviera Country Club');
  assertEquals(await sent('Kiawah links'), 'Kiawah links');
  assertEquals(await sent('Courses'), 'Courses golf');
  assertEquals(await sent('st andrews'), 'st andrews golf');
});

Deno.test('Geoapify HTTP errors throw without the key in the message', async () => {
  const err = await assertRejects(() => searchGolfCourses('x', KEY, { fetch: fakeFetch([json({ message: 'Invalid apiKey' }, 401)], []) }), Error, 'Geoapify HTTP 401');
  assert(!err.message.includes(KEY));
  await assertRejects(() => reverseAddress(1, 2, KEY, { fetch: fakeFetch([json({}, 429)], []) }), Error, 'Geoapify HTTP 429');
});

Deno.test('reverseAddress: the first result at a point, or null', async () => {
  const calls: Call[] = [];
  const top = { city: 'Pebble Beach', state_code: 'CA', country_code: 'us' };
  assertEquals(await reverseAddress(36.568, -121.95, KEY, { fetch: fakeFetch([json({ results: [top, { city: 'Other' }] })], calls) }), top);
  const u = new URL(calls[0].url);
  assertEquals(
    [u.origin + u.pathname, u.searchParams.get('lat'), u.searchParams.get('lon'), u.searchParams.get('format'), u.searchParams.get('apiKey')],
    ['https://api.geoapify.com/v1/geocode/reverse', '36.56800', '-121.95000', 'json', KEY],
  );
  assertEquals(await reverseAddress(0, 0, KEY, { fetch: fakeFetch([json({ results: [] })], []) }), null);
  assertEquals(await reverseAddress(0, 0, KEY, { fetch: fakeFetch([json({})], []) }), null);
});

Deno.test('golfCoursesNear: golf courses inside a circle, nearest first', async () => {
  const calls: Call[] = [];
  const places = await golfCoursesNear(36.57, -121.95, 33000, KEY, {
    fetch: fakeFetch([json({ features: [course(1, 'Pebble Beach Golf Course'), course(2, 'The Hay')] })], calls),
  });
  assertEquals(places.map((p) => p.properties?.name), ['Pebble Beach Golf Course', 'The Hay']);
  const u = new URL(calls[0].url);
  assertEquals(u.origin + u.pathname, 'https://api.geoapify.com/v2/places');
  assertEquals(
    [u.searchParams.get('categories'), u.searchParams.get('filter'), u.searchParams.get('bias'), u.searchParams.get('limit')],
    ['sport.golf_course', 'circle:-121.95,36.57,33000', 'proximity:-121.95,36.57', '200'],
  );
  // No features field -> empty list.
  assertEquals(await golfCoursesNear(0, 0, 1000, KEY, { fetch: fakeFetch([json({})], []) }), []);
});
