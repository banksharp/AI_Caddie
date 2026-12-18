import { assertEquals, assert } from 'jsr:@std/assert@1';
import { bagFromClubs } from '../../_shared/ai.ts';
import {
  buildPrompt, candidateClubs, candidateHint, hazardLine, normalizeAdvice, parseShotRequest,
} from '../../shot-recommendation/prompt.ts';

const CLUBS = {
  Driver: 250, '3-Wood': 225, '5-Iron': 180, '6-Iron': 168, '7-Iron': 155, '8-Iron': 145,
  '9-Iron': 133, PW: 120, SW: '90', LW: 0, Hybrid: 'n/a', Putter: -1,
};

Deno.test('candidateClubs: clubs within ±12 yds, closest first, max 3', () => {
  const bag = bagFromClubs(CLUBS);
  assertEquals(candidateClubs(bag, 156).map((c) => c.name), ['7-Iron', '8-Iron', '6-Iron']);
  assertEquals(candidateClubs(bag, 162).map((c) => c.name), ['6-Iron', '7-Iron']);
});

Deno.test('candidateClubs: falls back to nearest two when fewer than two in window', () => {
  const bag = bagFromClubs(CLUBS);
  // Only Driver is within 12 of 245 → nearest two overall
  assertEquals(candidateClubs(bag, 245).map((c) => c.name), ['Driver', '3-Wood']);
  // Nothing within 12 of 40
  assertEquals(candidateClubs(bag, 40).map((c) => c.name), ['SW', 'PW']);
  assertEquals(candidateClubs([], 100), []);
});

Deno.test('candidateHint is labelled as a hint', () => {
  const hint = candidateHint(bagFromClubs(CLUBS), 156);
  assert(hint.startsWith('Hint'));
  assert(hint.includes('7-Iron (155)'));
  assertEquals(candidateHint([], 156), '');
});

Deno.test('hazardLine formats reach/carry', () => {
  assertEquals(
    hazardLine({ kind: 'water', side: 'right', reach_yds: 140, carry_yds: 162, lateral_yds: null, in_play: true }),
    'Water, right, 140 to reach / 162 to carry, in play',
  );
});

Deno.test('parseShotRequest validates per contract', () => {
  const good = {
    distance_to_pin_yds: 156, distance_to_front_yds: 148, distance_to_back_yds: 165,
    hole: { number: 7, par: 4, length_yds: 412 }, shot_number: 2, lie: 'fairway',
    wind: { direction: 'into', strength_mph: 10 }, elevation: 'flat',
    hazards: [{ kind: 'water', side: 'right', reach_yds: 140, carry_yds: 162, lateral_yds: 12, in_play: true }],
    gps_accuracy_yds: 4, source: 'osm',
  };
  const ok = parseShotRequest(good);
  assert(ok.ok);
  if (ok.ok) assertEquals(ok.value.hazards.length, 1);

  assert(parseShotRequest({ distance_to_pin_yds: 156 }).ok);
  assertEquals(parseShotRequest({}).ok, false);
  assertEquals(parseShotRequest({ distance_to_pin_yds: 701 }).ok, false);
  assertEquals(parseShotRequest({ ...good, lie: 'cart_path' }).ok, false);
  assertEquals(parseShotRequest({ ...good, wind: { direction: 'into', strength_mph: 80 } }).ok, false);
  assertEquals(parseShotRequest({ ...good, hazards: Array(9).fill(good.hazards[0]) }).ok, false);
  assertEquals(parseShotRequest({ ...good, source: 'gps' }).ok, false);
  assertEquals(parseShotRequest([]).ok, false);
});

