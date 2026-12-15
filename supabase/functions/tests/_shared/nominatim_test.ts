import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { isGolfCourse, reverseAddress, searchByName } from '../../_shared/nominatim.ts';

import { type Call, fakeFetch, json } from '../helpers/fakeFetch.ts';

Deno.test('nominatim: query format and golf_course filter', async () => {
  const calls: Call[] = [];
  const results = await searchByName('Torrey Pines', {
    fetch: fakeFetch([json([
      { osm_type: 'way', osm_id: 1, category: 'leisure', type: 'golf_course', lat: '32.9', lon: '-117.25' },
      { osm_type: 'node', osm_id: 2, category: 'amenity', type: 'restaurant', lat: '32.9', lon: '-117.25' },
      { osm_type: 'way', osm_id: 3, class: 'leisure', type: 'golf_course', lat: '32.9', lon: '-117.25' },
    ])], calls),
  });
  assertEquals(results.map((r) => r.osm_id), [1, 3]);
  const url = new URL(calls[0].url);
  assertEquals(url.origin + url.pathname, 'https://nominatim.openstreetmap.org/search');
  assertEquals(url.searchParams.get('q'), 'Torrey Pines golf course');
  assertEquals(url.searchParams.get('format'), 'jsonv2');
  assertEquals(url.searchParams.get('limit'), '10');
  assertEquals(url.searchParams.get('addressdetails'), '1');
  assert(isGolfCourse({ category: 'leisure', type: 'golf_course' }));
});

Deno.test('nominatim: a query that already says golf is sent as is; non-array -> []', async () => {
  const calls: Call[] = [];
  assertEquals(await searchByName('Bethpage Golf', { fetch: fakeFetch([json({})], calls) }), []);
  assertEquals(new URL(calls[0].url).searchParams.get('q'), 'Bethpage Golf');
});

Deno.test('nominatim reverse: town-level lookup returns the address, or null without one', async () => {
  const calls: Call[] = [];
  const address = { town: 'Altoona', state: 'Iowa', 'ISO3166-2-lvl4': 'US-IA', country_code: 'us' };
  assertEquals(await reverseAddress(41.6667, -93.45, { fetch: fakeFetch([json({ address })], calls) }), address);
  const url = new URL(calls[0].url);
  assertEquals(url.origin + url.pathname, 'https://nominatim.openstreetmap.org/reverse');
  assertEquals(
    [url.searchParams.get('lat'), url.searchParams.get('lon'), url.searchParams.get('zoom'), url.searchParams.get('format'), url.searchParams.get('addressdetails')],
    ['41.66670', '-93.45000', '10', 'jsonv2', '1'],
  );
  assert((calls[0].init?.headers as Record<string, string>)['User-Agent']);
  assertEquals(await reverseAddress(0, 0, { fetch: fakeFetch([json({ error: 'Unable to geocode' })], []) }), null);
});

Deno.test('nominatim reverse: HTTP errors throw', async () => {
  await assertRejects(() => reverseAddress(1, 2, { fetch: fakeFetch([json({}, 429)], []) }), Error, 'Nominatim HTTP 429');
});

