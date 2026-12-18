import { fireEvent, render, screen } from '@testing-library/react-native';
import HoleMapView, { holeCamera } from '../../../../../src/components/round/HoleMapView';
import { toLocal } from '../../../../../src/geo/distance';
import { camera } from '../../../../helpers/mapsMock';

const L = toLocal([32.9, -117.25]);
const at = (x, y) => L.unproject({ x, y });
const box = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];

const hole = {
  hole_number: 4,
  loop_key: 'A',
  tee: at(0, 0),
  green: { center: at(0, 300), front: at(0, 290), back: at(0, 310), polygon: box(-10, 290, 10, 310) },
  hazards: [
    { id: 'b', kind: 'bunker', polygon: box(15, 280, 25, 295) },
    { id: 'o', kind: 'ob', polygon: box(-60, 0, -50, 300) },
    { kind: 'water', polygon: box(-30, 150, -20, 170) },
    { id: 'tiny', kind: 'water', polygon: [at(0, 0), at(1, 1)] },
  ],
};
const tap = (p) => ({ nativeEvent: { coordinate: { latitude: p[0], longitude: p[1] } } });

describe('holeCamera', () => {
  it('frames tee to green, tee at the bottom', () => {
    const c = holeCamera(hole);
    expect(c.heading).toBeCloseTo(0, 0);
    expect(c.center.latitude).toBeCloseTo(at(0, 150)[0], 6);
    expect(c.altitude).toBeGreaterThan(250);
  });

  it('one point, a fallback center, or nothing', () => {
    expect(holeCamera({ green: { center: at(0, 0) } })).toMatchObject({ altitude: 450, zoom: 17 });
    expect(holeCamera({ tee: at(0, 0) })).toMatchObject({ altitude: 450 });
    expect(holeCamera(null, at(0, 0))).toMatchObject({ altitude: 1800, zoom: 15 });
    expect(holeCamera(null, null)).toBeNull();
  });

  it('tee and green on the same spot fall back to sensible numbers', () => {
    const c = holeCamera({ tee: at(0, 0), green: { center: at(0, 0) } });
    expect([c.heading, c.altitude]).toEqual([0, Math.max(250, 400 * 0.9144 * 2.1 + 120)]);
  });
});

it('draws the hole: hazards (tiny ones skipped), green, tee, front/back and the pin', () => {
  render(<HoleMapView hole={hole} golfer={null} />);
  expect(screen.getAllByTestId('map-polygon')).toHaveLength(4); // 3 hazards + green
  expect(screen.getAllByTestId('map-circle')).toHaveLength(3); // tee, front, back
  expect(screen.getByTestId('map-marker').props.title).toBe('Hole 4');
  expect(screen.getByTestId('map-polyline')).toBeTruthy(); // tee -> green
  expect(screen.getByText('© OpenStreetMap contributors')).toBeTruthy();
});

it('a hole without geometry draws nothing', () => {
  render(<HoleMapView hole={{ hole_number: 1, green: {}, hazards: null }} />);
  expect(screen.queryByTestId('map-polygon')).toBeNull();
  expect(screen.queryByTestId('map-marker')).toBeNull();
  render(<HoleMapView hole={null} />);
});

it('tapping measures from the golfer to the target and on to the green; close clears it', () => {
  render(<HoleMapView hole={hole} golfer={at(0, 50)} position={at(0, 50)} />);
  fireEvent(screen.getByTestId('map'), 'press', tap(at(0, 200)));
  expect(screen.getByText('164 yds from you  ·  109 to green')).toBeTruthy();
  expect(screen.getAllByTestId('map-polyline')).toHaveLength(2);
  fireEvent.press(screen.getByLabelText('Clear measurement'));
  expect(screen.queryByText(/from you/)).toBeNull();
});

it('reports the tapped target (for Ask Club Sense), and null when cleared or on a new hole', () => {
  const onTargetChange = jest.fn();
  const { rerender } = render(<HoleMapView hole={hole} onTargetChange={onTargetChange} />);
  expect(onTargetChange).toHaveBeenLastCalledWith(null);
  fireEvent(screen.getByTestId('map'), 'press', tap(at(0, 200)));
  expect(onTargetChange).toHaveBeenLastCalledWith(at(0, 200));
  fireEvent.press(screen.getByLabelText('Clear measurement'));
  expect(onTargetChange).toHaveBeenLastCalledWith(null);
  fireEvent(screen.getByTestId('map'), 'press', tap(at(0, 100)));
  rerender(<HoleMapView hole={{ ...hole, hole_number: 5 }} onTargetChange={onTargetChange} />);
  expect(onTargetChange).toHaveBeenLastCalledWith(null);
});

it('without a golfer or tee, or without a green, the label shrinks', () => {
  const noTee = { ...hole, tee: null, green: {} };
  render(<HoleMapView hole={noTee} golfer={null} />);
  fireEvent(screen.getByTestId('map'), 'press', tap(at(0, 200)));
  expect(screen.getByText('Target')).toBeTruthy();
});

it('marker presses and events without a coordinate are ignored', () => {
  render(<HoleMapView hole={hole} />);
  const map = screen.getByTestId('map');
  fireEvent(map, 'press', { nativeEvent: { action: 'marker-press', coordinate: { latitude: 1, longitude: 1 } } });
  fireEvent(map, 'press', { nativeEvent: {} });
  fireEvent(map, 'press', undefined);
  expect(screen.queryByText(/target/i)).toBeNull();
});

