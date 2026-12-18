import { Alert, AppState, Linking, RefreshControl } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import ProfileScreen from '../../../../app/(tabs)/profile';
import { router } from '../../../helpers/routerMock';
import { setTournamentMode } from '../../../../src/settings';
import { getTestPoint, setTestLocation } from '../../../../src/location/testLocation';

jest.mock('../../../../src/api', () => ({
  getProfile: jest.fn(), syncSubscription: jest.fn(), changePassword: jest.fn(), deleteAccount: jest.fn(),
}));
jest.mock('../../../../src/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../../../src/SubscriptionContext', () => ({ useSubscription: jest.fn() }));
jest.mock('../../../../src/PaywallScreen', () => {
  const { Text, TouchableOpacity } = require('react-native');
  return { PaywallScreen: ({ onSubscribed }) => <TouchableOpacity onPress={onSubscribed}><Text>paywall</Text></TouchableOpacity> };
});
const api = require('../../../../src/api');
const { useAuth } = require('../../../../src/AuthContext');
const { useSubscription } = require('../../../../src/SubscriptionContext');

const FUTURE = '2030-06-15T12:00:00Z';
const ACTIVE = {
  first_name: 'Ann', last_name: 'Lee', email: 'a@b.c',
  subscription_active: true, subscription_expires_at: FUTURE, subscription_will_renew: true, has_apple_subscription: true,
};

let alertButtons;
let appStateListener;
let applySubscription;
let signOut;
beforeEach(async () => {
  alertButtons = null;
  jest.spyOn(Alert, 'alert').mockImplementation((t, m, buttons) => { alertButtons = buttons; });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
    appStateListener = fn;
    return { remove: jest.fn() };
  });
  applySubscription = jest.fn();
  signOut = jest.fn(async () => {});
  useAuth.mockReturnValue({ signOut });
  useSubscription.mockReturnValue({ applySubscription });
  api.getProfile.mockResolvedValue({ ...ACTIVE, has_apple_subscription: false });
  api.syncSubscription.mockResolvedValue({ ok: true, subscription_active: true, subscription_expires_at: FUTURE, subscription_will_renew: true });
  await setTournamentMode(false);
});

async function mount() {
  const view = render(<ProfileScreen />);
  await act(async () => {});
  return view;
}

describe('loading the profile', () => {
  it('spinner, then account details and an active subscription', async () => {
    render(<ProfileScreen />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    await act(async () => {});
    expect(screen.getByText('Ann Lee')).toBeTruthy();
    expect(screen.getByText('a@b.c')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText(/Renews or expires: June 1[45], 2030/)).toBeTruthy();
    expect(applySubscription).toHaveBeenCalledWith(expect.objectContaining({ email: 'a@b.c' }));
    expect(api.syncSubscription).not.toHaveBeenCalled(); // no Apple subscription to confirm
  });

  it('an active Apple subscription is confirmed with Apple in the background', async () => {
    api.getProfile.mockResolvedValueOnce(ACTIVE);
    let finish;
    api.syncSubscription.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    render(<ProfileScreen />);
    await act(async () => {});
    expect(screen.getByText('Checking with Apple…')).toBeTruthy();
    await act(async () => finish({ ok: true, subscription_active: true, subscription_expires_at: FUTURE, subscription_will_renew: false }));
    expect(screen.getByText('Canceled')).toBeTruthy();
    expect(screen.queryByText('Checking with Apple…')).toBeNull();
    expect(applySubscription).toHaveBeenLastCalledWith(expect.objectContaining({ subscription_will_renew: false }));
  });

  it('a failed or not-ok sync keeps the stored status', async () => {
    api.getProfile.mockResolvedValue(ACTIVE);
    api.syncSubscription.mockRejectedValueOnce(new Error('offline'));
    const view = await mount();
    expect(screen.getByText('Active')).toBeTruthy();
    view.unmount();
    api.syncSubscription.mockResolvedValueOnce({ ok: false });
    await mount();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(applySubscription).toHaveBeenCalledTimes(2);
  });

  it('a failed first load shows the error and an empty profile', async () => {
    api.getProfile.mockRejectedValueOnce(new Error('offline'));
    await mount();
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'offline');
    expect(screen.getAllByText('-')).toHaveLength(2);
    expect(screen.getByText('No active subscription')).toBeTruthy();
  });

  it('pull to refresh reloads without the full-screen spinner', async () => {
    const view = await mount();
    api.getProfile.mockResolvedValueOnce({ ...ACTIVE, has_apple_subscription: false, first_name: 'Bea', last_name: null });
    // Pull-to-refresh has no accessible handle; call the RefreshControl's handler directly.
    await act(async () => view.UNSAFE_getByType(RefreshControl).props.onRefresh());
    expect(screen.getByText('Bea')).toBeTruthy();
    expect(screen.queryByLabelText('Loading')).toBeNull();
  });
});

