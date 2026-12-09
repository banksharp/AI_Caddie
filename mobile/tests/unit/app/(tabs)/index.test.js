import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import CaddieScreen from '../../../../app/(tabs)/index';

jest.mock('../../../../src/api', () => ({ getClubRecommendation: jest.fn(), getCourseStrategy: jest.fn() }));
jest.mock('../../../../src/SubscriptionContext', () => ({ useSubscription: jest.fn() }));
jest.mock('../../../../src/PaywallScreen', () => {
  const { Text } = require('react-native');
  return { PaywallScreen: ({ title }) => <Text>{title}</Text> };
});
const api = require('../../../../src/api');
const { useSubscription } = require('../../../../src/SubscriptionContext');

let sub;
beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  sub = { subscriptionActive: true, loading: false, refreshSubscription: jest.fn() };
  useSubscription.mockImplementation(() => sub);
});

function fillClub() {
  fireEvent.changeText(screen.getByPlaceholderText('Distance to hole (yards)'), '150');
  fireEvent.changeText(screen.getByPlaceholderText('Lie (fairway, rough, sand...)'), 'rough');
  fireEvent.changeText(screen.getByPlaceholderText('Wind (calm, headwind, tailwind...)'), 'calm');
}
function fillStrategy() {
  fireEvent.press(screen.getByText('Strategy'));
  fireEvent.changeText(screen.getByPlaceholderText('Par (3, 4, or 5)'), '4');
  fireEvent.changeText(screen.getByPlaceholderText('Hole length (yards)'), '380');
  fireEvent.changeText(screen.getByPlaceholderText('Hazards (water, bunkers, OB...)'), 'water');
  fireEvent.changeText(screen.getByPlaceholderText('Hole shape (straight, dogleg left...)'), 'dogleg');
}

it('refreshes the subscription on focus; gates on loading and Pro', () => {
  sub.loading = true;
  const view = render(<CaddieScreen />);
  expect(screen.getByLabelText('Loading')).toBeTruthy();
  expect(sub.refreshSubscription).toHaveBeenCalled();
  sub.loading = false;
  sub.subscriptionActive = false;
  view.rerender(<CaddieScreen />);
  expect(screen.getByText('Unlock Club Rec & Strategy')).toBeTruthy();
});

describe('club recommendation', () => {
  it('needs every field', async () => {
    render(<CaddieScreen />);
    await act(async () => fireEvent.press(screen.getByText('Get Recommendation')));
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'Please fill in all fields');
  });

  it('shows the structured answer', async () => {
    api.getClubRecommendation.mockResolvedValueOnce({ data: { recommendedClub: '7 iron', why: ['Your 7 carries 150'], tips: ['Smooth tempo'] } });
    render(<CaddieScreen />);
    fillClub();
    await act(async () => fireEvent.press(screen.getByText('Get Recommendation')));
    expect(api.getClubRecommendation).toHaveBeenCalledWith('150', 'rough', 'calm');
    for (const t of ['Club Sense Says:', '7 iron', '• Your 7 carries 150', '• Smooth tempo']) expect(screen.getByText(t)).toBeTruthy();
  });

  it('missing lists, plain advice, errors and progress', async () => {
    api.getClubRecommendation.mockResolvedValueOnce({ data: { recommendedClub: 'PW' } });
    render(<CaddieScreen />);
    fillClub();
    await act(async () => fireEvent.press(screen.getByText('Get Recommendation')));
    expect(screen.getByText('PW')).toBeTruthy();
    api.getClubRecommendation.mockResolvedValueOnce({ advice: 'Hit a 9' });
    await act(async () => fireEvent.press(screen.getByText('Get Recommendation')));
    expect(screen.getByText('Hit a 9')).toBeTruthy();
    api.getClubRecommendation.mockRejectedValueOnce(new Error('Active subscription required'));
    await act(async () => fireEvent.press(screen.getByText('Get Recommendation')));
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'Active subscription required');
    let finish;
    api.getClubRecommendation.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    act(() => { fireEvent.press(screen.getByText('Get Recommendation')); });
    expect(screen.getByText('Thinking...')).toBeTruthy();
    expect(screen.getByLabelText('Thinking')).toBeTruthy();
    await act(async () => finish(null));
  });
});