it('pin mode: taps place the green instead, with a banner and the pending marker', () => {
  const onPlaceGreen = jest.fn();
  const { rerender } = render(<HoleMapView hole={hole} pinMode onPlaceGreen={onPlaceGreen} />);
  expect(screen.getByText('Tap the middle of the green')).toBeTruthy();
  fireEvent(screen.getByTestId('map'), 'press', tap(at(5, 5)));
  expect(onPlaceGreen).toHaveBeenCalledWith(at(5, 5));
  rerender(<HoleMapView hole={hole} pinMode pendingCenter={at(5, 5)} />);
  expect(screen.getAllByTestId('map-marker')).toHaveLength(2);
  fireEvent(screen.getByTestId('map'), 'press', tap(at(6, 6))); // no handler: fine
});

it('re-centers: animated on new holes and the button, instantly when the map is ready', () => {
  const { rerender } = render(<HoleMapView hole={hole} />);
  expect(camera.animateCamera).toHaveBeenCalledTimes(1);
  fireEvent(screen.getByTestId('map'), 'mapReady');
  expect(camera.setCamera).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByLabelText('Re-center on hole'));
  expect(camera.animateCamera).toHaveBeenCalledTimes(2);
  rerender(<HoleMapView hole={{ ...hole, hole_number: 5, loop_key: undefined }} />);
  expect(camera.animateCamera).toHaveBeenCalledTimes(3);
});

it('no camera (no geometry, no fallback): nothing to re-center', () => {
  render(<HoleMapView hole={{ hole_number: 1 }} />);
  fireEvent.press(screen.getByLabelText('Re-center on hole'));
  expect(camera.animateCamera).not.toHaveBeenCalled();
});

it('tapping the map also closes the keyboard', () => {
  const { Keyboard } = require('react-native');
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  render(<HoleMapView hole={hole} golfer={null} />);
  fireEvent.press(screen.getByTestId('map'), tap(at(0, 200)));
  expect(dismiss).toHaveBeenCalled();
  dismiss.mockRestore();
});

it('measures from your location even away from the course (in miles when far), else from the tee', () => {
  const { rerender } = render(<HoleMapView hole={hole} golfer={null} position={at(0, -3000)} />);
  fireEvent(screen.getByTestId('map'), 'press', tap(at(0, 200)));
  expect(screen.getByText('2.0 mi from you  ·  109 to green')).toBeTruthy();
  // Away from the course there is no you-to-green line, just the measurement.
  expect(screen.getAllByTestId('map-polyline')).toHaveLength(2);
  rerender(<HoleMapView hole={hole} golfer={null} position={at(0, -500)} />);
  expect(screen.getByText('766 yds from you  ·  109 to green')).toBeTruthy();
  rerender(<HoleMapView hole={hole} golfer={null} position={null} />);
  expect(screen.getByText('219 yds from tee  ·  109 to green')).toBeTruthy();
});

it('a hole without a green still measures', () => {
  render(<HoleMapView hole={{ ...hole, green: {} }} position={at(0, 0)} />);
  fireEvent(screen.getByTestId('map'), 'press', tap(at(0, 100)));
  expect(screen.getByText('109 yds from you')).toBeTruthy();
});

it("outlines the course's other mapped greens, which are tappable targets for setting a green", () => {
  const others = [{ id: 'w1', center: at(100, 300), polygon: box(90, 290, 110, 310) }, { id: 'bad', polygon: null }];
  const { rerender } = render(<HoleMapView hole={hole} mapGreens={others} />);
  expect(screen.getAllByTestId('map-polygon')).toHaveLength(5); // 3 hazards + green + 1 outline
  rerender(<HoleMapView hole={hole} />);
  expect(screen.getAllByTestId('map-polygon')).toHaveLength(4);
});

describe('long press (Test location)', () => {
  it('passes the pressed spot to onLongPress', () => {
    const onLongPress = jest.fn();
    render(<HoleMapView hole={hole} onLongPress={onLongPress} />);
    fireEvent(screen.getByTestId('map'), 'longPress', tap(at(5, 100)));
    expect(onLongPress).toHaveBeenCalledWith(at(5, 100));
    fireEvent(screen.getByTestId('map'), 'longPress', { nativeEvent: {} });
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a handler', () => {
    render(<HoleMapView hole={hole} />);
    expect(screen.getByTestId('map').props.onLongPress).toBeUndefined();
  });
});

describe('Test location spot', () => {
  it('draws the pretend position, which the native blue dot (real GPS) does not show', () => {
    render(<HoleMapView hole={hole} testSpot={at(0, 100)} />);
    const you = screen.getAllByTestId('map-marker').find((m) => m.props.title === 'You (test location)');
    expect(you.props.coordinate).toEqual({ latitude: at(0, 100)[0], longitude: at(0, 100)[1] });
  });

  it('nothing extra without one', () => {
    render(<HoleMapView hole={hole} />);
    expect(screen.getAllByTestId('map-marker').some((m) => m.props.title === 'You (test location)')).toBe(false);
  });
});
