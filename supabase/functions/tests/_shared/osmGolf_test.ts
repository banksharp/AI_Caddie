import { assert, assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { assembleRings, boundaryFromElement, parseGolfFeatures, rowToCourseHole } from '../../_shared/osmGolf.ts';
import { haversineMeters, type LatLng, toLocal } from '../../_shared/geo.ts';
import type { OverpassElement } from '../../_shared/overpass.ts';
import wellMapped from '../fixtures/well_mapped_3_holes.json' with { type: 'json' };
import greensOnly from '../fixtures/greens_only.json' with { type: 'json' };
import empty from '../fixtures/empty.json' with { type: 'json' };
import duplicates from '../fixtures/duplicate_hole_numbers.json' with { type: 'json' };

const P = toLocal([33, -117]);
const xy = (p: LatLng | null) => {
  const [x, y] = P.project(p!);
  return [Math.round(x), Math.round(y)];
};
const els = (f: { elements: unknown[] }) => f.elements as OverpassElement[];

function parseWellMapped() {
  const elements = els(wellMapped);
  const boundaryEl = elements.find((e) => e.id === 1000);
  return parseGolfFeatures(elements, boundaryFromElement(boundaryEl), 'w1000');
}

Deno.test('well-mapped course: three holes, partial status, unassigned practice green', () => {
  const r = parseWellMapped();
  assertEquals(r.status, 'partial'); // < 9 holes with greens
  assertEquals(r.holes.map((h) => h.hole_number), [1, 2, 3]); // ref "A" skipped
  assertEquals(r.holes.every((h) => h.loop_key === ''), true);
  assertEquals(r.unassignedGreens.map((g) => g.id), ['w204']); // w205 is outside the boundary
});

Deno.test('hole 1: pin overrides green center, farthest tee, hazards, fairway', () => {
  const h = parseWellMapped().holes[0];
  assertEquals(h.par, 4);
  assertEquals(h.handicap, 5);
  assertEquals(h.osm_way_id, 101);
  assertEquals(xy([h.green_center_lat!, h.green_center_lng!]), [25, 372]); // pin node 301
  assertEquals(xy([h.tee_lat!, h.tee_lng!]), [0, -10]); // tee 401 is farther from green than 402
  assertEquals(h.tees.length, 2);
  // Front/back on the green square x 5..35, y 355..385 along the ray from (0,200) through the pin.
  const [fx, fy] = xy([h.green_front_lat!, h.green_front_lng!]);
  const [bx, by] = xy([h.green_back_lat!, h.green_back_lng!]);
  assert(fy < 372 && by > 372, `front ${fx},${fy} back ${bx},${by}`);
  assertEquals(fy, 355);
  assertEquals(by, 385);
  const kinds = h.hazards.map((z) => `${z.id}:${z.kind}`).sort();
  assertEquals(kinds, ['r601:lateral_water', 'w501:bunker']); // natural=water w602 is far away
  assertEquals(h.hazards.find((z) => z.id === 'w501')!.name, 'Big Bertha');
  assertEquals(h.fairways.length, 1);
  // Length from the line: 200 m + hypot(20, 170) m.
  assertEquals(h.length_yds, Math.round((200 + Math.hypot(20, 170)) / 0.9144));
});

Deno.test('hole 2: reversed line is re-oriented tee -> green; OB within 40 m', () => {
  const h = parseWellMapped().holes[1];
  assertEquals(xy(h.hole_line![0]), [200, 250]);
  assertEquals(xy(h.hole_line![h.hole_line!.length - 1]), [200, 400]);
  assertEquals(xy([h.tee_lat!, h.tee_lng!]), [200, 250]); // no tee polygon -> line start
  assertEquals(h.tees, []);
  assertEquals(h.length_yds, Math.round(150 / 0.9144));
  assertEquals(h.hazards.map((z) => `${z.id}:${z.kind}`), ['w801:ob']);
});

Deno.test('hole 3: green matched by proximity (line ends short of it), dist tag ignored', () => {
  const h = parseWellMapped().holes[2];
  assertEquals(h.par, 5);
  assert(h.green_polygon !== null);
  assertEquals(xy([h.green_center_lat!, h.green_center_lng!]), [450, 505]);
  assert(h.green_front_lat !== null && h.green_back_lat !== null);
  const front: LatLng = [h.green_front_lat!, h.green_front_lng!];
  const back: LatLng = [h.green_back_lat!, h.green_back_lng!];
  const from = h.hole_line![1];
  assert(haversineMeters(from, front) < haversineMeters(from, back));
  assert(h.length_yds !== 999);
});

Deno.test('greens-only course: no holes, all greens unassigned, partial', () => {
  const r = parseGolfFeatures(els(greensOnly), null);
  assertEquals(r.holes, []);
  assertEquals(r.unassignedGreens.length, 3);
  assertEquals(r.status, 'partial');
  const c = xy(r.unassignedGreens.find((g) => g.id === 'w12')!.center);
  assertEquals(c, [300, 0]);
});

Deno.test('empty course: none', () => {
  const r = parseGolfFeatures(els(empty), null);
  assertEquals(r, { holes: [], unassignedGreens: [], status: 'none' });
});

Deno.test('duplicate hole numbers without loop tags are split into loops A and B', () => {
  const r = parseGolfFeatures(els(duplicates), null);
  assertEquals(r.holes.length, 6);
  const a = r.holes.filter((h) => h.loop_key === 'A');
  const b = r.holes.filter((h) => h.loop_key === 'B');
  assertEquals(a.map((h) => h.hole_number), [1, 2, 3]);
  assertEquals(b.map((h) => h.hole_number), [1, 2, 3]);
  // Loop A is seeded by the lower OSM id (1001..1003, at x 0..200).
  assertEquals(a.map((h) => h.osm_way_id), [1001, 1002, 1003]);
  assertEquals(b.map((h) => h.osm_way_id), [2001, 2002, 2003]);
  assertEquals(r.unassignedGreens, []);
});

Deno.test('a single stray duplicate is deduplicated, preferring the hole with a green', () => {
  const elements = [...els(wellMapped)];
  const stray = structuredClone(elements.find((e) => e.id === 101)!);
  stray.id = 50; // lower id, but far from any green
  stray.geometry = stray.geometry!.map((g) => g && ({ lat: g.lat - 0.002, lon: g.lon }));
  elements.push(stray);
  const r = parseGolfFeatures(elements, null);
  const ones = r.holes.filter((h) => h.hole_number === 1);
  assertEquals(ones.length, 1);
  assertEquals(ones[0].osm_way_id, 101);
  assertEquals(ones[0].loop_key, '');
});

Deno.test('explicit golf:course:name becomes loop_key', () => {
  const elements = els(wellMapped).map((e) =>
    e.id === 101 ? { ...e, tags: { ...e.tags, 'golf:course:name': 'North' } } : e
  );
  const r = parseGolfFeatures(elements, null);
  assertEquals(r.holes.find((h) => h.osm_way_id === 101)!.loop_key, 'North');
});

Deno.test("a neighbouring course's hole that crosses the boundary is left out", () => {
  const geom = (pts: [number, number][]) => pts.map((p) => {
    const [lat, lon] = P.unproject(p);
    return { lat, lon };
  });
  const hole = (id: number, ref: string, pts: [number, number][]): OverpassElement => (
    { type: 'way', id, tags: { golf: 'hole', ref }, geometry: geom(pts) }
  );
  const boundary = boundaryFromElement({ type: 'way', id: 1, geometry: geom([[0, 0], [400, 0], [400, 400], [0, 400], [0, 0]]) });
  const r = parseGolfFeatures([
    hole(10, '1', [[50, 50], [50, 350]]),
    hole(11, '2', [[390, 50], [420, 350]]), // drifts 20 m outside: within the buffer
    hole(12, '1', [[-100, 200], [300, 200]]), // midpoint inside, tee 100 m outside
  ], boundary);
  assertEquals(r.holes.map((h) => h.osm_way_id), [10, 11]);
});

Deno.test('duplicate hole numbers are split by course name in the hole names', () => {
  const line = (x: number) => [[x, 0], [x, 300]].map((p) => {
    const [lat, lon] = P.unproject(p as [number, number]);
    return { lat, lon };
  });
  // The two courses interleave east to west, so position alone would mix them up.
  const holes = (names: (n: number) => [string, string]): OverpassElement[] =>
    [1, 2, 3].flatMap((n) => names(n).map((name, i): OverpassElement => (
      { type: 'way', id: n * 10 + i, tags: { golf: 'hole', ref: String(n), name }, geometry: line((n * 2 + (n % 2 ? i : 1 - i)) * 100) }
    )));
  const r = parseGolfFeatures(holes((n) => [`Stadium ${n}`, `Valley Hole #${n}`]), null);
  assertEquals(r.holes.map((h) => `${h.loop_key} ${h.hole_number}`), ['Stadium 1', 'Stadium 2', 'Stadium 3', 'Valley 1', 'Valley 2', 'Valley 3']);
  // Names without a course ("Hole 3") fall back to clustering by position.
  const generic = parseGolfFeatures(holes((n) => [`Hole ${n}`, `Hole ${n}`]), null);
  assertEquals([...new Set(generic.holes.map((h) => h.loop_key))], ['A', 'B']);
});

Deno.test('assembleRings joins split outer ways', () => {
  const rings = assembleRings([[[0, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [1, 1]]]);
  assertEquals(rings.length, 1);
  assertEquals(rings[0].length, 5);
  assertEquals(rings[0][0], rings[0][4]);
});

Deno.test('rowToCourseHole maps DB rows to the contract shape', () => {
  const row = parseWellMapped().holes[1];
  const hole = rowToCourseHole(row);
  assertEquals(hole.hole_number, 2);
  assertEquals(hole.loop_key, '');
  assertEquals(hole.source, 'osm');
  assertEquals(hole.tee, [row.tee_lat!, row.tee_lng!]);
  assertEquals(hole.line, row.hole_line);
  assertEquals(hole.green.polygon, row.green_polygon);
  assertEquals(Object.keys(hole).sort(), ['green', 'handicap', 'hazards', 'hole_number', 'length_yds', 'line', 'loop_key', 'par', 'source', 'tee']);
  const bare = rowToCourseHole({ hole_number: 4, tee_lat: null, tee_lng: null } as never);
  assertEquals(bare.tee, null);
  assertEquals(bare.green, { center: null, front: null, back: null, polygon: null });
  assertAlmostEquals(hole.length_yds!, 164, 0.5);
});

// ── Synthetic maps in local meters (x east, y north) around P's origin ──
const g = (pts: [number, number][]) => pts.map((p) => {
  const [lat, lon] = P.unproject(p);
  return { lat, lon };
});
const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const way = (id: number, tags: Record<string, string>, pts: [number, number][]): OverpassElement => ({ type: 'way', id, tags, geometry: g(pts) });
const node = (id: number, tags: Record<string, string>, p?: [number, number]): OverpassElement => {
  if (!p) return { type: 'node', id, tags };
  const [lat, lon] = P.unproject(p);
  return { type: 'node', id, tags, lat, lon };
};
const holeWay = (id: number, ref: string, pts: [number, number][], extra: Record<string, string> = {}) => way(id, { golf: 'hole', ref, ...extra }, pts);

Deno.test('boundaryFromElement: ways need 3 points; relations use outer/unnamed members; nodes have none', () => {
  assertEquals(boundaryFromElement(null), null);
  assertEquals(boundaryFromElement(way(1, {}, [[0, 0], [1, 1]])), null);
  assertEquals(boundaryFromElement({ type: 'way', id: 1 }), null);
  assertEquals(boundaryFromElement(node(1, {}, [0, 0])), null);
  assertEquals(boundaryFromElement({ type: 'relation', id: 1 }), null);
  const rel: OverpassElement = {
    type: 'relation', id: 2, members: [
      { type: 'way', ref: 1, role: 'outer', geometry: g([[0, 0], [100, 0], [100, 100]]) },
      { type: 'way', ref: 2, role: '', geometry: [...g([[100, 100], [0, 100]]), null, ...g([[0, 0]])] },
      { type: 'way', ref: 3, role: 'inner', geometry: g(rect(10, 10, 20, 20)) },
      { type: 'node', ref: 4, role: 'outer' },
    ],
  };
  assertEquals(boundaryFromElement(rel)!.length, 1);
});

Deno.test('assembleRings: reverses ways to join them; keeps open chains of 3+ points; drops short ones', () => {
  const rings = assembleRings([[[0, 0], [0, 1]], [[1, 1], [0, 1]], [[1, 1], [0, 0]]]);
  assertEquals(rings, [[[0, 0], [0, 1], [1, 1], [0, 0]]]);
  assertEquals(assembleRings([[[0, 0], [0, 1], [0, 2]], [[5, 5], [6, 6]], [[9, 9]]]), [[[0, 0], [0, 1], [0, 2]]]);
  assertEquals(assembleRings([]), []);
});

Deno.test('feature extraction: odd elements are ignored rather than breaking the parse', () => {
  const r = parseGolfFeatures([
    node(1, { golf: 'pin' }), // no position
    node(2, { golf: 'green' }, [0, 0]), // node greens are not areas
    way(3, { golf: 'pin' }, rect(0, 0, 5, 5)),
    way(4, { golf: 'green' }, [[0, 0], [1, 1]]), // too few points
    holeWay(5, '1', [[0, 0]]), // one point
    { type: 'relation', id: 6, tags: { golf: 'hole', ref: '2' } },
    { type: 'way', id: 7 },
    way(8, { golf: 'clubhouse' }, rect(0, 0, 5, 5)),
    holeWay(9, '40', [[0, 0], [0, 300]]), // ref out of range
    holeWay(10, 'x', [[0, 0], [0, 300]]),
    way(11, { leisure: 'golf_course' }, rect(-1000, -1000, 1000, 1000)),
  ], null, 'w11');
  assertEquals([r.holes, r.unassignedGreens, r.status], [[], [], 'none']);
});

Deno.test('multipolygon features: one feature per outer ring with stable ids', () => {
  const rel: OverpassElement = {
    type: 'relation', id: 50, tags: { golf: 'green' }, members: [
      { type: 'way', ref: 1, role: 'outer', geometry: g(rect(0, 0, 10, 10)) },
      { type: 'way', ref: 2, role: 'outer', geometry: g(rect(50, 50, 60, 60)) },
    ],
  };
  assertEquals(parseGolfFeatures([rel], null).unassignedGreens.map((u) => u.id), ['r50', 'r50-2']);
});

Deno.test('hole details: single ray hit, tee areas and points, hazard kinds, OB lines, length bounds', () => {
  const r = parseGolfFeatures([
    holeWay(1, '1', [[0, 0], [0, 200], [0, 302]], { par: '9', handicap: '0' }),
    way(2, { golf: 'green' }, rect(-15, 290, 15, 320)), // last segment starts outside, ends inside
    way(3, { golf: 'tee' }, rect(-5, -10, 5, 0)),
    node(4, { golf: 'tee' }, [0, -30]),
    way(5, { golf: 'lateral_water_hazard', name: 'Creek' }, rect(10, 100, 30, 120)),
    way(6, { golf: 'water_hazard' }, rect(-30, 100, -10, 120)),
    way(7, { natural: 'water' }, rect(-20, 325, 20, 335)), // near the green only
    way(8, { golf: 'out_of_bounds' }, [[20, 0], [20, 300]]),
    way(9, { golf: 'out_of_bounds' }, [[500, 0], [500, 300]]), // far away
    holeWay(10, '2', [[1000, 0], [1000, 10]]), // 10 m: too short for a length
    holeWay(11, '3', [[2000, 0], [2000, 1000]]), // too long
  ], null);
  const [h1, h2, h3] = r.holes;
  assertEquals([h1.par, h1.handicap], [null, null]);
  assertEquals(h1.green_front_lat !== null && h1.green_back_lat !== null, true);
  assertEquals(xy([h1.tee_lat!, h1.tee_lng!]), [0, -30]); // the farther of the two tees
  assertEquals(h1.tees.length, 2);
  assertEquals(h1.hazards.map((h) => [h.kind, h.name]).sort(), [['lateral_water', 'Creek'], ['ob', null], ['water', null], ['water', null]]);
  assertEquals([h2.length_yds, h3.length_yds], [null, null]);

  // A line whose second-to-last point is already on the green: only the back edge is found.
  const inside = parseGolfFeatures([holeWay(1, '1', [[0, 0], [0, 295], [0, 305]]), way(2, { golf: 'green' }, rect(-15, 290, 15, 320))], null).holes[0];
  assertEquals([inside.green_front_lat, inside.green_back_lat !== null], [null, true]);
});

Deno.test('nested greens: the smallest containing green wins; big outlines are simplified', () => {
  const circle: [number, number][] = Array.from({ length: 400 }, (_, i) => {
    const a = (i / 400) * 2 * Math.PI;
    return [Math.cos(a) * 40 + Math.sin(a * 97) * 4, 300 + Math.sin(a) * 40];
  });
  const r = parseGolfFeatures([
    holeWay(1, '1', [[0, 0], [0, 300]]),
    way(2, { golf: 'green' }, [...circle, circle[0]]),
    way(3, { golf: 'green' }, rect(-5, 295, 5, 305)),
  ], null);
  assertEquals(r.holes[0].green_polygon!.length, 5);
  assert(r.unassignedGreens[0].polygon.length <= 80);
});

Deno.test('duplicates of one hole: a hole with a green beats one without; then the lowest id', () => {
  const green = way(9, { golf: 'green' }, rect(-15, 290, 15, 320));
  const pick = (els: OverpassElement[]) => parseGolfFeatures([...els, green], null).holes.map((h) => h.osm_way_id);
  assertEquals(pick([holeWay(5, '1', [[500, 0], [500, 300]]), holeWay(7, '1', [[0, 0], [0, 300]])]), [7]);
  assertEquals(pick([holeWay(7, '1', [[0, 0], [0, 300]]), holeWay(5, '1', [[500, 0], [500, 300]])]), [7]);
  assertEquals(pick([holeWay(7, '1', [[0, 0], [0, 300]]), holeWay(5, '1', [[0, 10], [0, 305]])]), [5]);
});

Deno.test('status is ready with 9+ holes that have greens', () => {
  const els: OverpassElement[] = [];
  for (let n = 1; n <= 9; n++) {
    const x = n * 200;
    els.push(holeWay(n, String(n), [[x, 0], [x, 300]]), way(100 + n, { golf: 'green' }, rect(x - 15, 290, x + 15, 320)));
  }
  assertEquals(parseGolfFeatures(els, null).status, 'ready');
});

Deno.test('hole names: "Hole 3"/"No. 3" prefixes and mismatched numbers do not name a loop', () => {
  const line = (x: number) => [[x, 0], [x, 300]] as [number, number][];
  const holes = (name: (n: number, i: number) => string) =>
    [1, 2, 3].flatMap((n) => [0, 1].map((i) => holeWay(n * 10 + i, String(n), line(i * 2000 + n * 100), { name: name(n, i) })));
  // "North No. 3" -> "North"; but one name with the wrong number falls back to clustering.
  const named = parseGolfFeatures(holes((n, i) => `${i ? 'South' : 'North'} No. ${n}`), null);
  assertEquals([...new Set(named.holes.map((h) => h.loop_key))], ['North', 'South']);
  const wrong = parseGolfFeatures(holes((n, i) => (n === 2 && i ? 'South 5' : `${i ? 'South' : 'North'} ${n}`)), null);
  assertEquals([...new Set(wrong.holes.map((h) => h.loop_key))], ['A', 'B']);
  const bare = parseGolfFeatures(holes((n) => `#${n}`), null);
  assertEquals([...new Set(bare.holes.map((h) => h.loop_key))], ['A', 'B']);
});

Deno.test('nested greens: the smaller one wins in either order', () => {
  const big = way(2, { golf: 'green' }, rect(-30, 280, 30, 330));
  const small = way(3, { golf: 'green' }, rect(-5, 295, 5, 305));
  const line = holeWay(1, '1', [[0, 0], [0, 300]]);
  for (const els of [[line, big, small], [line, small, big]]) {
    assertEquals(parseGolfFeatures(els, null).unassignedGreens.map((u) => u.id), ['w2']);
  }
});

Deno.test('the boundary element itself is never a feature, even when it carries golf tags', () => {
  const r = parseGolfFeatures([way(11, { leisure: 'golf_course', golf: 'green' }, rect(-1000, -1000, 1000, 1000))], null, 'w11');
  assertEquals(r.unassignedGreens, []);
});