describe('course strategy', () => {
  it('needs every field', async () => {
    render(<CaddieScreen />);
    fireEvent.press(screen.getByText('Strategy'));
    await act(async () => fireEvent.press(screen.getByText('Get Strategy')));
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'Please fill in all fields');
  });

  it('shows every part of a full plan', async () => {
    api.getCourseStrategy.mockResolvedValueOnce({ data: {
      teeShot: { club: 'Driver', aim: 'Left center', shape: 'Draw', notes: 'Water right' },
      secondShot: { situation: 'Layup', club: '7 iron', aim: '100 out', notes: 'Full wedge in' },
      otherShots: [null, { club: '' }, { situation: 'Chip', club: 'SW', aim: 'Fringe', notes: 'Bump it' }, { notes: 'Only notes' }],
      approach: { club: 'PW', aim: 'Middle', notes: 'Long is fine' },
      avoid: ['Short right'],
      notes: ['Wind matters'],
    } });
    render(<CaddieScreen />);
    fillStrategy();
    await act(async () => fireEvent.press(screen.getByText('Get Strategy')));
    expect(api.getCourseStrategy).toHaveBeenCalledWith('4', '380', 'water', 'dogleg');
    for (const t of ['Tee shot', 'Driver', 'Left center', 'Draw', 'Water right', 'Layup', '7 iron', '100 out', 'Full wedge in',
      'Chip', 'SW', 'Fringe', 'Bump it', 'Shot 4', 'Only notes', 'Approach to green', 'PW', 'Middle', 'Long is fine',
      'Avoid', '• Short right', 'Notes', '• Wind matters']) {
      expect(screen.getByText(t)).toBeTruthy();
    }
  });

  it('a sparse plan uses placeholders and skips empty parts', async () => {
    api.getCourseStrategy.mockResolvedValueOnce({ data: {
      teeShot: {}, secondShot: { club: '9 iron' }, approach: {}, avoid: [], notes: [],
    } });
    render(<CaddieScreen />);
    fillStrategy();
    await act(async () => fireEvent.press(screen.getByText('Get Strategy')));
    expect(screen.getAllByText('-')).toHaveLength(4);
    expect(screen.getByText('Second shot')).toBeTruthy();
    expect(screen.queryByText('Avoid')).toBeNull();
    expect(screen.queryByText('Notes')).toBeNull();
  });

  it('an empty plan shows only the heading; a second shot without a club is skipped', async () => {
    api.getCourseStrategy.mockResolvedValueOnce({ data: { secondShot: { aim: 'x' } } });
    render(<CaddieScreen />);
    fillStrategy();
    await act(async () => fireEvent.press(screen.getByText('Get Strategy')));
    expect(screen.getByText('Club Sense Says:')).toBeTruthy();
    expect(screen.queryByText('Second shot')).toBeNull();
  });

  it('errors and progress; switching modes clears the answer', async () => {
    render(<CaddieScreen />);
    fillStrategy();
    api.getCourseStrategy.mockRejectedValueOnce(new Error('Too many requests'));
    await act(async () => fireEvent.press(screen.getByText('Get Strategy')));
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'Too many requests');
    let finish;
    api.getCourseStrategy.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    act(() => { fireEvent.press(screen.getByText('Get Strategy')); });
    expect(screen.getByText('Analyzing...')).toBeTruthy();
    await act(async () => finish({ advice: 'Play safe' }));
    expect(screen.getByText('Play safe')).toBeTruthy();
    fireEvent.press(screen.getByText('Club Rec'));
    expect(screen.queryByText('Play safe')).toBeNull();
  });
});
