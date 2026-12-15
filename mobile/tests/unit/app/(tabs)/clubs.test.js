import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import ClubsScreen from '../../../../app/(tabs)/clubs';

jest.mock('../../../../src/api', () => ({ getProfile: jest.fn(), setupClubs: jest.fn() }));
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
  api.getProfile.mockResolvedValue({ clubs: { Driver: 250, '7-Iron': 150 } });
  api.setupClubs.mockResolvedValue({});
});

async function mount() {
  const view = render(<ClubsScreen />);
  await act(async () => {});
  return view;
}

it('gates on the subscription and shows a spinner while loading', async () => {
  sub.loading = true;
  const view = render(<ClubsScreen />);
  expect(screen.getByLabelText('Loading')).toBeTruthy();
  expect(sub.refreshSubscription).toHaveBeenCalled();
  sub.loading = false;
  sub.subscriptionActive = false;
  view.rerender(<ClubsScreen />);
  expect(screen.getByText('Unlock My Clubs')).toBeTruthy();
  sub.subscriptionActive = true;
  view.rerender(<ClubsScreen />);
  await act(async () => {});
});

it('shows a spinner until the clubs load', () => {
  api.getProfile.mockImplementationOnce(() => new Promise(() => {}));
  render(<ClubsScreen />);
  expect(screen.getByLabelText('Loading')).toBeTruthy();
});

it('lists saved clubs in bag order', async () => {
  await mount();
  expect(screen.getByText('Driver')).toBeTruthy();
  expect(screen.getByText('250 yds')).toBeTruthy();
  expect(screen.getByText('150 yds')).toBeTruthy();
  expect(screen.getByText('Edit')).toBeTruthy();
});

it('no clubs (empty, missing, or a failed load): empty state with Add New', async () => {
  for (const arrange of [
    () => api.getProfile.mockResolvedValueOnce({ clubs: {} }),
    () => api.getProfile.mockResolvedValueOnce({ clubs: null }),
    () => api.getProfile.mockRejectedValueOnce(new Error('offline')),
  ]) {
    arrange();
    const view = await mount();
    expect(screen.getByText('No clubs saved')).toBeTruthy();
    expect(screen.getByText('Add New')).toBeTruthy();
    view.unmount();
  }
});

it('edits: change, clear, junk becomes 0, save', async () => {
  await mount();
  fireEvent.press(screen.getByText('Edit'));
  expect(screen.getByText('Edit Clubs')).toBeTruthy();
  const inputs = screen.getAllByPlaceholderText('yards');
  expect(inputs).toHaveLength(15);
  fireEvent.changeText(inputs[0], '260');
  fireEvent.changeText(inputs[8], '');
  fireEvent.changeText(inputs[11], 'abc');
  await act(async () => fireEvent.press(screen.getByText('Save Changes')));
  expect(api.setupClubs).toHaveBeenCalledWith({ Driver: 260, 'Pitching Wedge': 0 });
  expect(screen.getByText('260 yds')).toBeTruthy();
  expect(screen.queryByText('150 yds')).toBeNull();
});

it('distances are kept within 0-500 yards (the database refuses anything else)', async () => {
  await mount();
  fireEvent.press(screen.getByText('Edit'));
  const inputs = screen.getAllByPlaceholderText('yards');
  fireEvent.changeText(inputs[0], '9999');
  fireEvent.changeText(inputs[1], '-40');
  await act(async () => fireEvent.press(screen.getByText('Save Changes')));
  expect(api.setupClubs.mock.calls[0][0]).toMatchObject({ Driver: 500, '3-Wood': 0 });
});

it('adding from empty needs at least one distance; cancel discards', async () => {
  api.getProfile.mockResolvedValueOnce({ clubs: {} });
  await mount();
  fireEvent.press(screen.getByText('Add New'));
  expect(screen.getByText('Add Clubs')).toBeTruthy();
  await act(async () => fireEvent.press(screen.getByText('Save Changes')));
  expect(Alert.alert).toHaveBeenCalledWith('Error', 'Please enter at least one club distance');
  fireEvent.changeText(screen.getAllByPlaceholderText('yards')[0], '200');
  fireEvent.press(screen.getByText('Cancel'));
  expect(screen.getByText('No clubs saved')).toBeTruthy();
});

it('save errors are shown and editing stays open; progress text', async () => {
  await mount();
  fireEvent.press(screen.getByText('Edit'));
  let fail;
  api.setupClubs.mockImplementationOnce(() => new Promise((_, r) => { fail = r; }));
  act(() => { fireEvent.press(screen.getByText('Save Changes')); });
  expect(screen.getByText('Saving...')).toBeTruthy();
  await act(async () => fail(new Error('denied')));
  expect(Alert.alert).toHaveBeenCalledWith('Error', 'denied');
  expect(screen.getByText('Edit Clubs')).toBeTruthy();
});
