import { useState } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import RoundScreen from '../../../../app/(tabs)/round';
import { toLocal } from '../../../../src/geo/distance';
import { loadCourseCache, saveCourseCache } from '../../../../src/round/roundStore';
import { getTestPoint, setTestLocation } from '../../../../src/location/testLocation';
import { PEBBLE_COURSE, PEBBLE_HOLES } from '../../../fixtures/pebbleBeach';

jest.mock('../../../../src/round/useRoundSession', () => ({ useRoundSession: jest.fn() }));
jest.mock('../../../../src/location/useGolferLocation', () => ({ useGolferLocation: jest.fn() }));
jest.mock('../../../../src/courseApi', () => ({
  ...jest.requireActual('../../../../src/courseApi'),
  getCourseDetail: jest.fn(),
  getUserPins: jest.fn(),
  saveUserPin: jest.fn(),
}));
// Tested on its own; here it only shows what the screen passes it.
jest.mock('../../../../src/components/round/ShotAdviceCard', () => {
  const { Text: T } = require('react-native');
  return function ShotAdviceCard({ distances, shotNumber, source, hole, targetYds }) {
    const target = targetYds == null ? '' : ` · target ${Math.round(targetYds)}`;
    return <T>{`advice hole ${hole.number} · ${distances?.center} yds · shot ${shotNumber} · ${source}${target}`}</T>;
  };
});
// Tested on its own; here it just starts the round it is given.
jest.mock('../../../../src/components/round/RoundStart', () => {
  const { Text: T } = require('react-native');
  return function RoundStart({ onStart }) {
    return <T onPress={() => onStart({ courseName: 'X' })}>round start</T>;
  };
});
const { useRoundSession } = require('../../../../src/round/useRoundSession');
const { useGolferLocation } = require('../../../../src/location/useGolferLocation');
const courseApi = require('../../../../src/courseApi');

// ── Course geometry: three holes running north, 150 m apart ──
const L = toLocal([32.9, -117.25]);
const at = (x, y) => L.unproject({ x, y });
const box = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
const courseHole = (n, x, extra = {}) => ({
  hole_number: n, loop_key: '', par: 4, length_yds: 380, tee: at(x, 0),
  green: { center: at(x, 300), front: at(x, 290), back: at(x, 310), polygon: box(x - 10, 290, x + 10, 310) },
  hazards: [{ id: `b${n}`, kind: 'bunker', polygon: box(x + 12, 280, x + 22, 295) }],
  ...extra,
});
const COURSE = { id: 7, name: 'Torrey', hole_count: 3, center_lat: at(150, 150)[0], center_lng: at(150, 150)[1], bbox_south: at(0, -50)[0], bbox_north: at(0, 400)[0], bbox_west: at(-50, 0)[1], bbox_east: at(400, 0)[1] };
const DETAIL = { course: COURSE, status: 'ready', holes: [courseHole(1, 0), courseHole(2, 150), courseHole(3, 300)], unassigned_greens: [] };

// ── Session stand-in with real hole state ──
let session;
let initial;
function useFakeSession() {
  const [st, setSt] = useState(initial);
  session = {
    ...st,
    active: st.status === 'active',
    setHole: (n) => setSt((s) => ({ ...s, currentHole: n })),
    saveHole: initial.saveHole,
    finish: initial.finish,
    start: initial.start,
    setState: setSt,
  };
  return session;
}
function startWith(over = {}) {
  initial = {
    status: 'active', roundId: 1, courseId: null, courseName: 'Muni', loopKeys: null, currentHole: 1, startingHole: 1,
    holes: [], pendingCount: 0, totalScore: null, totalVsPar: null,
    saveHole: jest.fn(async () => ({ queued: false })), finish: jest.fn(async () => {}), start: jest.fn(async () => {}),
    ...over,
  };
}

// ── GPS stand-in ──
let loc;
function gps(over = {}) {
  loc = { status: 'granted', position: null, accuracyM: null, ageMs: null, requestPermission: jest.fn(), openSettings: jest.fn(), ...over };
}

let alerts;
beforeEach(async () => {
  await AsyncStorage.clear();
  alerts = [];
  jest.spyOn(Alert, 'alert').mockImplementation((title, msg, buttons) => alerts.push({ title, msg, buttons }));
  useRoundSession.mockImplementation(useFakeSession);
  gps();
  useGolferLocation.mockImplementation(() => loc);
  courseApi.getCourseDetail.mockResolvedValue(DETAIL);
  courseApi.getUserPins.mockResolvedValue([]);
  courseApi.saveUserPin.mockImplementation(async (courseId, a) => ({
    course_id: courseId, loop_key: a.loopKey, hole_number: a.holeNumber, par: a.par,
    green_center_lat: a.center[0], green_center_lng: a.center[1], tee_lat: a.tee?.[0] ?? null, tee_lng: a.tee?.[1] ?? null,
  }));
});

async function mount() {
  const view = render(<RoundScreen />);
  await act(async () => {});
  return view;
}
const lastAlert = () => alerts[alerts.length - 1];
const press = (text) => act(async () => fireEvent.press(screen.getByText(text)));

// ─────────────────────────────────────────────────────────────

