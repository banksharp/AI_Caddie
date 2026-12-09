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

Deno.test('with LOCATIONIQ_API_KEY set, search and reverse go to LocationIQ (same API), key never in errors', async () => {
  Deno.env.set('LOCATIONIQ_API_KEY', 'pk.secret');
  try {
    const calls: Call[] = [];
    const results = await searchByName('Pebble Beach', {
      fetch: fakeFetch([json([{ osm_type: 'way', osm_id: 1, class: 'leisure', type: 'golf_course', lat: '36.5', lon: '-121.9' }])], calls),
    });
    assertEquals(results.length, 1);
    const s = new URL(calls[0].url);
    assertEquals([s.origin + s.pathname, s.searchParams.get('key'), s.searchParams.get('format')], ['https://us1.locationiq.com/v1/search', 'pk.secret', 'json']);
    await reverseAddress(36.5, -121.9, { fetch: fakeFetch([json({ address: { city: 'Pebble Beach' } })], calls) });
    const r = new URL(calls[1].url);
    assertEquals([r.origin + r.pathname, r.searchParams.get('key'), r.searchParams.get('format'), r.searchParams.get('zoom')], ['https://us1.locationiq.com/v1/reverse', 'pk.secret', 'json', '10']);
    const err = await assertRejects(() => searchByName('x golf', { fetch: fakeFetch([json({}, 401)], []) }), Error, 'LocationIQ HTTP 401');
    assert(!err.message.includes('pk.secret'));
  } finally {
    Deno.env.delete('LOCATIONIQ_API_KEY');
  }
});
