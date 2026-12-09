import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { searchGolfCourses } from '../../_shared/photon.ts';

import { type Call, fakeFetch, json } from '../helpers/fakeFetch.ts';

Deno.test('photon: golf_course tag filter, location bias rounded to 2 decimals', async () => {
  const calls: Call[] = [];
  const results = await searchGolfCourses('torrey', {
    near: { lat: 32.89712, lng: -117.24551 },
    fetch: fakeFetch([json({
      features: [
        { properties: { osm_type: 'W', osm_id: 1, osm_key: 'leisure', osm_value: 'golf_course' }, geometry: { coordinates: [-117.25, 32.9] } },
        { properties: { osm_type: 'N', osm_id: 2, osm_key: 'amenity', osm_value: 'restaurant' }, geometry: { coordinates: [-117.25, 32.9] } },
      ],
    })], calls),
  });
  assertEquals(results.map((r) => r.properties?.osm_id), [1]);
  const url = new URL(calls[0].url);
  assertEquals(url.origin + url.pathname, 'https://photon.komoot.io/api/');
  assertEquals(url.searchParams.get('q'), 'torrey');
  assertEquals(url.searchParams.get('osm_tag'), 'leisure:golf_course');
  assertEquals(url.searchParams.get('lat'), '32.90');
  assertEquals(url.searchParams.get('lon'), '-117.25');
});

Deno.test('photon: no location bias without near; non-array features -> []; HTTP error throws', async () => {
  const calls: Call[] = [];
  assertEquals(await searchGolfCourses('x', { fetch: fakeFetch([json({ features: null })], calls) }), []);
  assertEquals(new URL(calls[0].url).searchParams.has('lat'), false);
  assertEquals(await searchGolfCourses('x', { fetch: fakeFetch([json(null)], calls) }), []);
  await assertRejects(() => searchGolfCourses('x', { fetch: fakeFetch([json({}, 500)], calls) }), Error, 'Photon HTTP 500');
});
