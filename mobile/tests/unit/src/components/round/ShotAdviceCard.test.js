import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import ShotAdviceCard from '../../../../../src/components/round/ShotAdviceCard';
import { router } from '../../../../helpers/routerMock';
import { setTournamentMode } from '../../../../../src/settings';

jest.mock('../../../../../src/shotApi', () => ({ getShotRecommendation: jest.fn() }));
jest.mock('../../../../../src/SubscriptionContext', () => ({ useSubscription: jest.fn() }));
jest.mock('../../../../../src/PaywallScreen', () => {
  const { Text, TouchableOpacity } = require('react-native');
  return { PaywallScreen: ({ title, onSubscribed }) => <TouchableOpacity onPress={onSubscribed}><Text>{title}</Text></TouchableOpacity> };
});
const { getShotRecommendation } = require('../../../../../src/shotApi');
const { useSubscription } = require('../../../../../src/SubscriptionContext');

const DATA = {
  club: '7 iron', alternateClub: '6 iron', shotType: 'three_quarter',
  target: { description: 'Middle of the green', aimSide: 'left', aimOffsetYds: -5 },
  carryNeededYds: 150, playsLikeYds: 158, playsLikeNotes: ['Into the wind +8'],
  hazardsInPlay: [{ hazard: 'Front bunker', note: 'short is dead' }, { hazard: 'Water' }],
  risk: { level: 'high', bailout: 'Right side', notes: 'Commit to it' },
  why: ['Your 7 iron carries 155'],
};

let sub;
const props = (over = {}) => ({
  distances: { center: 150.4, front: 140, back: 162 },
  hole: { number: 4, par: 4, length_yds: 380 },
  hazards: [],
  gpsAccuracyYds: 4,
  gpsQuality: 'good',
  source: 'osm',
  shotNumber: 2,
  ...over,
});

beforeEach(async () => {
  await AsyncStorage.clear();
  await setTournamentMode(false); // module-level setting: reset between tests
  sub = { subscriptionActive: true, loading: false, refreshSubscription: jest.fn() };
  useSubscription.mockImplementation(() => sub);
  getShotRecommendation.mockResolvedValue({ data: DATA });
});

const askButton = () => screen.getByText(/^Ask Club Sense ·/);
async function ask() {
  await act(async () => fireEvent.press(askButton()));
}