Deno.test('buildPrompt and normalizeAdvice enforce bag and ranges', () => {
  const bag = bagFromClubs(CLUBS);
  const parsed = parseShotRequest({ distance_to_pin_yds: 156 });
  assert(parsed.ok);
  if (!parsed.ok) return;
  const prompt = buildPrompt(parsed.value, bag);
  assert(prompt.indexOf('Driver') < prompt.indexOf('SW'));
  assert(prompt.includes('set playsLikeYds equal to carryNeededYds'));

  const out = normalizeAdvice({
    club: 'seven iron', alternateClub: '6-iron', shotType: 'blast',
    target: { description: 'Center', aimSide: 'left', aimOffsetYds: 200 },
    carryNeededYds: 2000, playsLikeYds: 170, playsLikeNotes: ['x'],
    hazardsInPlay: [], risk: { level: 'medium', bailout: 'Left', notes: '' },
    why: ['a', 'b', 'c', 'd', 'e', 'f'],
  }, bag, parsed.value);
  assertEquals(out.club, 'Driver'); // carry clamped to 750, nearest = Driver (no exact match)
  assertEquals(out.alternateClub, '6-Iron');
  assertEquals(out.shotType, 'full');
  assertEquals(out.target.aimOffsetYds, 60);
  assertEquals(out.carryNeededYds, 750);
  assertEquals(out.playsLikeYds, 750); // no wind/elevation → equals carry
  assertEquals(out.playsLikeNotes, []);
  assertEquals(out.why.length, 5);
});

import type { ShotRequest } from '../../shot-recommendation/prompt.ts';

Deno.test('parseShotRequest: every field rejects bad values with its own message', () => {
  const base = { distance_to_pin_yds: 150 };
  const cases: [Record<string, unknown>, string][] = [
    [{ distance_to_front_yds: 0 }, 'distance_to_front_yds'],
    [{ distance_to_back_yds: 'x' }, 'distance_to_back_yds'],
    [{ hole: [] }, 'hole must be an object'],
    [{ hole: 'x' }, 'hole must be an object'],
    [{ hole: { number: 37 } }, 'hole.number'],
    [{ hole: { par: 2 } }, 'hole.par'],
    [{ hole: { length_yds: 0 } }, 'hole.length_yds'],
    [{ shot_number: 21 }, 'shot_number'],
    [{ lie: 'water' }, 'lie must be one of'],
    [{ wind: [] }, 'wind must be an object'],
    [{ wind: 'x' }, 'wind must be an object'],
    [{ wind: { direction: 'up' } }, 'wind.direction'],
    [{ wind: { direction: 'into', strength_mph: 51 } }, 'wind.strength_mph'],
    [{ elevation: 'steep' }, 'elevation must be one of'],
    [{ hazards: {} }, 'hazards must be an array'],
    [{ hazards: Array(9).fill({ kind: 'bunker' }) }, 'at most 8'],
    [{ hazards: [null] }, 'hazards[0] must be an object'],
    [{ hazards: [[]] }, 'hazards[0] must be an object'],
    [{ hazards: [{ kind: 'tree' }] }, 'hazards[0].kind'],
    [{ hazards: [{ kind: 'bunker', reach_yds: -1 }] }, 'hazards[0].reach_yds'],
    [{ hazards: [{ kind: 'bunker', carry_yds: 1001 }] }, 'hazards[0].carry_yds'],
    [{ hazards: [{ kind: 'bunker', lateral_yds: -1001 }] }, 'hazards[0].lateral_yds'],
    [{ hazards: [{ kind: 'bunker', in_play: 'yes' }] }, 'hazards[0].in_play'],
    [{ gps_accuracy_yds: -1 }, 'gps_accuracy_yds'],
    [{ source: 'satellite' }, 'source must be one of'],
  ];
  for (const [extra, msg] of cases) {
    const r = parseShotRequest({ ...base, ...extra });
    assert(!r.ok && r.detail.includes(msg), `${JSON.stringify(extra)} -> ${JSON.stringify(r)}`);
  }
  assertEquals(parseShotRequest([]).ok, false);
  assertEquals(parseShotRequest(null).ok, false);
  assertEquals(parseShotRequest({ distance_to_pin_yds: 701 }).ok, false);
});

