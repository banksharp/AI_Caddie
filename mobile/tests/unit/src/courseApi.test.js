import {
  searchCourses, getCourseDetail, getUserPins, saveUserPin, buildHoleModels, loopKeysOf, holesForRound, holeKey,
} from '../../../src/courseApi';
import { supabase, onQuery, queries, functionsError } from '../../helpers/supabaseMock';
import { PEBBLE_COURSE, PEBBLE_HOLES } from '../../fixtures/pebbleBeach';

const invoke = supabase.functions;

describe('searchCourses', () => {
  it('rounds coordinates to 2 decimals and trims the query', async () => {
    invoke.invoke.mockResolvedValueOnce({ data: { courses: [{ id: 1 }], degraded: false }, error: null });
    expect(await searchCourses({ lat: 32.89712, lng: -117.24551, query: '  torrey ' })).toEqual({ courses: [{ id: 1 }], degraded: false });
    expect(invoke.invoke).toHaveBeenCalledWith('course-search', { body: { lat: 32.9, lng: -117.25, query: 'torrey' } });
  });

  it('omits missing coordinates and blank queries; tolerates empty data', async () => {
    invoke.invoke.mockResolvedValueOnce({ data: null, error: null });
    expect(await searchCourses({ lat: 1, query: '  ' })).toEqual({ courses: [], degraded: false });
    expect(invoke.invoke).toHaveBeenLastCalledWith('course-search', { body: {} });
    invoke.invoke.mockResolvedValueOnce({ data: { degraded: true }, error: null });
    expect(await searchCourses()).toEqual({ courses: [], degraded: true });
  });

  it('a degraded 503 still returns the cached courses', async () => {
    invoke.invoke.mockResolvedValueOnce({ data: null, error: functionsError(503, { degraded: true, courses: [{ id: 2 }], detail: 'busy' }) });
    expect(await searchCourses({ query: 'ab' })).toEqual({ courses: [{ id: 2 }], degraded: true, detail: 'busy' });
  });

  it('429 gets a friendly message; other errors use the detail or the message', async () => {
    invoke.invoke.mockResolvedValueOnce({ data: null, error: functionsError(429, { detail: 'x' }) });
    await expect(searchCourses({ query: 'ab' })).rejects.toThrow('Too many searches. Wait a moment and try again.');
    invoke.invoke.mockResolvedValueOnce({ data: null, error: functionsError(400, { detail: 'query must be 2-80 characters' }) });
    await expect(searchCourses({ query: 'ab' })).rejects.toThrow('query must be 2-80 characters');
    invoke.invoke.mockResolvedValueOnce({ data: null, error: functionsError(500) });
    await expect(searchCourses({ query: 'ab' })).rejects.toThrow('Edge Function returned a non-2xx status code');
    invoke.invoke.mockResolvedValueOnce({ data: null, error: functionsError(503, { degraded: true, courses: null }) });
    await expect(searchCourses({ query: 'ab' })).rejects.toThrow('Edge Function returned a non-2xx status code');
  });
});