describe('subscription card', () => {
  it('canceled without an end date', async () => {
    api.getProfile.mockResolvedValueOnce({ ...ACTIVE, has_apple_subscription: false, subscription_will_renew: false, subscription_expires_at: null });
    await mount();
    expect(screen.getByText('Your subscription is canceled. You still have access until the end of your billing period.')).toBeTruthy();
  });

  it('manage opens the App Store page, and coming back re-checks with Apple', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    await mount();
    appStateListener('active'); // not managing yet: nothing
    expect(api.getProfile).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByText('Open subscription settings'));
    expect(open).toHaveBeenCalledWith('https://apps.apple.com/account/subscriptions');
    appStateListener('background');
    await act(async () => appStateListener('active'));
    expect(api.getProfile).toHaveBeenCalledTimes(2);
  });

  it('manage falls back to instructions when the link fails (canceled card)', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no'));
    api.getProfile.mockResolvedValueOnce({ ...ACTIVE, has_apple_subscription: false, subscription_will_renew: false });
    await mount();
    await act(async () => fireEvent.press(screen.getByText('Open subscription settings')));
    expect(Alert.alert).toHaveBeenCalledWith('Manage Subscription', expect.stringContaining('Settings → Apple ID → Subscriptions'));
  });

  it('subscribe or restore opens the paywall; subscribing closes it and reloads', async () => {
    api.getProfile.mockResolvedValueOnce({ email: 'a@b.c', subscription_active: false });
    await mount();
    fireEvent.press(screen.getByText('Subscribe or restore'));
    await act(async () => fireEvent.press(screen.getByText('paywall')));
    expect(api.getProfile).toHaveBeenCalledTimes(2);
    fireEvent.press(screen.getByText('Restore purchases'));
    fireEvent.press(screen.getByText('Close'));
  });
});

it('tournament mode switch', async () => {
  await mount();
  await act(async () => fireEvent(screen.getByLabelText('Tournament mode'), 'valueChange', true));
  expect(screen.getByLabelText('Tournament mode').props.value).toBe(true);
});

describe('Test location switch', () => {
  const realDev = global.__DEV__;
  beforeAll(() => getTestPoint()); // load the saved setting before any screen mounts
  afterEach(async () => {
    global.__DEV__ = realDev;
    await act(() => setTestLocation({ enabled: false, point: null }));
  });

  it('development build: turns Test location on', async () => {
    await mount();
    expect(screen.getByText(/pretend to be on a course/)).toBeTruthy();
    await act(async () => fireEvent(screen.getByLabelText('Test location'), 'valueChange', true));
    expect(screen.getByLabelText('Test location').props.value).toBe(true);
    await act(() => setTestLocation({ point: [1, 2] }));
    expect(await getTestPoint()).toEqual([1, 2]);
  });

  it('App Store build: not shown', async () => {
    global.__DEV__ = false;
    await mount();
    expect(screen.queryByLabelText('Test location')).toBeNull();
    expect(screen.getByLabelText('Tournament mode')).toBeTruthy();
  });
});

describe('change password', () => {
  async function open() {
    await mount();
    fireEvent.press(screen.getAllByText('Change password')[0]); // the button (the modal title comes later)
  }
  function fill(cur = 'old', next = 'newpass', confirm = next) {
    fireEvent.changeText(screen.getByPlaceholderText('Current password'), cur);
    fireEvent.changeText(screen.getByPlaceholderText('New password'), next);
    fireEvent.changeText(screen.getByPlaceholderText('Confirm new password'), confirm);
  }
  const update = () => act(async () => fireEvent.press(screen.getByText('Update')));

  it.each([
    [['', 'newpass'], 'Fill in all fields'],
    [['old', 'abc'], 'New password must be at least 6 characters'],
    [['old', 'newpass', 'other12'], 'New passwords do not match'],
  ])('validation %j', async (args, msg) => {
    await open();
    fill(...args);
    await update();
    expect(Alert.alert).toHaveBeenCalledWith('Error', msg);
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('updates and clears the form; errors are shown; cancel clears', async () => {
    await open();
    fill();
    api.changePassword.mockRejectedValueOnce(new Error('Current password is incorrect'));
    await update();
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'Current password is incorrect');
    let finish;
    api.changePassword.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    act(() => { fireEvent.press(screen.getByText('Update')); });
    expect(screen.getByText('Updating...')).toBeTruthy();
    await act(async () => finish({}));
    expect(api.changePassword).toHaveBeenLastCalledWith('old', 'newpass');
    expect(Alert.alert).toHaveBeenLastCalledWith('Success', 'Password updated');
    fireEvent.press(screen.getAllByText('Change password')[0]);
    expect(screen.getByPlaceholderText('Current password').props.value).toBe('');
    fireEvent.changeText(screen.getByPlaceholderText('Current password'), 'x');
    fireEvent.press(screen.getByText('Cancel'));
    fireEvent.press(screen.getAllByText('Change password')[0]);
    expect(screen.getByPlaceholderText('Current password').props.value).toBe('');
  });
});

describe('delete account', () => {
  it('asks first, then deletes, signs out and returns to sign-in', async () => {
    await mount();
    fireEvent.press(screen.getByText('Delete Account'));
    expect(alertButtons[0]).toMatchObject({ text: 'Cancel' });
    let finish;
    api.deleteAccount.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    act(() => { alertButtons[1].onPress(); });
    expect(screen.getByText('Deleting...')).toBeTruthy();
    await act(async () => finish());
    expect(signOut).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/login');
  });

  it('errors are shown', async () => {
    api.deleteAccount.mockRejectedValueOnce(new Error('Could not delete'));
    await mount();
    fireEvent.press(screen.getByText('Delete Account'));
    await act(async () => alertButtons[1].onPress());
    expect(Alert.alert).toHaveBeenLastCalledWith('Error', 'Could not delete');
    expect(signOut).not.toHaveBeenCalled();
  });
});