describe('gates', () => {
  it('tournament mode shows distances only', async () => {
    await setTournamentMode(true);
    render(<ShotAdviceCard {...props()} />);
    expect(await screen.findByText('Tournament mode: distances only')).toBeTruthy();
  });

  it('while the subscription loads: a spinner', () => {
    sub.loading = true;
    render(<ShotAdviceCard {...props()} />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });

  it('not subscribed: Unlock with Pro opens the paywall, which closes on subscribe or Close', () => {
    sub.subscriptionActive = false;
    render(<ShotAdviceCard {...props()} />);
    fireEvent.press(screen.getByText('Unlock with Pro'));
    fireEvent.press(screen.getByText('Unlock Ask Club Sense'));
    expect(screen.queryByText('Unlock Ask Club Sense')).toBeNull();
    fireEvent.press(screen.getByText('Unlock with Pro'));
    fireEvent.press(screen.getByText('Close'));
    expect(screen.queryByText('Unlock Ask Club Sense')).toBeNull();
    fireEvent.press(screen.getByText('Unlock with Pro'));
    fireEvent(screen.getByText('Unlock Ask Club Sense'), 'requestClose'); // swipe down / back
    expect(screen.queryByText('Unlock Ask Club Sense')).toBeNull();
  });
});

describe('asking', () => {
  it('sends the shot and shows the full advice', async () => {
    render(<ShotAdviceCard {...props()} />);
    fireEvent.press(screen.getByText('Rough'));
    fireEvent.press(screen.getByText('Into'));
    fireEvent.press(screen.getByText('20 mph'));
    fireEvent.press(screen.getByText('Uphill'));
    await ask();
    expect(getShotRecommendation).toHaveBeenCalledWith({
      distance_to_pin_yds: 150, distance_to_front_yds: 140, distance_to_back_yds: 162,
      hole: { number: 4, par: 4, length_yds: 380 }, shot_number: 2, lie: 'rough',
      wind: { direction: 'into', strength_mph: 20 }, elevation: 'uphill', hazards: [], gps_accuracy_yds: 4, source: 'osm',
    });
    expect(askButton()).toHaveTextContent('Ask Club Sense · 150 yds to the green');
    for (const t of ['Club Sense says (150 yds to the green):', '7 iron', 'or 6 iron', '3/4 swing', 'Middle of the green', 'Aim 5 yds left of the pin',
      '150', '158', '• Into the wind +8', 'High risk', 'Right side', 'Commit to it', '• Your 7 iron carries 155']) {
      expect(screen.getByText(t)).toBeTruthy();
    }
    expect(screen.getByText('• Front bunker: short is dead')).toBeTruthy();
    expect(screen.getByText('• Water')).toBeTruthy();
  });

  it('plain advice, minimal data, and empty replies', async () => {
    getShotRecommendation.mockResolvedValueOnce({ advice: 'Hit a 7' });
    const { unmount } = render(<ShotAdviceCard {...props()} />);
    await ask();
    expect(screen.getByText('Hit a 7')).toBeTruthy();
    getShotRecommendation.mockResolvedValueOnce({});
    await ask();
    expect(screen.getByText('No advice returned. Please try again.')).toBeTruthy();
    getShotRecommendation.mockResolvedValueOnce({ data: { club: 'PW', carryNeededYds: 100, playsLikeYds: 100, target: { aimSide: 'center' }, risk: { level: 'odd' } } });
    await ask();
    expect(screen.getByText('Aim at the pin')).toBeTruthy();
    expect(screen.getByText('Medium risk')).toBeTruthy();
    expect(screen.queryByText('Plays like')).toBeNull();
    getShotRecommendation.mockResolvedValueOnce({ data: { club: 'PW', shotType: 'flop', carryNeededYds: 100, playsLikeYds: 100, target: { aimSide: 'left', aimOffsetYds: 0 } } });
    await ask();
    expect(screen.getByText('Aim at the pin')).toBeTruthy();
    getShotRecommendation.mockResolvedValueOnce({ data: { club: 'PW', carryNeededYds: 100, playsLikeYds: 110 } });
    await ask();
    expect(screen.getByText('110')).toBeTruthy(); // adjusted, without notes
    unmount();
  });

  it('warns when the distance has changed since asking', async () => {
    const view = render(<ShotAdviceCard {...props()} />);
    await ask();
    view.rerender(<ShotAdviceCard {...props({ distances: { center: 120 } })} />);
    expect(screen.getByText('Distance changed — ask again')).toBeTruthy();
  });

  it('payload: hazards filtered, sorted, capped at 8, numbers bounded; optional fields left out', async () => {
    const hz = [
      { kind: 'tree' },
      null,
      { kind: 'water', side: 'left', reachYds: 200, inPlay: true, carryYds: 2000, lateralYds: -20.4 },
      { kind: 'bunker', side: 3, reachYds: 100, inPlay: true },
      ...Array.from({ length: 8 }, () => ({ kind: 'ob', inPlay: false })),
    ];
    render(<ShotAdviceCard {...props({
      distances: { center: 90, front: 0, back: 'x' }, hole: null, hazards: hz, gpsAccuracyYds: null, source: 'user', shotNumber: 30,
    })} />);
    await ask();
    const p = getShotRecommendation.mock.calls[0][0];
    expect(p.hazards).toHaveLength(8);
    expect(p.hazards.slice(0, 2)).toEqual([
      { kind: 'bunker', side: null, reach_yds: 100, carry_yds: null, lateral_yds: null, in_play: true },
      { kind: 'water', side: 'left', reach_yds: 200, carry_yds: null, lateral_yds: -20, in_play: true },
    ]);
    expect(p).toMatchObject({ hole: { number: null, par: null, length_yds: null }, source: 'user_pin', wind: { direction: 'calm', strength_mph: 0 } });
    for (const k of ['distance_to_front_yds', 'distance_to_back_yds', 'shot_number', 'gps_accuracy_yds']) expect(p).not.toHaveProperty(k);
  });

  it('unknown sources and non-array hazards are left out', async () => {
    render(<ShotAdviceCard {...props({ source: 'guess', hazards: null })} />);
    await ask();
    expect(getShotRecommendation.mock.calls[0][0]).not.toHaveProperty('source');
    expect(getShotRecommendation.mock.calls[0][0].hazards).toEqual([]);
  });
});

describe('a target tapped on the map', () => {
  it('advises for the tapped spot instead of the green, and says so', async () => {
    const view = render(<ShotAdviceCard {...props({ targetYds: 182.3 })} />);
    expect(askButton()).toHaveTextContent('Ask Club Sense · 182 yds to your target');
    await ask();
    expect(getShotRecommendation).toHaveBeenCalledWith({
      distance_to_pin_yds: 182, aim_point: 'map_target', distance_to_green_yds: 150,
      hole: { number: 4, par: 4, length_yds: 380 }, shot_number: 2, lie: 'fairway',
      wind: { direction: 'calm', strength_mph: 0 }, elevation: 'flat', hazards: [], gps_accuracy_yds: 4, source: 'osm',
    });
    expect(screen.getByText('Club Sense says (182 yds to your target):')).toBeTruthy();
    expect(screen.getByText('Aim 5 yds left of your target')).toBeTruthy();
    expect(screen.queryByText('Distance changed — ask again')).toBeNull();
    // Target cleared: same yardage kind no longer applies, so ask again.
    view.rerender(<ShotAdviceCard {...props({ targetYds: null })} />);
    expect(askButton()).toHaveTextContent('Ask Club Sense · 150 yds to the green');
    expect(screen.getByText('Distance changed — ask again')).toBeTruthy();
  });

  it('works without a GPS distance to the green (measured from the tee)', async () => {
    render(<ShotAdviceCard {...props({ distances: { center: null }, targetYds: 230 })} />);
    await ask();
    expect(getShotRecommendation.mock.calls[0][0]).toMatchObject({ distance_to_pin_yds: 230, aim_point: 'map_target' });
    expect(getShotRecommendation.mock.calls[0][0]).not.toHaveProperty('distance_to_green_yds');
    getShotRecommendation.mockResolvedValueOnce({ data: { club: 'PW', carryNeededYds: 100, playsLikeYds: 100 } });
    await ask();
    expect(screen.getByText('Aim at your target')).toBeTruthy();
  });

  it.each([
    [701, 'Your target is too far for club advice.'],
    [0.4, 'Your target is where you are standing.'],
  ])('target %p: disabled', (targetYds, reason) => {
    render(<ShotAdviceCard {...props({ targetYds })} />);
    expect(screen.getByText(reason)).toBeTruthy();
    fireEvent.press(screen.getAllByText('Ask Club Sense').at(-1));
    expect(getShotRecommendation).not.toHaveBeenCalled();
  });
});

describe('disabled states', () => {
  it.each([
    [{ center: null }, 'Waiting for a GPS distance to the green.'],
    [{ center: 701 }, 'Too far from the green for club advice.'],
    [{ center: 0.4 }, "You're on the green."],
    [undefined, 'Waiting for a GPS distance to the green.'],
  ])('%j', (distances, reason) => {
    render(<ShotAdviceCard {...props({ distances })} />);
    expect(screen.getByText(reason)).toBeTruthy();
    fireEvent.press(screen.getAllByText('Ask Club Sense').at(-1));
    expect(getShotRecommendation).not.toHaveBeenCalled();
  });

  it('weak GPS warning, with and without accuracy', () => {
    const view = render(<ShotAdviceCard {...props({ gpsQuality: 'poor', gpsAccuracyYds: 18.6 })} />);
    expect(screen.getByText('Weak GPS signal (±19 yds). Distances may be off.')).toBeTruthy();
    view.rerender(<ShotAdviceCard {...props({ gpsQuality: 'poor', gpsAccuracyYds: null })} />);
    expect(screen.getByText('Weak GPS signal. Distances may be off.')).toBeTruthy();
  });
});

describe('errors', () => {
  it('missing club distances link to My Clubs', async () => {
    getShotRecommendation.mockRejectedValueOnce(new Error('Set up your club distances first'));
    render(<ShotAdviceCard {...props()} />);
    await ask();
    fireEvent.press(screen.getByText('Set up your distances in My Clubs'));
    expect(router.push).toHaveBeenCalledWith('/clubs');
  });

  it('errors without a message get a generic one', async () => {
    getShotRecommendation.mockRejectedValueOnce({});
    render(<ShotAdviceCard {...props()} />);
    await ask();
    expect(screen.getByText('Something went wrong. Please try again.')).toBeTruthy();
  });

  it('subscription lapsed: refreshes the subscription instead of showing an error', async () => {
    getShotRecommendation.mockRejectedValueOnce(Object.assign(new Error('Active subscription required'), { code: 'subscription_required' }));
    render(<ShotAdviceCard {...props()} />);
    await ask();
    expect(sub.refreshSubscription).toHaveBeenCalled();
    expect(screen.queryByText('Active subscription required')).toBeNull();
  });

  it('offline: disabled for a few seconds, then available again', async () => {
    jest.useFakeTimers();
    try {
      getShotRecommendation.mockRejectedValueOnce(Object.assign(new Error('No connection.'), { offline: true }));
      render(<ShotAdviceCard {...props()} />);
      await ask();
      expect(screen.getByText('No connection. Try again in a moment.')).toBeTruthy();
      await act(() => jest.advanceTimersByTimeAsync(8000));
      expect(askButton()).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('hole and shot changes', () => {
  it('a reply arriving after moving to another hole is ignored', async () => {
    let resolve;
    let reject;
    getShotRecommendation
      .mockImplementationOnce(() => new Promise((r) => { resolve = r; }))
      .mockImplementationOnce(() => new Promise((_, r) => { reject = r; }));
    const view = render(<ShotAdviceCard {...props()} />);
    act(() => { fireEvent.press(askButton()); });
    view.rerender(<ShotAdviceCard {...props({ hole: { number: 5, par: 3 } })} />);
    await act(async () => resolve({ data: DATA }));
    expect(screen.queryByText('7 iron')).toBeNull();
    act(() => { fireEvent.press(askButton()); });
    view.rerender(<ShotAdviceCard {...props({ hole: { number: 6, par: 3 } })} />);
    await act(async () => reject(new Error('late')));
    expect(screen.queryByText('late')).toBeNull();
  });

  it('the button shows a spinner and is disabled while asking', async () => {
    let resolve;
    getShotRecommendation.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    render(<ShotAdviceCard {...props()} />);
    act(() => { fireEvent.press(askButton()); });
    expect(screen.getByLabelText('Asking Club Sense')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Asking Club Sense'));
    await act(async () => resolve({ data: DATA }));
    expect(getShotRecommendation).toHaveBeenCalledTimes(1);
  });

  it('tee shot defaults the lie to Tee; later shots switch to Fairway but keep a manual choice', async () => {
    const view = render(<ShotAdviceCard {...props({ shotNumber: 1 })} />);
    const selected = (name) => screen.getByRole('button', { name, selected: true });
    expect(selected('Tee')).toBeTruthy();
    view.rerender(<ShotAdviceCard {...props({ shotNumber: 2 })} />);
    expect(selected('Fairway')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Sand' }));
    view.rerender(<ShotAdviceCard {...props({ shotNumber: 3 })} />);
    expect(selected('Sand')).toBeTruthy();
  });
});