describe('getCourseDetail', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('normalizes the response', async () => {
    invoke.invoke.mockResolvedValueOnce({ data: { course: { id: 1 }, status: 'ready', holes: [{ hole_number: 1 }], unassigned_greens: [{}], attribution: 'OSM' }, error: null });
    expect(await getCourseDetail(1)).toEqual({ course: { id: 1 }, status: 'ready', holes: [{ hole_number: 1 }], unassigned_greens: [{}], attribution: 'OSM' });
    invoke.invoke.mockResolvedValueOnce({ data: null, error: null });
    expect(await getCourseDetail(1)).toEqual({ course: null, status: 'none', holes: [], unassigned_greens: [], attribution: undefined });
  });

  it('asks for refresh once, then polls while fetching (2s, 4s, 8s), reporting partial holes', async () => {
    const fetching = { data: { status: 'fetching', holes: [] }, error: null };
    invoke.invoke
      .mockResolvedValueOnce({ data: { status: 'fetching', holes: [{ hole_number: 1 }] }, error: null })
      .mockResolvedValueOnce(fetching)
      .mockResolvedValueOnce(fetching)
      .mockResolvedValueOnce(fetching);
    const onProgress = jest.fn();
    const p = getCourseDetail(5, { refresh: true, onProgress });
    for (const ms of [2000, 4000, 8000]) await jest.advanceTimersByTimeAsync(ms);
    const r = await p;
    expect(r.status).toBe('fetching');
    expect(invoke.invoke.mock.calls.map((c) => c[1].body)).toEqual([
      { course_id: 5, refresh: true }, { course_id: 5 }, { course_id: 5 }, { course_id: 5 },
    ]);
    expect(onProgress).toHaveBeenCalledTimes(1);
  });

  it('polling without onProgress is fine', async () => {
    invoke.invoke
      .mockResolvedValueOnce({ data: { status: 'fetching', holes: [{ hole_number: 1 }] }, error: null })
      .mockResolvedValueOnce({ data: { status: 'ready', holes: [] }, error: null });
    const p = getCourseDetail(5);
    await jest.advanceTimersByTimeAsync(2000);
    expect((await p).status).toBe('ready');
  });

  it('503 resolves to status error with the body; other errors throw', async () => {
    invoke.invoke.mockResolvedValueOnce({ data: null, error: functionsError(503, { detail: 'down', holes: [{ hole_number: 1 }] }) });
    expect(await getCourseDetail(1)).toMatchObject({ status: 'error', error: 'down', holes: [{ hole_number: 1 }] });
    invoke.invoke.mockResolvedValueOnce({ data: null, error: functionsError(503) });
    expect(await getCourseDetail(1)).toMatchObject({ status: 'error', error: 'Edge Function returned a non-2xx status code', holes: [] });
    invoke.invoke.mockResolvedValueOnce({ data: null, error: functionsError(404, { detail: 'Course not found' }) });
    await expect(getCourseDetail(1)).rejects.toThrow('Course not found');
    invoke.invoke.mockResolvedValueOnce({ data: null, error: functionsError(500) });
    await expect(getCourseDetail(1)).rejects.toThrow('non-2xx');
  });
});

describe('user pins', () => {
  it('getUserPins reads by course; empty and errors', async () => {
    onQuery(() => ({ data: [{ hole_number: 1 }], error: null }));
    expect(await getUserPins(3)).toEqual([{ hole_number: 1 }]);
    expect(queries[0]).toEqual({ table: 'user_hole_pins', ops: [['select', '*'], ['eq', 'course_id', 3]] });
    onQuery(() => ({ data: null, error: null }));
    expect(await getUserPins(3)).toEqual([]);
    onQuery(() => ({ data: null, error: { message: 'rls' } }));
    await expect(getUserPins(3)).rejects.toThrow('rls');
  });

  it('saveUserPin upserts on the owner key; center is required', async () => {
    await expect(saveUserPin(3, { holeNumber: 1 })).rejects.toThrow('Green center is required');
    onQuery(() => ({ data: { id: 9 }, error: null }));
    expect(await saveUserPin(3, { holeNumber: 2, center: [1, 2], tee: [3, 4] })).toEqual({ id: 9 });
    expect(queries[0].ops[0]).toEqual(['upsert', {
      course_id: 3, loop_key: '', hole_number: 2, par: null, green_center_lat: 1, green_center_lng: 2,
      green_front_lat: null, green_front_lng: null, green_back_lat: null, green_back_lng: null, tee_lat: 3, tee_lng: 4,
    }, { onConflict: 'user_id,course_id,loop_key,hole_number' }]);
    await saveUserPin(3, { loopKey: 'A', holeNumber: 2, par: 4, center: [1, 2], front: [5, 6], back: [7, 8] });
    expect(queries[1].ops[0][1]).toMatchObject({ loop_key: 'A', par: 4, green_front_lat: 5, green_back_lng: 8, tee_lat: null });
    onQuery(() => ({ data: null, error: { message: 'no' } }));
    await expect(saveUserPin(3, { holeNumber: 1, center: [1, 2] })).rejects.toThrow('no');
  });
});

