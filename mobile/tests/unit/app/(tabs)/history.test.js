import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import HistoryScreen from '../../../../app/(tabs)/history';

jest.mock('../../../../src/api', () => ({ getRounds: jest.fn(), deleteRound: jest.fn() }));
const api = require('../../../../src/api');

const ROUNDS = [
  {
    round_id: 1, course_name: 'Torrey Pines', course_id: 9, started_at: '2026-12-01T18:00:00Z', total_score: 9, total_vs_par: 1,
    holes: [
      { hole_number: 1, par: 4, strokes: 5, score_vs_par: 1, fairway_hit: true, gir: false },
      { hole_number: 2, par: null, strokes: 4, score_vs_par: null, fairway_hit: false, gir: true },
      { hole_number: 3, par: 4, strokes: 3, score_vs_par: -1 },
      { hole_number: 4, par: 3, strokes: 3, score_vs_par: 0 },
    ],
  },
  { round_id: 2, course_name: null, course_id: null, started_at: '2026-11-01T18:00:00Z', total_score: null, total_vs_par: null, holes: [] },
];

let alertButtons;
beforeEach(() => {
  alertButtons = null;
  jest.spyOn(Alert, 'alert').mockImplementation((title, msg, buttons) => { alertButtons = buttons; });
  api.getRounds.mockResolvedValue(ROUNDS);
  api.deleteRound.mockResolvedValue();
});

async function mount() {
  render(<HistoryScreen />);
  await act(async () => {});
}

it('spinner while loading, then the list', async () => {
  render(<HistoryScreen />);
  expect(screen.getByLabelText('Loading')).toBeTruthy();
  await act(async () => {});
  expect(screen.getByText('Torrey Pines')).toBeTruthy();
  expect(screen.getByText('GPS')).toBeTruthy();
  expect(screen.getByText('Unnamed Course')).toBeTruthy();
  expect(screen.getByText('9 (+1)')).toBeTruthy();
  expect(screen.getByText('-')).toBeTruthy();
});

it('empty history', async () => {
  api.getRounds.mockResolvedValueOnce([]);
  await mount();
  expect(screen.getByText('No rounds yet')).toBeTruthy();
});

it('load errors are shown', async () => {
  api.getRounds.mockRejectedValueOnce(new Error('offline'));
  await mount();
  expect(Alert.alert).toHaveBeenCalledWith('Error', 'offline');
});

it('tapping a round expands its scorecard; tapping again collapses; empty rounds stay closed', async () => {
  await mount();
  fireEvent.press(screen.getByText('Torrey Pines'));
  for (const t of ['Hole', '+/-', '+1', 'E', '-1']) expect(screen.getAllByText(t).length).toBeGreaterThan(0);
  expect(screen.getAllByText('✓')).toHaveLength(2);
  fireEvent.press(screen.getByText('Torrey Pines'));
  expect(screen.queryByText('GIR')).toBeNull();
  fireEvent.press(screen.getByText('Unnamed Course'));
  expect(screen.queryByText('GIR')).toBeNull();
});

it('an expanded round with no totals shows dashes', async () => {
  api.getRounds.mockResolvedValueOnce([{ ...ROUNDS[0], total_score: null, total_vs_par: null }]);
  await mount();
  fireEvent.press(screen.getByText('Torrey Pines'));
  expect(screen.getAllByText('-').length).toBeGreaterThanOrEqual(3);
});

it('delete asks first, then deletes and reloads (collapsing it if open)', async () => {
  await mount();
  fireEvent.press(screen.getByText('Torrey Pines'));
  fireEvent.press(screen.getByLabelText('Delete round at Torrey Pines'));
  expect(Alert.alert).toHaveBeenCalledWith('Delete Round', 'Delete this round at Torrey Pines?', expect.any(Array));
  expect(alertButtons[0]).toMatchObject({ text: 'Cancel', style: 'cancel' });
  api.getRounds.mockResolvedValueOnce([ROUNDS[1]]);
  await act(async () => alertButtons[1].onPress());
  expect(api.deleteRound).toHaveBeenCalledWith(1);
  expect(screen.queryByText('Torrey Pines')).toBeNull();
});

it('deleting a closed round; delete errors are shown', async () => {
  await mount();
  fireEvent.press(screen.getByLabelText('Delete round at Unnamed Course'));
  expect(Alert.alert).toHaveBeenCalledWith('Delete Round', 'Delete this round at Unnamed Course?', expect.any(Array));
  await act(async () => alertButtons[1].onPress());
  expect(api.deleteRound).toHaveBeenCalledWith(2);
  fireEvent.press(screen.getByLabelText('Delete round at Torrey Pines'));
  api.deleteRound.mockRejectedValueOnce(new Error('denied'));
  await act(async () => alertButtons[1].onPress());
  expect(Alert.alert).toHaveBeenLastCalledWith('Error', 'denied');
});