Deno.test('parseShotRequest: optional fields default, wind calm normalization, empty enums', () => {
  const r = parseShotRequest({ distance_to_pin_yds: '150.4', lie: '', hole: null, wind: { direction: 'into', strength_mph: 0 }, hazards: [{ kind: 'OB', side: '  ' }] });
  assert(r.ok);
  if (!r.ok) return;
  assertEquals(r.value.distance_to_pin_yds, 150);
  assertEquals([r.value.lie, r.value.hole, r.value.wind], [null, { number: null, par: null, length_yds: null }, { direction: 'calm', strength_mph: 0 }]);
  assertEquals(r.value.hazards[0], { kind: 'ob', side: null, reach_yds: null, carry_yds: null, lateral_yds: null, in_play: false });
  const calm = parseShotRequest({ distance_to_pin_yds: 150, wind: { direction: 'calm', strength_mph: 20 } });
  assert(calm.ok && calm.value.wind!.strength_mph === 0);
});

const req = (p: Partial<ShotRequest> = {}): ShotRequest => ({
  distance_to_pin_yds: 150, distance_to_front_yds: null, distance_to_back_yds: null,
  hole: { number: null, par: null, length_yds: null }, shot_number: null, lie: null, wind: null, elevation: null,
  hazards: [], gps_accuracy_yds: null, source: null, aim_point: null, distance_to_green_yds: null, ...p,
});

Deno.test('buildPrompt: minimal request says what is not given', () => {
  const p = buildPrompt(req(), bagFromClubs(CLUBS));
  for (const s of ['- Lie: not given', '- Wind: not given', '- Elevation: not given', '- none known', 'set playsLikeYds equal to carryNeededYds', '- Distance (GPS, yards): center 150\n']) {
    assert(p.includes(s), s);
  }
  assert(!p.includes('- Hole'));
  assert(!p.includes('GPS accuracy'));
  assertEquals(buildPrompt(req({ wind: { direction: 'calm', strength_mph: 0 } }), []).includes('- Wind: calm'), true);
});

Deno.test('buildPrompt: full request, sources, elevation and green depth', () => {
  const full = req({
    hole: { number: 7, par: 4, length_yds: 412 }, shot_number: 2, distance_to_front_yds: 140, distance_to_back_yds: 160,
    lie: 'deep_rough', elevation: 'uphill', gps_accuracy_yds: 5, source: 'user_pin',
    hazards: [{ kind: 'bunker', side: null, reach_yds: null, carry_yds: null, lateral_yds: -8, in_play: false }],
  });
  const p = buildPrompt(full, bagFromClubs(CLUBS));
  for (const s of ['- Hole 7, par 4, 412 yds, shot 2', 'front 140 / center 150 / back 160 (green is 20 yds deep)', '- Lie: deep rough', '- Elevation: uphill', '±5 yds', 'tapping the map', 'Give playsLikeYds as an estimate', 'Bunker, 8 yds off the line, probably not in play']) {
    assert(p.includes(s), s);
  }
  assert(buildPrompt(req({ source: 'manual', distance_to_front_yds: 150, distance_to_back_yds: 150 }), []).includes('entered manually'));
  assert(!buildPrompt(req({ distance_to_front_yds: 150, distance_to_back_yds: 150 }), []).includes('deep)'));
  assert(buildPrompt(req({ elevation: 'flat' }), []).includes('set playsLikeYds equal'));
  assert(buildPrompt(req({ wind: { direction: 'into_left', strength_mph: 12 } }), []).includes('- Wind: 12 mph, into, from the left'));
});