describe('buildHoleModels', () => {
  const osmHole = (n, extra = {}) => ({ hole_number: n, loop_key: '', par: 4, green: { center: [1, n] }, hazards: [{ id: 'h' }], ...extra });

  it('fills a single-loop course up to its hole count with placeholders', () => {
    const m = buildHoleModels({ course: { hole_count: 9 }, holes: [osmHole(2)] }, []);
    expect(m.map((h) => [h.hole_number, h.source])).toEqual([[1, 'none'], [2, 'osm'], ...[3, 4, 5, 6, 7, 8, 9].map((n) => [n, 'none'])]);
    expect(m[1].green).toEqual({ center: [1, 2], front: null, back: null, polygon: null });
  });

  it('no data at all gives 18 placeholders; a hole beyond the count extends it', () => {
    expect(buildHoleModels(null, null)).toHaveLength(18);
    expect(buildHoleModels({ holes: [osmHole(20, { loop_key: undefined, green: undefined, hazards: null, source: 'provider' })] }, [])).toHaveLength(20);
    const m = buildHoleModels({ holes: [osmHole(20, { loop_key: undefined, green: undefined, hazards: null, source: 'provider' })] }, []);
    expect([m[19].source, m[19].hazards, m[19].green.center]).toEqual(['provider', [], null]);
  });

  it('multi-loop courses fill each loop to its highest hole', () => {
    const m = buildHoleModels({ holes: [osmHole(3, { loop_key: 'B' }), osmHole(2, { loop_key: 'A' })] }, []);
    expect(m.map((h) => `${h.loop_key}${h.hole_number}`)).toEqual(['A1', 'A2', 'B1', 'B2', 'B3']);
  });

  it('pins override green, tee and par; compute a length; pin-only holes are added; bad pins skipped', () => {
    const detail = { course: { hole_count: 2 }, holes: [osmHole(1, { tee: [0, 0], length_yds: 380 })] };
    const pins = [
      // A correction made while the map had this hole: Set green saves the hole's tee with it.
      { hole_number: 1, par: 5, green_center_lat: 2, green_center_lng: 2, green_front_lat: 1.9, green_front_lng: 2, green_back_lat: null, green_back_lng: null, tee_lat: 0, tee_lng: 0 },
      { hole_number: 2, loop_key: null, par: null, green_center_lat: 0.001, green_center_lng: 0, tee_lat: 0, tee_lng: 0 },
      { hole_number: 3, green_center_lat: null, green_center_lng: 1 },
    ];
    const [h1, h2] = buildHoleModels(detail, pins);
    expect([h1.par, h1.tee, h1.green.center, h1.green.front, h1.green.back, h1.source, h1.length_yds]).toEqual([5, [0, 0], [2, 2], [1.9, 2], null, 'user', 380]);
    expect([h2.par, h2.tee, h2.length_yds, h2.source]).toEqual([null, [0, 0], 122, 'user']);
  });

  it("a pin on one of the map's greens gets that green's outline (for front/back); a moved pin drops the old outline", () => {
    const sq = (la, ln) => [[la - 0.001, ln - 0.001], [la - 0.001, ln + 0.001], [la + 0.001, ln + 0.001], [la + 0.001, ln - 0.001]];
    const detail = {
      course: { hole_count: 3 },
      holes: [osmHole(3, { green: { center: [5, 5], polygon: sq(5, 5) } })],
      unassigned_greens: [{ id: 'w1', center: [1, 1], polygon: sq(1, 1) }, { id: 'w2', center: [2, 2] }],
    };
    const pins = [
      { hole_number: 1, green_center_lat: 1.0002, green_center_lng: 1 }, // on w1
      { hole_number: 2, green_center_lat: 3, green_center_lng: 3 }, // on no green
      { hole_number: 3, green_center_lat: 5.0001, green_center_lng: 5 }, // still on its own green
    ];
    const [h1, h2, h3] = buildHoleModels(detail, pins);
    expect(h1.green.polygon).toEqual(sq(1, 1));
    expect(h2.green.polygon).toBeNull();
    expect(h3.green.polygon).toEqual(sq(5, 5));
    const [moved] = buildHoleModels({ holes: [osmHole(1, { green: { center: [5, 5], polygon: sq(5, 5) } })] }, [{ hole_number: 1, green_center_lat: 9, green_center_lng: 9 }]);
    expect(moved.green.polygon).toBeNull();
  });

  it('a green set by hand before the course map arrived (no tee) does not replace the mapped hole (Pebble Beach, 2026-12-18)', () => {
    // On 2026-12-15 Pebble Beach had no map data, so greens were tapped by hand; hole 1's landed on
    // hole 10's green. Once the map arrived, hole 1 still pointed there.
    const hole10Green = PEBBLE_HOLES[9].green.center;
    const standIn = { hole_number: 1, par: 4, green_center_lat: hole10Green[0], green_center_lng: hole10Green[1], tee_lat: null, tee_lng: null };
    const [h1] = buildHoleModels({ course: PEBBLE_COURSE, holes: PEBBLE_HOLES }, [standIn]);
    expect([h1.source, h1.tee, h1.green.center, h1.length_yds]).toEqual(['osm', PEBBLE_HOLES[0].tee, PEBBLE_HOLES[0].green.center, 382]);
    // Holes the map has no tee or green for still take the hand-set green.
    const noTee = { ...PEBBLE_HOLES[0], tee: null };
    expect(buildHoleModels({ holes: [noTee] }, [standIn])[0].green.center).toEqual(hole10Green);
    const noGreen = { ...PEBBLE_HOLES[0], green: { center: null } };
    expect(buildHoleModels({ holes: [noGreen] }, [standIn])[0].green.center).toEqual(hole10Green);
  });

  it('a pin without a tee on a hole without a tee keeps length unknown', () => {
    const [h] = buildHoleModels({ course: { hole_count: 1 }, holes: [] }, [{ hole_number: 1, green_center_lat: 1, green_center_lng: 1 }]);
    expect([h.tee, h.length_yds]).toEqual([null, null]);
  });
});

