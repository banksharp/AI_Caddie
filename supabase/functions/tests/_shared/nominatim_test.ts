import { assert, assertEquals } from 'jsr:@std/assert@1';
import { isGolfCourse, searchByName } from '../../_shared/nominatim.ts';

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
