import { Alert, Linking, Platform } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as iap from 'expo-iap';
import { PaywallScreen } from '../../../src/PaywallScreen';

jest.mock('../../../src/api', () => ({ verifySubscription: jest.fn(async () => ({})) }));
jest.mock('../../../src/SubscriptionContext', () => ({ useSubscription: jest.fn() }));
jest.mock('../../../src/AuthContext', () => ({ useAuth: jest.fn() }));
const api = require('../../../src/api');
const { useSubscription } = require('../../../src/SubscriptionContext');
const { useAuth } = require('../../../src/AuthContext');

const DAY = 86400000;
let refreshSubscription;
beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  refreshSubscription = jest.fn(async () => {});
  useSubscription.mockReturnValue({ refreshSubscription });
  useAuth.mockReturnValue({ user: { id: 'user-1' } });
  iap.fetchProducts.mockResolvedValue([{ id: 'caiddie_pro_monthly' }]);
  iap.requestPurchase.mockResolvedValue({ transactionId: 'T1' });
  iap.getAvailablePurchases.mockResolvedValue([]);
  iap.finishTransaction.mockResolvedValue();
});

const subscribe = (label = 'Subscribe monthly') => act(async () => fireEvent.press(screen.getByText(label)));
const restore = () => act(async () => fireEvent.press(screen.getByText('Restore purchases')));
const purchase = (productId, expiresIn, extra = {}) => ({ productId, expirationDateIOS: expiresIn == null ? undefined : Date.now() + expiresIn, ...extra });