describe('loopKeysOf / holesForRound / holeKey', () => {
  const models = [
    { loop_key: 'A', hole_number: 1 }, { loop_key: 'A', hole_number: 2 },
    { loop_key: 'B', hole_number: 1 }, { loop_key: 'B', hole_number: 2 },
  ];

  it('loopKeysOf lists distinct keys', () => {
    expect(loopKeysOf(models)).toEqual(['A', 'B']);
    expect(loopKeysOf(null)).toEqual([]);
    expect(loopKeysOf([{ hole_number: 1 }])).toEqual(['']);
  });

  it('holesForRound plays chosen loops in order, renumbering on collisions', () => {
    expect(holesForRound(models, ['B', 'A']).map((h) => [h.loop_key, h.hole_number, h.course_hole_number])).toEqual([
      ['B', 1, 1], ['B', 2, 2], ['A', 3, 1], ['A', 4, 2],
    ]);
    expect(holesForRound(models, ['A']).map((h) => h.hole_number)).toEqual([1, 2]);
  });

  it('holesForRound with no or unknown loops plays everything', () => {
    expect(holesForRound(models, null)).toHaveLength(4);
    expect(holesForRound(models, ['Z'])).toHaveLength(4);
    expect(holesForRound(null, null)).toEqual([]);
    expect(holesForRound([{ hole_number: 1 }], [''])).toEqual([{ hole_number: 1, course_hole_number: 1 }]);
  });

  it('holeKey', () => {
    expect([holeKey('A', 1), holeKey(null, 2)]).toEqual(['A|1', '|2']);
  });
});