Deno.test('parseShotRequest: a target tapped on the map (aim_point) with the green distance', () => {
  const r = parseShotRequest({ distance_to_pin_yds: 182, aim_point: 'map_target', distance_to_green_yds: 150.2 });
  assert(r.ok);
  if (!r.ok) return;
  assertEquals([r.value.aim_point, r.value.distance_to_green_yds], ['map_target', 150]);
  const plain = parseShotRequest({ distance_to_pin_yds: 150 });
  assert(plain.ok && plain.value.aim_point === null && plain.value.distance_to_green_yds === null);
  const bad = parseShotRequest({ distance_to_pin_yds: 150, aim_point: 'flag' });
  assertEquals(bad, { ok: false, detail: 'aim_point must be one of: green, map_target' });
  const far = parseShotRequest({ distance_to_pin_yds: 150, distance_to_green_yds: 900 });
  assertEquals(far, { ok: false, detail: 'distance_to_green_yds must be a number between 1 and 750' });
});

Deno.test('buildPrompt: a tapped target is the shot, not the green centre', () => {
  const p = buildPrompt(req({ distance_to_pin_yds: 182, aim_point: 'map_target', distance_to_green_yds: 150 }), bagFromClubs(CLUBS));
  for (const s of ['- Distance (GPS, yards): 182 to the spot I tapped on the map (the green centre is 150)', 'Play this shot to the spot I tapped', 'aimOffsetYds is how far left/right of that spot']) {
    assert(p.includes(s), s);
  }
  assert(!p.includes('center 182'));
  const noGreen = buildPrompt(req({ distance_to_pin_yds: 182, aim_point: 'map_target' }), []);
  assert(noGreen.includes('- Distance (GPS, yards): 182 to the spot I tapped on the map\n'));
  // Aiming at the green is the default wording.
  assert(buildPrompt(req({ aim_point: 'green' }), []).includes('- Distance (GPS, yards): center 150'));
});

Deno.test('candidateHint: empty bag gives no hint', () => {
  assertEquals(candidateHint([], 150), '');
});

Deno.test('normalizeAdvice: garbage in -> safe defaults on the bag', () => {
  const bag = bagFromClubs(CLUBS);
  for (const raw of [null, 'text', {}]) {
    const a = normalizeAdvice(raw, bag, req());
    assertEquals([a.club, a.alternateClub, a.shotType, a.target, a.carryNeededYds, a.playsLikeYds, a.risk.level, a.why, a.hazardsInPlay],
      ['7-Iron', '', 'full', { description: '', aimSide: 'center', aimOffsetYds: 0 }, 150, 150, 'medium', [], []]);
  }
  assertEquals(normalizeAdvice({}, [], req()).club, '');
});

Deno.test('normalizeAdvice: alternate from the rest of the bag; aim offsets clamped; lists filtered', () => {
  const bag = bagFromClubs(CLUBS);
  const a = normalizeAdvice({
    club: '7-iron', alternateClub: '7-Iron', target: { aimSide: 'LEFT', aimOffsetYds: 99, description: ' left edge ' },
    hazardsInPlay: [{ hazard: 'Water', note: ' short ' }, { hazard: '' }, null], why: ['a', '', 3, 'b'],
    playsLikeYds: 170, playsLikeNotes: ['wind'], risk: { level: 'HIGH', bailout: ' right ', notes: 1 },
  }, bag, req({ wind: { direction: 'into', strength_mph: 10 } }));
  assertEquals([a.club, a.alternateClub, a.target, a.playsLikeYds, a.playsLikeNotes], ['7-Iron', '6-Iron', { description: 'left edge', aimSide: 'left', aimOffsetYds: 60 }, 170, ['wind']]);
  assertEquals([a.hazardsInPlay, a.why, a.risk], [[{ hazard: 'Water', note: 'short' }], ['a', 'b'], { level: 'high', bailout: 'right', notes: '' }]);
  assertEquals(normalizeAdvice({ alternateClub: 'x' }, [{ name: 'PW', yds: 120 }], req()).alternateClub, '');
  assertEquals(normalizeAdvice({ playsLikeYds: 999 }, bag, req({ elevation: 'downhill' })).playsLikeYds, 750);
});