describe('subscribe', () => {
  it('monthly: buys through Apple bound to the account, verifies on the server, then refreshes', async () => {
    const onSubscribed = jest.fn();
    render(<PaywallScreen onSubscribed={onSubscribed} />);
    expect(screen.getByText('Unlock Club Sense Pro')).toBeTruthy();
    await subscribe();
    expect(iap.requestPurchase).toHaveBeenCalledWith({
      request: { apple: { sku: 'caiddie_pro_monthly', appAccountToken: 'user-1' }, google: { skus: ['caiddie_pro_monthly'] } },
      type: 'subs',
    });
    expect(iap.fetchProducts).toHaveBeenCalledWith({ skus: ['caiddie_pro_monthly', 'caiddie_pro_yearly'], type: 'subs' });
    expect(api.verifySubscription).toHaveBeenCalledWith('T1');
    expect(iap.finishTransaction).toHaveBeenCalledWith({ purchase: { transactionId: 'T1' }, isConsumable: false });
    expect(refreshSubscription).toHaveBeenCalled();
    expect(onSubscribed).toHaveBeenCalled();
  });

  it('yearly with a custom title; array results; finishTransaction errors are ignored; no callback is fine', async () => {
    iap.requestPurchase.mockResolvedValueOnce([{ transactionId: 'T2' }]);
    iap.finishTransaction.mockRejectedValueOnce(new Error('x'));
    render(<PaywallScreen title="T" subtitle="S" />);
    expect(screen.getByText('T')).toBeTruthy();
    expect(screen.getByText('S')).toBeTruthy();
    fireEvent.press(screen.getByText('Yearly'));
    await subscribe('Subscribe yearly');
    expect(iap.requestPurchase.mock.calls[0][0].request.apple.sku).toBe('caiddie_pro_yearly');
    expect(api.verifySubscription).toHaveBeenCalledWith('T2');
    fireEvent.press(screen.getByText('Monthly'));
    expect(screen.getByText('Subscribe monthly')).toBeTruthy();
  });

  it.each([
    ['signed out', () => useAuth.mockReturnValue({ user: null }), 'You must be signed in to subscribe.'],
    ['no products', () => iap.fetchProducts.mockResolvedValueOnce([]), /Subscription products not found/],
    ['null products', () => iap.fetchProducts.mockResolvedValueOnce(null), /Subscription products not found/],
    ['no transaction id', () => iap.requestPurchase.mockResolvedValueOnce({}), 'Could not get transaction ID.'],
    ['server rejects', () => api.verifySubscription.mockRejectedValueOnce(new Error('Subscription already expired')), 'Subscription already expired'],
    ['empty error', () => iap.requestPurchase.mockRejectedValueOnce(new Error('')), 'Purchase failed'],
  ])('%s: shows the error', async (_, arrange, msg) => {
    arrange();
    render(<PaywallScreen />);
    await subscribe();
    expect(Alert.alert).toHaveBeenCalledWith('Purchase failed', expect.anything());
    const shown = Alert.alert.mock.calls[0][1];
    if (msg instanceof RegExp) expect(shown).toMatch(msg);
    else expect(shown).toBe(msg);
  });

  it('cancelling stays quiet', async () => {
    iap.requestPurchase.mockResolvedValueOnce([]);
    render(<PaywallScreen />);
    await subscribe();
    iap.requestPurchase.mockRejectedValueOnce(new Error('User cancelled the purchase'));
    await subscribe();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it.each([
    [new Error('This item is already owned')],
    [new Error('Already purchased')],
    [new Error('You are already subscribed')],
    [{ code: 'E_ALREADY_OWNED' }],
    [{ code: 'E_ITEM_ALREADY_OWNED' }],
  ])('"already owned" (%p) uses the active StoreKit subscription', async (err) => {
    iap.requestPurchase.mockRejectedValueOnce(err);
    iap.getAvailablePurchases.mockResolvedValueOnce([
      purchase('other_product', DAY, { transactionId: 'X' }),
      purchase('caiddie_pro_monthly', -DAY, { transactionId: 'OLD' }),
      purchase('caiddie_pro_yearly', 30 * DAY, { transactionId: 'ACTIVE' }),
    ]);
    render(<PaywallScreen />);
    await subscribe();
    expect(iap.restorePurchases).toHaveBeenCalled();
    expect(api.verifySubscription).toHaveBeenCalledWith('ACTIVE');
  });

  it('"already owned" but nothing active: shows the original error', async () => {
    iap.requestPurchase.mockRejectedValueOnce(new Error('already owned'));
    iap.getAvailablePurchases.mockResolvedValueOnce([purchase('caiddie_pro_monthly', -DAY, { transactionId: 'OLD' })]);
    render(<PaywallScreen />);
    await subscribe();
    expect(Alert.alert).toHaveBeenCalledWith('Purchase failed', 'already owned');
  });

  it('errors that are not "already owned", including odd values, are shown as is', async () => {
    render(<PaywallScreen />);
    iap.requestPurchase.mockRejectedValueOnce({ code: 'E_NETWORK' });
    await subscribe();
    iap.requestPurchase.mockRejectedValueOnce(undefined);
    await subscribe();
    expect(Alert.alert.mock.calls.map((c) => c[1])).toEqual(['Purchase failed', 'Purchase failed']);
    expect(iap.getAvailablePurchases).not.toHaveBeenCalled();
  });
});

it('shows a spinner while purchasing', async () => {
  let finish;
  iap.initConnection.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
  render(<PaywallScreen />);
  act(() => { fireEvent.press(screen.getByText('Subscribe monthly')); });
  expect(screen.getByLabelText('Purchasing')).toBeTruthy();
  await act(async () => finish());
});

describe('restore', () => {
  it('verifies the latest entitled subscription', async () => {
    const onSubscribed = jest.fn();
    iap.getAvailablePurchases.mockResolvedValueOnce([
      purchase('caiddie_pro_monthly', 10 * DAY, { transactionId: 'A', transactionDate: 1 }),
      purchase('caiddie_pro_monthly', 10 * DAY, { transactionId: 'B', transactionDate: 2 }),
      purchase('caiddie_pro_monthly', null, { transactionId: 'C' }),
    ]);
    render(<PaywallScreen onSubscribed={onSubscribed} />);
    await restore();
    expect(iap.getAvailablePurchases).toHaveBeenCalledWith({ alsoPublishToEventListenerIOS: false, onlyIncludeActiveItemsIOS: false });
    expect(api.verifySubscription).toHaveBeenCalledWith('B');
    expect(Alert.alert).toHaveBeenCalledWith('Restored', 'Your subscription has been restored.');
    expect(onSubscribed).toHaveBeenCalled();
  });

  it('purchases without dates or ids', async () => {
    iap.getAvailablePurchases.mockResolvedValueOnce([purchase('caiddie_pro_monthly', null), purchase('caiddie_pro_yearly', null)]);
    render(<PaywallScreen />);
    await restore();
    expect(Alert.alert).toHaveBeenCalledWith('Restore failed', 'No active subscription found for this account.');
  });

  it('nothing to restore (or a non-list from StoreKit); errors without a message', async () => {
    iap.getAvailablePurchases.mockResolvedValueOnce(null);
    render(<PaywallScreen />);
    expect(screen.getByText('Restore purchases')).toBeTruthy();
    await restore();
    expect(Alert.alert).toHaveBeenCalledWith('Restore failed', 'No active subscription found for this account.');
    iap.restorePurchases.mockRejectedValueOnce(new Error(''));
    await restore();
    expect(Alert.alert).toHaveBeenLastCalledWith('Restore failed', 'Could not restore purchases.');
  });

  it('shows progress while restoring', async () => {
    let finish;
    iap.initConnection.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    render(<PaywallScreen />);
    act(() => { fireEvent.press(screen.getByText('Restore purchases')); });
    expect(screen.getByText('Restoring...')).toBeTruthy();
    await act(async () => finish());
  });
});

describe('Android', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));

  it('uses purchase tokens, falling back to the transaction id, and ignores iOS expiry', async () => {
    iap.requestPurchase.mockResolvedValueOnce({ purchaseToken: 'PT', transactionId: 'T' });
    render(<PaywallScreen />);
    await subscribe();
    expect(api.verifySubscription).toHaveBeenLastCalledWith('PT');
    iap.requestPurchase.mockResolvedValueOnce({ transactionId: 'T' });
    await subscribe();
    expect(api.verifySubscription).toHaveBeenLastCalledWith('T');
    iap.getAvailablePurchases.mockResolvedValueOnce([purchase('caiddie_pro_monthly', -DAY, { purchaseToken: 'R' })]);
    await restore();
    expect(api.verifySubscription).toHaveBeenLastCalledWith('R');
    iap.getAvailablePurchases.mockResolvedValueOnce([purchase('caiddie_pro_monthly', null, { transactionId: 'R2' })]);
    await restore();
    expect(api.verifySubscription).toHaveBeenLastCalledWith('R2');
    iap.getAvailablePurchases.mockResolvedValueOnce([purchase('caiddie_pro_monthly', null)]);
    await restore();
    expect(Alert.alert).toHaveBeenLastCalledWith('Restore failed', 'No active subscription found for this account.');
    iap.requestPurchase.mockResolvedValueOnce({});
    await subscribe();
    expect(Alert.alert).toHaveBeenLastCalledWith('Purchase failed', 'Could not get transaction ID.');
  });
});

it('legal links open the published pages', () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  render(<PaywallScreen />);
  fireEvent.press(screen.getByText('Privacy Policy'));
  fireEvent.press(screen.getByText('Terms of Use'));
  fireEvent.press(screen.getByText('Support'));
  expect(open.mock.calls.map((c) => c[0])).toEqual([
    'https://banksharp.github.io/AI_Caddie/privacy.html',
    'https://banksharp.github.io/AI_Caddie/terms.html',
    'https://banksharp.github.io/AI_Caddie/support.html',
  ]);
});