describe('screen states', () => {
  it('spinner while the session loads', async () => {
    startWith({ status: 'loading' });
    await mount();
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });

  it('no round: the start screen, wired to session.start', async () => {
    startWith({ status: 'idle' });
    await mount();
    fireEvent.press(screen.getByText('round start'));
    expect(initial.start).toHaveBeenCalledWith({ courseName: 'X' });
  });
});

describe('score-only round', () => {
  it('header, hole strip and the first hole', async () => {
    startWith({ courseName: '' });
    await mount();
    expect(screen.getByText('Round')).toBeTruthy();
    expect(screen.getByText('Hole 1')).toBeTruthy();
    expect(screen.getByLabelText('Previous hole')).toBeDisabled();
    expect(screen.getByText('End Round')).toBeTruthy();
  });

  it('saving a hole moves to the next unscored hole', async () => {
    startWith({ holes: [{ hole_number: 2, par: 4, strokes: 4, score_vs_par: 0 }], totalScore: 4, totalVsPar: 0 });
    await mount();
    expect(screen.getByText('Total: 4 (E)')).toBeTruthy();
    fireEvent.changeText(screen.getByPlaceholderText('Strokes *'), '5');
    await press('Save Hole');
    expect(initial.saveHole).toHaveBeenCalledWith(expect.objectContaining({ hole_number: 1, strokes: 5, par: 4 }));
    expect(screen.getByText('Hole 3')).toBeTruthy(); // 2 was already scored
    expect(screen.getByText('Finish Round')).toBeTruthy();
  });

  it('arrows and the scorecard change holes; the strip grows past 18', async () => {
    startWith({ currentHole: 18, holes: [{ hole_number: 18, par: 3, strokes: 2, score_vs_par: -1 }], totalScore: 2, totalVsPar: -1 });
    await mount();
    expect(screen.getByText('Total: 2 (-1)')).toBeTruthy();
    expect(screen.getByText('Edit hole 18')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Next hole'));
    expect(screen.getByText('Hole 19')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Previous hole'));
    expect(screen.getByText('Hole 18 · Par 3')).toBeTruthy();
  });

  it('starting on 10 plays 10→18 then 1→9; past 18 the strip keeps going', async () => {
    const all = Array.from({ length: 18 }, (_, i) => ({ hole_number: i + 1, par: 4, strokes: 4, score_vs_par: 0 }));
    startWith({ currentHole: 18, startingHole: 10, holes: all.filter((h) => h.hole_number !== 18 && h.hole_number !== 1) });
    await mount();
    fireEvent.changeText(screen.getByPlaceholderText('Strokes *'), '4');
    await press('Save Hole');
    expect(screen.getByText('Hole 1')).toBeTruthy();
    act(() => session.setState((s) => ({ ...s, holes: all.filter((h) => h.hole_number !== 1) })));
    fireEvent.changeText(screen.getByPlaceholderText('Strokes *'), '4');
    await press('Save Hole');
    expect(screen.getByText('Hole 19')).toBeTruthy(); // the strip always has one more hole
  });

  it('a starting hole outside the strip leaves the order alone', async () => {
    startWith({ startingHole: 40 });
    await mount();
    fireEvent.changeText(screen.getByPlaceholderText('Strokes *'), '4');
    await press('Save Hole');
    expect(screen.getByText('Hole 2')).toBeTruthy();
  });

  it('pending scores banner, singular and plural', async () => {
    startWith({ pendingCount: 1, totalScore: 3, totalVsPar: null });
    const view = await mount();
    expect(screen.getByText("1 score is saved on this phone and will sync when you're back online.")).toBeTruthy();
    expect(screen.getByText('Total: 3')).toBeTruthy();
    act(() => session.setState((s) => ({ ...s, pendingCount: 2 })));
    expect(screen.getByText("2 scores are saved on this phone and will sync when you're back online.")).toBeTruthy();
    view.unmount();
  });
});

describe('finishing', () => {
  it('confirms, finishes and congratulates', async () => {
    startWith();
    await mount();
    await press('End Round');
    expect(lastAlert()).toMatchObject({ title: 'Finish Round', msg: 'Finish and save this round?' });
    expect(lastAlert().buttons[0]).toMatchObject({ text: 'Cancel' });
    await act(async () => lastAlert().buttons[1].onPress());
    expect(initial.finish).toHaveBeenCalledWith({ force: false });
    expect(lastAlert().title).toBe('Round Complete');
  });

  it('with unsynced scores the prompt says so; a failure offers "Finish anyway"', async () => {
    startWith({ pendingCount: 2 });
    initial.finish.mockRejectedValueOnce(new Error('Network request failed'));
    await mount();
    await press('End Round');
    expect(lastAlert().msg).toBe('Some scores are still waiting for a connection. Finish now and they will be sent first.');
    await act(async () => lastAlert().buttons[1].onPress());
    expect(lastAlert()).toMatchObject({ title: "Couldn't finish the round" });
    expect(lastAlert().msg).toContain('Network request failed');
    await act(async () => lastAlert().buttons[1].onPress());
    expect(initial.finish).toHaveBeenLastCalledWith({ force: true });
  });
});

// ─────────────────────────────────────────────────────────────

describe('GPS round: yardage and advice', () => {
  beforeEach(() => startWith({ courseId: 7, courseName: 'Torrey' }));

  it('waits for a fix: map, hole header, "finding your position"', async () => {
    await mount();
    expect(screen.getByText('Hole 1 · Par 4 · 380 yds')).toBeTruthy();
    expect(screen.getByText('Finding your position…')).toBeTruthy();
    expect(screen.getAllByTestId('map-polygon').length).toBeGreaterThan(0);
    expect(screen.queryByText(/^advice/)).toBeNull();
    expect(screen.getByText('Edit green for hole 1')).toBeTruthy();
  });

  it('on the tee: live yardage, hazards, and tee-shot advice', async () => {
    gps({ position: at(0, 5), accuracyM: 4, ageMs: 1000 });
    await mount();
    expect(screen.getByText('Good GPS · ±4 yds')).toBeTruthy();
    expect(screen.getByText('323')).toBeTruthy(); // 295 m to the green centre
    expect(screen.getByText('Hazards')).toBeTruthy();
    expect(screen.getByText('advice hole 1 · 323 yds · shot 1 · osm')).toBeTruthy();
  });

  it('in the fairway: second-shot advice; unknown accuracy', async () => {
    gps({ position: at(0, 150), accuracyM: null, ageMs: 1000 });
    await mount();
    expect(screen.getByText('advice hole 1 · 164 yds · shot 2 · osm')).toBeTruthy();
    expect(screen.getByText('Weak GPS')).toBeTruthy();
  });

  it('a target tapped on the map is what Ask Club Sense advises for', async () => {
    gps({ position: at(0, 150), accuracyM: 4, ageMs: 1000 });
    await mount();
    const tapMap = (p) => act(async () => fireEvent(screen.getByTestId('map'), 'press', { nativeEvent: { coordinate: { latitude: p[0], longitude: p[1] } } }));
    await tapMap(at(0, 250)); // 100 m ahead
    expect(screen.getByText('advice hole 1 · 164 yds · shot 2 · osm · target 109')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText('Clear measurement')));
    expect(screen.getByText('advice hole 1 · 164 yds · shot 2 · osm')).toBeTruthy();
  });

  it('no GPS fix: a tapped target is measured from the tee', async () => {
    await mount();
    expect(screen.queryByText(/^advice/)).toBeNull();
    await act(async () => fireEvent(screen.getByTestId('map'), 'press', { nativeEvent: { coordinate: { latitude: at(0, 200)[0], longitude: at(0, 200)[1] } } }));
    expect(screen.getByText(/^advice hole 1 · .* · target 219$/)).toBeTruthy();
  });

  it('away from the course: "Not at this course" and no advice', async () => {
    gps({ position: at(5000, 5000), accuracyM: 5, ageMs: 0 });
    await mount();
    expect(screen.getByText('Not at this course')).toBeTruthy();
    expect(screen.queryByText(/^advice/)).toBeNull();
  });

  it('location denied: banner with Settings', async () => {
    gps({ status: 'denied' });
    await mount();
    expect(screen.getByText('Location is off')).toBeTruthy();
    fireEvent.press(screen.getByText('Open Settings'));
    expect(loc.openSettings).toHaveBeenCalled();
  });

  it('permission not asked yet: explains after a moment; Continue asks, Not now hides', async () => {
    jest.useFakeTimers();
    try {
      gps({ status: 'undetermined' });
      render(<RoundScreen />);
      await act(async () => {});
      expect(screen.queryByText('Turn on location for live yardage')).toBeNull();
      await act(() => jest.advanceTimersByTimeAsync(800));
      fireEvent.press(screen.getByText('Continue'));
      expect(loc.requestPermission).toHaveBeenCalled();
      fireEvent.press(screen.getByText('Not now'));
      expect(screen.queryByText('Turn on location for live yardage')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('only watches GPS while the tab is focused', async () => {
    await mount();
    expect(useGolferLocation).toHaveBeenLastCalledWith({ enabled: true });
  });
});

describe('GPS round: Test location (development builds)', () => {
  beforeAll(() => getTestPoint()); // load the saved setting before any screen mounts
  beforeEach(() => startWith({ courseId: 7, courseName: 'Torrey' }));
  afterEach(() => act(() => setTestLocation({ enabled: false, point: null })));

  it('off: no test bar, and a long press does nothing', async () => {
    await mount();
    expect(screen.queryByText('Test location is on')).toBeNull();
    expect(screen.getByTestId('map').props.onLongPress).toBeUndefined();
  });

  it('on: jump to the tee, fairway or green of this hole, or long-press the map', async () => {
    await setTestLocation({ enabled: true });
    await mount();
    expect(screen.getByText('Test location is on')).toBeTruthy();
    await press('Tee');
    expect(await getTestPoint()).toEqual(at(0, 0));
    await press('Green');
    expect(await getTestPoint()).toEqual(at(0, 300));
    await act(async () => fireEvent(screen.getByTestId('map'), 'longPress', {
      nativeEvent: { coordinate: { latitude: at(5, 120)[0], longitude: at(5, 120)[1] } },
    }));
    expect(await getTestPoint()).toEqual(at(5, 120));
  });

  it('shows where you are pretending to stand on the map', async () => {
    await setTestLocation({ enabled: true, point: at(0, 100) });
    gps({ position: at(0, 100), accuracyM: 3, ageMs: 0 });
    await mount();
    const you = screen.getAllByTestId('map-marker').find((m) => m.props.title === 'You (test location)');
    expect(you.props.coordinate).toEqual({ latitude: at(0, 100)[0], longitude: at(0, 100)[1] });
  });

  it("Pebble Beach with a green set by hand before the map existed: hole 1 is hole 1, and Tee/Fairway/Green go there", async () => {
    // Device test 2026-12-18: hole 1's hand-set green (from 2026-12-15, no map yet) sat on hole 10.
    startWith({ courseId: 42, courseName: 'Pebble Beach' });
    courseApi.getCourseDetail.mockResolvedValue({ course: PEBBLE_COURSE, status: 'ready', holes: PEBBLE_HOLES, unassigned_greens: [] });
    const g10 = PEBBLE_HOLES[9].green.center;
    courseApi.getUserPins.mockResolvedValue([{ course_id: 42, loop_key: '', hole_number: 1, par: 4, green_center_lat: g10[0], green_center_lng: g10[1], tee_lat: null, tee_lng: null }]);
    await setTestLocation({ enabled: true });
    await mount();
    expect(screen.getByText('Hole 1 · Par 4 · 382 yds')).toBeTruthy();
    const [tee, green] = [PEBBLE_HOLES[0].tee, PEBBLE_HOLES[0].green.center];
    await press('Tee');
    expect(await getTestPoint()).toEqual(tee);
    await press('Fairway');
    const mid = await getTestPoint();
    expect(mid[0]).toBeCloseTo((tee[0] + green[0]) / 2, 9);
    expect(mid[1]).toBeCloseTo((tee[1] + green[1]) / 2, 9);
    await press('Green');
    expect(await getTestPoint()).toEqual(green);
    expect(screen.queryByText(/course map/)).toBeNull(); // every button available
  });
});

describe('GPS round: holes', () => {
  it('arrows, strip and Next', async () => {
    startWith({ courseId: 7 });
    await mount();
    fireEvent.press(screen.getByLabelText('Next hole'));
    expect(screen.getByText('Hole 2 · Par 4 · 380 yds')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Previous hole'));
    fireEvent.press(screen.getByLabelText('Previous hole'));
    expect(screen.getByText('Hole 3 · Par 4 · 380 yds')).toBeTruthy();
  });

  it('a one-hole course has no arrows', async () => {
    courseApi.getCourseDetail.mockResolvedValueOnce({ ...DETAIL, course: { ...COURSE, hole_count: 1 }, holes: [courseHole(1, 0)] });
    startWith({ courseId: 7 });
    await mount();
    expect(screen.getByLabelText('Next hole')).toBeDisabled();
  });

  it('a saved hole that is not on this course moves to the next unscored one', async () => {
    startWith({ courseId: 7, currentHole: 12, holes: [{ hole_number: 1, par: 4, strokes: 4, score_vs_par: 0 }] });
    await mount();
    expect(screen.getByText('Hole 2 · Par 4 · 380 yds')).toBeTruthy();
  });

  it('…or to the first hole when every hole is scored', async () => {
    const all = [1, 2, 3].map((n) => ({ hole_number: n, par: 4, strokes: 4, score_vs_par: 0 }));
    startWith({ courseId: 7, currentHole: 12, holes: all });
    await mount();
    expect(screen.getByText('Hole 1 · Par 4 · 380 yds')).toBeTruthy();
    expect(screen.getByText('Edit hole 1')).toBeTruthy();
    expect(screen.getByText('Finish Round')).toBeTruthy();
  });

  it('scoring the last unscored hole of the course stays on it', async () => {
    startWith({ courseId: 7, holes: [2, 3].map((n) => ({ hole_number: n, par: 4, strokes: 4, score_vs_par: 0 })) });
    await mount();
    fireEvent.changeText(screen.getByPlaceholderText('Strokes *'), '4');
    await press('Save Hole');
    expect(screen.getByText('Hole 1 · Par 4 · 380 yds')).toBeTruthy();
  });

  it('while the map is still loading, arrows from a hole that is not on it go to the first hole', async () => {
    await saveCourseCache(7, { detail: DETAIL, pins: [] });
    courseApi.getCourseDetail.mockImplementationOnce(() => new Promise(() => {}));
    startWith({ courseId: 7, currentHole: 12 });
    await mount();
    expect(screen.getByText('Hole 12')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Next hole'));
    expect(screen.getByText('Hole 1 · Par 4 · 380 yds')).toBeTruthy();
  });

  it('a mapped hole with no par or length still gets advice', async () => {
    courseApi.getCourseDetail.mockResolvedValueOnce({ ...DETAIL, holes: [{ ...courseHole(1, 0), par: null, length_yds: null, tee: null }] });
    gps({ position: at(0, 150), accuracyM: 5, ageMs: 0 });
    await mount();
    expect(screen.getByText('Hole 1')).toBeTruthy();
    expect(screen.getByText(/^advice hole 1 · \d+ yds · shot 2 · osm$/)).toBeTruthy();
  });

  it('saving a score moves on; a scored hole without course data still shows its par', async () => {
    startWith({ courseId: 7 });
    await mount();
    fireEvent.changeText(screen.getByPlaceholderText('Strokes *'), '5');
    await press('Save Hole');
    expect(screen.getByText('Hole 2 · Par 4 · 380 yds')).toBeTruthy();
  });

  it('two nines played back to back are numbered 1-18 and pins use the course hole number', async () => {
    const nine = (loop, x) => Array.from({ length: 9 }, (_, i) => ({ ...courseHole(i + 1, x + i * 10), loop_key: loop, green: { center: null } }));
    courseApi.getCourseDetail.mockResolvedValueOnce({ course: COURSE, status: 'partial', holes: [...nine('a', 0), ...nine('b', 200)] });
    startWith({ courseId: 7, loopKeys: ['b', 'a'], currentHole: 10 });
    await mount();
    fireEvent.press(screen.getByText('Set green for hole 10'));
    expect(screen.getByText('Tap the middle of the green for hole 10')).toBeTruthy();
    fireEvent(screen.getByTestId('map'), 'press', { nativeEvent: { coordinate: { latitude: at(5, 300)[0], longitude: at(5, 300)[1] } } });
    await press('Save green');
    expect(courseApi.saveUserPin).toHaveBeenCalledWith(7, expect.objectContaining({ loopKey: 'a', holeNumber: 1 }));
  });

  // Suggestions run once per GPS fix; the first fix arrives before the course data.
  async function nextFix(view, position) {
    gps({ position, accuracyM: 5, ageMs: 0 });
    view.rerender(<RoundScreen />);
    await act(async () => {});
  }

  it('GPS suggests the next tee; Switch moves there', async () => {
    startWith({ courseId: 7 });
    gps({ position: at(150, 3), accuracyM: 5, ageMs: 0 });
    const view = await mount();
    await nextFix(view, at(150, 3));
    expect(screen.getByText('On the 2nd tee?')).toBeTruthy();
    fireEvent.press(screen.getByText('Switch'));
    expect(screen.getByText('Hole 2 · Par 4 · 380 yds')).toBeTruthy();
  });

  it('a dismissed suggestion does not come back on the next fix', async () => {
    startWith({ courseId: 7 });
    gps({ position: at(150, 3), accuracyM: 5, ageMs: 0 });
    const view = await mount();
    await nextFix(view, at(150, 3));
    fireEvent.press(screen.getByLabelText('Dismiss suggestion'));
    expect(screen.queryByText('On the 2nd tee?')).toBeNull();
    await nextFix(view, at(150, 4));
    expect(screen.queryByText('On the 2nd tee?')).toBeNull();
  });
});

describe('GPS round: course data', () => {
  beforeEach(() => startWith({ courseId: 7 }));
  const tapMap = (p) => fireEvent(screen.getByTestId('map'), 'press', { nativeEvent: { coordinate: { latitude: p[0], longitude: p[1] } } });

  it('while downloading: a notice, no pin prompt yet; partial holes show meanwhile', async () => {
    let resolve;
    courseApi.getCourseDetail.mockImplementationOnce((id, { onProgress }) => new Promise((r) => {
      resolve = r;
      onProgress({ status: 'fetching', holes: [courseHole(1, 0)] });
    }));
    render(<RoundScreen />);
    await act(async () => {});
    expect(screen.getByText('Hole 1 · Par 4 · 380 yds')).toBeTruthy();
    await act(async () => resolve(DETAIL));
    expect(screen.queryByText(/Downloading course map/)).toBeNull();
  });

  it('shows the download notice before anything is known', async () => {
    courseApi.getCourseDetail.mockImplementationOnce(() => new Promise(() => {}));
    await mount();
    expect(screen.getByText('Downloading course map… The first time can take up to a minute.')).toBeTruthy();
    expect(screen.queryByText(/Tap the middle of the green/)).toBeNull();
  });

  it('still fetching on the server: a Retry banner, and automatic re-checks (at most 4)', async () => {
    jest.useFakeTimers();
    try {
      courseApi.getCourseDetail.mockResolvedValue({ course: COURSE, status: 'fetching', holes: [] });
      render(<RoundScreen />);
      await act(async () => {});
      expect(screen.getByText('The course map is still loading.')).toBeTruthy();
      for (let i = 0; i < 6; i += 1) await act(() => jest.advanceTimersByTimeAsync(15000));
      expect(courseApi.getCourseDetail).toHaveBeenCalledTimes(5);
      await act(async () => fireEvent.press(screen.getByText('Retry')));
      expect(courseApi.getCourseDetail).toHaveBeenCalledTimes(6);
    } finally {
      jest.useRealTimers();
    }
  });

  it('download failed with nothing cached: error banner with Retry; tap greens by hand', async () => {
    courseApi.getCourseDetail.mockRejectedValueOnce(new Error('Edge Function returned a non-2xx status code'));
    courseApi.getUserPins.mockRejectedValueOnce(new Error('offline'));
    await mount();
    expect(screen.getByText("Couldn't load the course map. You can tap each green yourself.")).toBeTruthy();
    expect(screen.getByText('Set green for hole 1')).toBeTruthy();
    courseApi.getCourseDetail.mockRejectedValueOnce({});
    await act(async () => fireEvent.press(screen.getByText('Retry')));
    expect(screen.getByText("Couldn't load the course map. You can tap each green yourself.")).toBeTruthy();
  });

  it('server error status: banner, and the cached map is kept', async () => {
    await saveCourseCache(7, { detail: DETAIL, pins: [] });
    courseApi.getCourseDetail.mockResolvedValueOnce({ course: null, status: 'error', holes: [], error: 'down' });
    await mount();
    expect(screen.getByText('Hole 1 · Par 4 · 380 yds')).toBeTruthy();
    expect(screen.queryByText("Couldn't load the course map. You can tap each green yourself.")).toBeNull();
  });

  it('offline: the cached course and pins are used', async () => {
    await saveCourseCache(7, { detail: DETAIL, pins: [] });
    courseApi.getCourseDetail.mockRejectedValueOnce(new Error('Network request failed'));
    await mount();
    expect(screen.getByText('Hole 1 · Par 4 · 380 yds')).toBeTruthy();
    expect(screen.getAllByTestId('map-polygon').length).toBeGreaterThan(0);
  });

  it('an empty server answer with a cached map keeps the cache; a cache with no holes does not', async () => {
    await saveCourseCache(7, { detail: DETAIL, pins: [] });
    courseApi.getCourseDetail.mockResolvedValueOnce({ course: COURSE, status: 'none', holes: [] });
    const view = await mount();
    expect(screen.getByText('Edit green for hole 1')).toBeTruthy();
    view.unmount();
    await saveCourseCache(7, { detail: { status: 'none', holes: [] }, pins: [] });
    courseApi.getCourseDetail.mockResolvedValueOnce({ course: COURSE, status: 'none', holes: [] });
    await mount();
    expect(screen.getByText('Set green for hole 1')).toBeTruthy();
  });

  it('no course row and no geometry: everything still works without a map centre', async () => {
    courseApi.getCourseDetail.mockResolvedValueOnce({ course: null, status: 'none', holes: [] });
    gps({ position: at(0, 0), accuracyM: 5, ageMs: 0 });
    await mount();
    expect(screen.getByText('No green on the map for this hole yet.')).toBeTruthy();
  });

  it('no course row: the course area comes from the hole geometry', async () => {
    courseApi.getCourseDetail.mockResolvedValueOnce({ ...DETAIL, course: null, holes: [courseHole(1, 0), { ...courseHole(2, 150), tee: null }] });
    gps({ position: at(0, 150), accuracyM: 5, ageMs: 0 });
    await mount();
    expect(screen.getByText(/^advice hole 1/)).toBeTruthy();
  });

  it('nothing to show and nothing cached: no cache is written', async () => {
    courseApi.getCourseDetail.mockRejectedValueOnce(new Error('down'));
    await mount();
    expect(await loadCourseCache(7)).toBeNull();
  });

  it('leaving the screen mid-load is harmless', async () => {
    let resolve;
    courseApi.getCourseDetail.mockImplementationOnce((id, { onProgress }) => new Promise((r) => { resolve = () => { onProgress({ status: 'fetching', holes: [] }); r(DETAIL); }; }));
    const view = render(<RoundScreen />);
    await act(async () => {});
    view.unmount();
    await act(async () => resolve());
  });

  it('leaving before the cache is read is harmless', async () => {
    await saveCourseCache(7, { detail: DETAIL, pins: [] });
    const view = render(<RoundScreen />);
    view.unmount();
    await act(async () => {});
  });

  describe('setting greens', () => {
    const noGreens = { course: COURSE, status: 'none', holes: [{ ...courseHole(1, 0), green: { center: null } }, { ...courseHole(2, 150), green: { center: null }, tee: null }] };
    beforeEach(() => courseApi.getCourseDetail.mockResolvedValue(noGreens));

    it('a hole without a green: taps measure until you choose to set the green', async () => {
      gps({ position: at(0, 0), accuracyM: 5, ageMs: 0 });
      await mount();
      expect(screen.queryByText(/Tap the middle of the green/)).toBeNull();
      tapMap(at(0, 100));
      expect(screen.getByText('109 yds from you')).toBeTruthy();
      expect(courseApi.saveUserPin).not.toHaveBeenCalled();
    });

    it('measuring uses your location even when you are not at the course', async () => {
      gps({ position: at(0, -5000), accuracyM: 5, ageMs: 0 });
      await mount();
      tapMap(at(0, 100));
      expect(screen.getByText('3.2 mi from you')).toBeTruthy();
    });

    it('tap the green and save: stored to the account and shown on the map', async () => {
      await mount();
      fireEvent.press(screen.getByText('Set green for hole 1'));
      expect(screen.getByText('Tap the middle of the green for hole 1')).toBeTruthy();
      tapMap(at(2, 300));
      await press('Save green');
      expect(courseApi.saveUserPin).toHaveBeenCalledWith(7, { loopKey: '', holeNumber: 1, par: 4, center: at(2, 300), tee: at(0, 0) });
      expect(screen.getByText('Edit green for hole 1')).toBeTruthy();
      expect((await loadCourseCache(7)).pins).toHaveLength(1);
      gps({ position: at(0, 100), accuracyM: 5, ageMs: 0 });
      await act(async () => {});
    });

    it('a hole without a tee saves without one; the advice source is the user pin', async () => {
      startWith({ courseId: 7, currentHole: 2 });
      gps({ position: at(150, 100), accuracyM: 5, ageMs: 0 });
      await mount();
      fireEvent.press(screen.getByText('Set green for hole 2'));
      tapMap(at(150, 300));
      await press('Save green');
      expect(courseApi.saveUserPin).toHaveBeenCalledWith(7, expect.objectContaining({ holeNumber: 2, tee: null }));
      expect(screen.getByText(/^advice hole 2 · \d+ yds · shot 2 · user_pin$/)).toBeTruthy();
    });

    it('errors without a message are not treated as offline', async () => {
      courseApi.saveUserPin.mockRejectedValueOnce({});
      await mount();
      fireEvent.press(screen.getByText('Set green for hole 1'));
      tapMap(at(2, 300));
      await press('Save green');
      expect(lastAlert().title).toBe('Error');
    });

    it('server errors are shown and nothing is saved', async () => {
      courseApi.saveUserPin.mockRejectedValueOnce(new Error('new row violates row-level security policy'));
      await mount();
      fireEvent.press(screen.getByText('Set green for hole 1'));
      tapMap(at(2, 300));
      await press('Save green');
      expect(lastAlert()).toMatchObject({ title: 'Error', msg: 'new row violates row-level security policy' });
      expect(screen.getByText('Green set. Adjust by tapping again.')).toBeTruthy();
    });

    it('offline: saved on the phone, then sent on the next load (keeping later edits)', async () => {
      courseApi.saveUserPin.mockRejectedValueOnce(new Error('Network request failed'));
      await mount();
      fireEvent.press(screen.getByText('Set green for hole 1'));
      tapMap(at(2, 300));
      await press('Save green');
      expect(lastAlert().title).toBe('Saved on this phone');
      expect(screen.getByText('Edit green for hole 1')).toBeTruthy();
      const cached = await loadCourseCache(7);
      expect(cached.pins[0]).toMatchObject({ hole_number: 1, _unsynced: true, tee_lat: at(0, 0)[0] });

      // Back online: Retry is not shown for 'none', so reload via a fresh mount of the same course.
      await act(async () => fireEvent.press(screen.getByText('Edit green for hole 1')));
      fireEvent.press(screen.getByText('Cancel'));
      courseApi.saveUserPin.mockClear();
      screen.unmount();
      await mount();
      expect(courseApi.saveUserPin).toHaveBeenCalledWith(7, expect.objectContaining({ holeNumber: 1, center: at(2, 300), front: null, back: null }));
    });

    it('an offline pin that still cannot be sent stays queued; a tee-less offline pin', async () => {
      startWith({ courseId: 7, currentHole: 2 });
      courseApi.saveUserPin.mockRejectedValue(new Error('The Internet connection appears to be offline.'));
      await mount();
      fireEvent.press(screen.getByText('Set green for hole 2'));
      tapMap(at(150, 300));
      await press('Save green');
      expect((await loadCourseCache(7)).pins[0]).toMatchObject({ tee_lat: null, _unsynced: true });
      screen.unmount();
      await mount();
      expect((await loadCourseCache(7)).pins[0]._unsynced).toBe(true);
    });

    it('a pin synced on load replaces the session edit it came from', async () => {
      courseApi.getCourseDetail.mockResolvedValue({ course: COURSE, status: 'fetching', holes: noGreens.holes });
      courseApi.saveUserPin.mockRejectedValueOnce(new Error('fetch failed'));
      await mount();
      fireEvent.press(screen.getByText('Set green for hole 1'));
      tapMap(at(2, 300));
      await press('Save green');
      await act(async () => fireEvent.press(screen.getByText('Retry')));
      expect(courseApi.saveUserPin).toHaveBeenCalledTimes(2);
      expect((await loadCourseCache(7)).pins[0]._unsynced).toBeUndefined();
    });

    it("the server's pins replace synced cached ones; offline, the cached pins are kept", async () => {
      const cachedPin = { loop_key: '', hole_number: 2, green_center_lat: at(150, 300)[0], green_center_lng: at(150, 300)[1] };
      await saveCourseCache(7, { detail: noGreens, pins: [cachedPin] });
      courseApi.getUserPins.mockResolvedValueOnce([{ loop_key: null, hole_number: 1, par: 3, green_center_lat: at(0, 300)[0], green_center_lng: at(0, 300)[1] }]);
      const view = await mount();
      expect(screen.getByText('Hole 1 · Par 3 · 380 yds')).toBeTruthy(); // server pin's par
      expect(screen.getByText('Edit green for hole 1')).toBeTruthy();
      fireEvent.press(screen.getByLabelText('Next hole'));
      expect(screen.getByText('Set green for hole 2')).toBeTruthy();
      view.unmount();

      await saveCourseCache(7, { detail: noGreens, pins: [cachedPin] });
      courseApi.getUserPins.mockRejectedValueOnce(new Error('offline'));
      startWith({ courseId: 7, currentHole: 2 });
      await mount();
      expect(screen.getByText('Edit green for hole 2')).toBeTruthy();
    });
  });

  describe('greens on the map but no holes (e.g. Pines Crossing)', () => {
    const mapGreen = (id, x) => ({ id, center: at(x, 300), polygon: box(x - 12, 288, x + 12, 312) });
    const G = [mapGreen('w1', 0), mapGreen('w2', 150), mapGreen('w3', 300)];
    const greensOnly = { course: COURSE, status: 'partial', holes: [], unassigned_greens: G };
    beforeEach(() => courseApi.getCourseDetail.mockResolvedValue(greensOnly));

    it('at the course: the nearest green is used at once, and "Use this green" saves it', async () => {
      gps({ position: at(0, 5), accuracyM: 4, ageMs: 0 });
      await mount();
      expect(screen.getAllByTestId('map-polygon')).toHaveLength(4); // 3 outlines + the picked green
      expect(screen.getByText('Green for hole 1 picked from the map')).toBeTruthy();
      expect(screen.getByText('323')).toBeTruthy();
      expect(screen.getByText(/^advice hole 1 · 323 yds · shot 2 · osm$/)).toBeTruthy();
      await press('Use this green');
      expect(courseApi.saveUserPin).toHaveBeenCalledWith(7, { loopKey: '', holeNumber: 1, par: null, center: G[0].center, tee: null });
      expect(screen.queryByText('Green for hole 1 picked from the map')).toBeNull();
      expect(screen.getByText('Edit green for hole 1')).toBeTruthy();
    });

    it('a green another hole already uses is skipped', async () => {
      courseApi.getUserPins.mockResolvedValueOnce([{ loop_key: '', hole_number: 2, green_center_lat: G[0].center[0], green_center_lng: G[0].center[1] }]);
      gps({ position: at(0, 5), accuracyM: 4, ageMs: 0 });
      await mount();
      expect(screen.getByText('362')).toBeTruthy(); // to w2
    });

    it('"Pick another": tapping on a mapped green snaps to its centre', async () => {
      gps({ position: at(0, 5), accuracyM: 4, ageMs: 0 });
      await mount();
      fireEvent.press(screen.getByText('Pick another'));
      expect(screen.getByText('Tap the middle of the green for hole 1')).toBeTruthy();
      expect(screen.queryByText('Green for hole 1 picked from the map')).toBeNull();
      tapMap(at(155, 305));
      await press('Save green');
      expect(courseApi.saveUserPin).toHaveBeenCalledWith(7, expect.objectContaining({ holeNumber: 1, center: G[1].center }));
    });

    it('without a location there is no guess; Set green snaps a tap near an outline, elsewhere it is used as is', async () => {
      await mount();
      expect(screen.queryByText(/picked from the map/)).toBeNull();
      fireEvent.press(screen.getByText('Set green for hole 1'));
      tapMap(at(5, 318)); // 6 m past w1's edge
      await press('Save green');
      expect(courseApi.saveUserPin).toHaveBeenLastCalledWith(7, expect.objectContaining({ center: G[0].center }));
      fireEvent.press(screen.getByLabelText('Next hole'));
      fireEvent.press(screen.getByText('Set green for hole 2'));
      tapMap(at(75, 100));
      await press('Save green');
      expect(courseApi.saveUserPin).toHaveBeenLastCalledWith(7, expect.objectContaining({ holeNumber: 2, center: at(75, 100) }));
    });
  });

  it('editing an existing green, then cancelling', async () => {
    await mount();
    fireEvent.press(screen.getByText('Edit green for hole 1'));
    expect(screen.getByText('Tap the middle of the green for hole 1')).toBeTruthy();
    fireEvent.press(screen.getByText('Cancel'));
    expect(screen.getByText('Edit green for hole 1')).toBeTruthy();
  });

  it('save without a tapped point does nothing', async () => {
    await mount();
    fireEvent.press(screen.getByText('Edit green for hole 1'));
    await press('Save green');
    expect(courseApi.saveUserPin).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────

describe('keyboard', () => {
  const { Keyboard, StyleSheet } = require('react-native');
  let handlers;
  beforeEach(() => {
    handlers = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation((evt, fn) => {
      (handlers[evt] = handlers[evt] || []).push(fn);
      return { remove: jest.fn() };
    });
  });
  const fire = (evt) => act(async () => (handlers[evt] || []).forEach((fn) => fn({ endCoordinates: { height: 300, screenY: 500 } })));
  const mapStyle = () => StyleSheet.flatten(screen.getByTestId('hole-map').props.style);

  it('GPS round: the map folds away while typing so the form has room, and comes back after', async () => {
    startWith({ courseId: 7, courseName: 'Torrey' });
    await mount();
    expect(mapStyle().height).toBe('55%');
    await fire('keyboardWillShow');
    expect(mapStyle().height).toBe(0);
    await fire('keyboardWillHide');
    expect(mapStyle().height).toBe('55%');
  });

  it('both round screens: drag down or tap outside closes the keyboard', async () => {
    startWith({ courseId: 7, courseName: 'Torrey' });
    const gpsView = await mount();
    const scroll = gpsView.UNSAFE_getByType(require('react-native').ScrollView);
    expect(scroll.props.keyboardDismissMode).toBe('interactive');
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    gpsView.unmount();

    startWith();
    const plain = await mount();
    const scroll2 = plain.UNSAFE_getByType(require('react-native').ScrollView);
    expect(scroll2.props.keyboardDismissMode).toBe('interactive');
  });
});
