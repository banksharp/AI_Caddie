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
const MONTHLY = { id: 'caiddie_pro_monthly', displayPrice: '$4.99', subscriptionPeriodUnitIOS: 'month' };
const YEARLY = { id: 'caiddie_pro_yearly', displayPrice: '$44.99', subscriptionPeriodUnitIOS: 'year' };
const BUY_MONTHLY = 'Subscribe for $4.99/month';
const BUY_YEARLY = 'Subscribe for $44.99/year';
let refreshSubscription;
beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  refreshSubscription = jest.fn(async () => {});
  useSubscription.mockReturnValue({ refreshSubscription });
  useAuth.mockReturnValue({ user: { id: 'user-1' } });
  iap.fetchProducts.mockResolvedValue([MONTHLY, YEARLY]);
  iap.requestPurchase.mockResolvedValue({ transactionId: 'T1' });
  iap.getAvailablePurchases.mockResolvedValue([]);
  iap.finishTransaction.mockResolvedValue();
});

/** Renders the paywall and waits for the store prices to load. */
async function show(ui) {
  render(ui);
  await act(async () => {});
}
const subscribe = (label = BUY_MONTHLY) => act(async () => fireEvent.press(screen.getByText(label)));
const restore = () => act(async () => fireEvent.press(screen.getByText('Restore purchases')));
const purchase = (productId, expiresIn, extra = {}) => ({ productId, expirationDateIOS: expiresIn == null ? undefined : Date.now() + expiresIn, ...extra });

describe('subscribe', () => {
  it('monthly: buys through Apple bound to the account, verifies on the server, then refreshes', async () => {
    const onSubscribed = jest.fn();
    await show(<PaywallScreen onSubscribed={onSubscribed} />);
    expect(screen.getByText('Unlock Club Sense Pro')).toBeTruthy();
    await subscribe();
    expect(iap.requestPurchase).toHaveBeenCalledWith({
      request: { apple: { sku: 'caiddie_pro_monthly', appAccountToken: 'user-1' }, google: { skus: ['caiddie_pro_monthly'] } },
      type: 'subs',
    });
    expect(iap.fetchProducts).toHaveBeenCalledWith({ skus: ['caiddie_pro_monthly', 'caiddie_pro_yearly'], type: 'subs' });
    expect(api.verifySubscription).toHaveBeenCalledWith('T1');
    expect(iap.finishTransaction).toHaveBeenCalledWith({ purchase: { transactionId: 'T1' }, isConsumable: false });
    // The purchase is finished only after the server has accepted it.
    expect(iap.finishTransaction.mock.invocationCallOrder[0]).toBeGreaterThan(api.verifySubscription.mock.invocationCallOrder[0]);
    expect(refreshSubscription).toHaveBeenCalled();
    expect(onSubscribed).toHaveBeenCalled();
  });

  it('yearly with a custom title; array results; finishTransaction errors are ignored; no callback is fine', async () => {
    iap.requestPurchase.mockResolvedValueOnce([{ transactionId: 'T2' }]);
    iap.finishTransaction.mockRejectedValueOnce(new Error('x'));
    await show(<PaywallScreen title="T" subtitle="S" />);
    expect(screen.getByText('T')).toBeTruthy();
    expect(screen.getByText('S')).toBeTruthy();
    fireEvent.press(screen.getByText('Yearly'));
    await subscribe(BUY_YEARLY);
    expect(iap.requestPurchase.mock.calls[0][0].request.apple.sku).toBe('caiddie_pro_yearly');
    expect(api.verifySubscription).toHaveBeenCalledWith('T2');
    fireEvent.press(screen.getByText('Monthly'));
    expect(screen.getByText(BUY_MONTHLY)).toBeTruthy();
  });

  it.each([
    ['signed out', () => useAuth.mockReturnValue({ user: null }), 'You must be signed in to subscribe.'],
    // Prices load when the paywall opens; the purchase fetches the products again.
    ['no products', () => iap.fetchProducts.mockResolvedValueOnce([MONTHLY, YEARLY]).mockResolvedValueOnce([]), /Subscription products not found/],
    ['null products', () => iap.fetchProducts.mockResolvedValueOnce([MONTHLY, YEARLY]).mockResolvedValueOnce(null), /Subscription products not found/],
    ['no transaction id', () => iap.requestPurchase.mockResolvedValueOnce({}), 'Could not get transaction ID.'],
    ['server rejects', () => api.verifySubscription.mockRejectedValueOnce(new Error('Subscription already expired')), 'Subscription already expired'],
    ['empty error', () => iap.requestPurchase.mockRejectedValueOnce(new Error('')), 'Purchase failed'],
  ])('%s: shows the error', async (_, arrange, msg) => {
    arrange();
    await show(<PaywallScreen />);
    await subscribe();
    expect(Alert.alert).toHaveBeenCalledWith('Purchase failed', expect.anything());
    const shown = Alert.alert.mock.calls[0][1];
    if (msg instanceof RegExp) expect(shown).toMatch(msg);
    else expect(shown).toBe(msg);
  });

  it('server rejects: the Apple purchase is left unfinished so it can be verified again', async () => {
    api.verifySubscription.mockRejectedValueOnce(new Error('Network request failed'));
    await show(<PaywallScreen />);
    await subscribe();
    expect(Alert.alert).toHaveBeenCalledWith('Purchase failed', 'Network request failed');
    expect(iap.finishTransaction).not.toHaveBeenCalled();
    expect(refreshSubscription).not.toHaveBeenCalled();
  });

  it('cancelling stays quiet', async () => {
    iap.requestPurchase.mockResolvedValueOnce([]);
    await show(<PaywallScreen />);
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
    await show(<PaywallScreen />);
    await subscribe();
    expect(iap.restorePurchases).toHaveBeenCalled();
    expect(api.verifySubscription).toHaveBeenCalledWith('ACTIVE');
  });

  it('"already owned" but nothing active: shows the original error', async () => {
    iap.requestPurchase.mockRejectedValueOnce(new Error('already owned'));
    iap.getAvailablePurchases.mockResolvedValueOnce([purchase('caiddie_pro_monthly', -DAY, { transactionId: 'OLD' })]);
    await show(<PaywallScreen />);
    await subscribe();
    expect(Alert.alert).toHaveBeenCalledWith('Purchase failed', 'already owned');
  });

  it('errors that are not "already owned", including odd values, are shown as is', async () => {
    await show(<PaywallScreen />);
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
  await show(<PaywallScreen />);
  iap.initConnection.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
  act(() => { fireEvent.press(screen.getByText(BUY_MONTHLY)); });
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
    await show(<PaywallScreen onSubscribed={onSubscribed} />);
    await restore();
    expect(iap.getAvailablePurchases).toHaveBeenCalledWith({ alsoPublishToEventListenerIOS: false, onlyIncludeActiveItemsIOS: false });
    expect(api.verifySubscription).toHaveBeenCalledWith('B');
    expect(Alert.alert).toHaveBeenCalledWith('Restored', 'Your subscription has been restored.');
    expect(onSubscribed).toHaveBeenCalled();
  });

  it('purchases without dates or ids', async () => {
    iap.getAvailablePurchases.mockResolvedValueOnce([purchase('caiddie_pro_monthly', null), purchase('caiddie_pro_yearly', null)]);
    await show(<PaywallScreen />);
    await restore();
    expect(Alert.alert).toHaveBeenCalledWith('Restore failed', 'No active subscription found for this account.');
  });

  it('nothing to restore (or a non-list from StoreKit); errors without a message', async () => {
    iap.getAvailablePurchases.mockResolvedValueOnce(null);
    await show(<PaywallScreen />);
    expect(screen.getByText('Restore purchases')).toBeTruthy();
    await restore();
    expect(Alert.alert).toHaveBeenCalledWith('Restore failed', 'No active subscription found for this account.');
    iap.restorePurchases.mockRejectedValueOnce(new Error(''));
    await restore();
    expect(Alert.alert).toHaveBeenLastCalledWith('Restore failed', 'Could not restore purchases.');
  });

  it('shows progress while restoring', async () => {
    let finish;
    await show(<PaywallScreen />);
    iap.initConnection.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    act(() => { fireEvent.press(screen.getByText('Restore purchases')); });
    expect(screen.getByText('Restoring...')).toBeTruthy();
    await act(async () => finish());
  });
});

describe('Android', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));

  it('uses purchase tokens, falling back to the transaction id, and ignores iOS expiry', async () => {
    iap.requestPurchase.mockResolvedValueOnce({ purchaseToken: 'PT', transactionId: 'T' });
    await show(<PaywallScreen />);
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

it('legal links open the published pages', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await show(<PaywallScreen />);
  fireEvent.press(screen.getByText('Privacy Policy'));
  fireEvent.press(screen.getByText('Terms of Use'));
  fireEvent.press(screen.getByText('Support'));
  expect(open.mock.calls.map((c) => c[0])).toEqual([
    'https://banksharp.github.io/AI_Caddie/privacy.html',
    'https://banksharp.github.io/AI_Caddie/terms.html',
    'https://banksharp.github.io/AI_Caddie/support.html',
  ]);
});

describe('prices (App Review 3.1.2(c): the billed amount is shown)', () => {
  it('each plan shows its price and period; the button and disclosure name the selected one', async () => {
    await show(<PaywallScreen />);
    expect(screen.getByText('$4.99')).toBeTruthy();
    expect(screen.getByText('per month')).toBeTruthy();
    expect(screen.getByText('$44.99')).toBeTruthy();
    expect(screen.getByText('per year')).toBeTruthy();
    expect(screen.getByText(BUY_MONTHLY)).toBeTruthy();
    expect(screen.getByText(/renews automatically at \$4\.99 per month/)).toBeTruthy();
    fireEvent.press(screen.getByText('Yearly'));
    expect(screen.getByText(BUY_YEARLY)).toBeTruthy();
    expect(screen.getByText(/renews automatically at \$44\.99 per year/)).toBeTruthy();
  });

  it('while prices load: a spinner, and Subscribe is disabled', async () => {
    let finish;
    iap.initConnection.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    render(<PaywallScreen />);
    expect(screen.getByLabelText('Loading prices')).toBeTruthy();
    fireEvent.press(screen.getByText('Subscribe'));
    expect(iap.requestPurchase).not.toHaveBeenCalled();
    expect(screen.queryByText(/renews automatically/)).toBeNull();
    await act(async () => finish());
    expect(screen.queryByLabelText('Loading prices')).toBeNull();
    expect(screen.getByText(BUY_MONTHLY)).toBeTruthy();
  });

  it.each([
    ['the store errors', () => iap.fetchProducts.mockRejectedValueOnce(new Error('offline'))],
    ['no products', () => iap.fetchProducts.mockResolvedValueOnce([])],
    ['a null list', () => iap.fetchProducts.mockResolvedValueOnce(null)],
  ])('%s: says so, and Try again loads them', async (_, arrange) => {
    arrange();
    await show(<PaywallScreen />);
    expect(screen.getByText("Couldn't load subscription prices.")).toBeTruthy();
    fireEvent.press(screen.getByText('Subscribe'));
    expect(iap.requestPurchase).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByText('Try again')));
    expect(screen.queryByText("Couldn't load subscription prices.")).toBeNull();
    expect(screen.getByText(BUY_MONTHLY)).toBeTruthy();
  });

  it('products keyed by productId; periods of several units; missing units fall back to the plan', async () => {
    iap.fetchProducts.mockResolvedValue([
      { productId: 'caiddie_pro_monthly', displayPrice: '$12.99', subscriptionPeriodUnitIOS: 'month', subscriptionPeriodNumberIOS: '3' },
      { id: 'caiddie_pro_yearly', displayPrice: '$44.99', subscriptionPeriodUnitIOS: 'empty' },
    ]);
    await show(<PaywallScreen />);
    expect(screen.getByText('Subscribe for $12.99/3 months')).toBeTruthy();
    fireEvent.press(screen.getByText('Yearly'));
    expect(screen.getByText(BUY_YEARLY)).toBeTruthy();
  });

  it('a plan the store did not return has no price and cannot be bought', async () => {
    iap.fetchProducts.mockResolvedValue([MONTHLY]);
    await show(<PaywallScreen />);
    expect(screen.queryByText('$44.99')).toBeNull();
    fireEvent.press(screen.getByText('Yearly'));
    fireEvent.press(screen.getByText('Subscribe'));
    expect(iap.requestPurchase).not.toHaveBeenCalled();
  });

  it.each([
    [{ introductoryPricePaymentModeIOS: 'free-trial', introductoryPriceSubscriptionPeriodIOS: 'week' }, 'Includes a 1 week free trial for eligible new subscribers.'],
    [{ introductoryPricePaymentModeIOS: 'free-trial', introductoryPriceNumberOfPeriodsIOS: '2', introductoryPriceSubscriptionPeriodIOS: 'week' }, 'Includes a 2 weeks free trial for eligible new subscribers.'],
    [{ introductoryPricePaymentModeIOS: 'free-trial', introductoryPriceSubscriptionPeriodIOS: 'empty' }, 'Includes a free trial for eligible new subscribers.'],
    [{ introductoryPricePaymentModeIOS: 'pay-up-front', introductoryPriceIOS: '$0.99', introductoryPriceNumberOfPeriodsIOS: '3', introductoryPriceSubscriptionPeriodIOS: 'month' }, 'Introductory price of $0.99 for 3 months for eligible new subscribers.'],
    [{ introductoryPricePaymentModeIOS: 'pay-as-you-go', introductoryPriceIOS: '$0.99' }, 'Introductory price of $0.99 for eligible new subscribers.'],
  ])('introductory offer %p is described below the plans', async (offer, text) => {
    iap.fetchProducts.mockResolvedValue([{ ...MONTHLY, ...offer }, YEARLY]);
    await show(<PaywallScreen />);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it.each([
    [{ introductoryPricePaymentModeIOS: 'empty' }],
    [{ introductoryPricePaymentModeIOS: 'pay-as-you-go' }],
  ])('no offer text for %p', async (offer) => {
    iap.fetchProducts.mockResolvedValue([{ ...MONTHLY, ...offer }, YEARLY]);
    await show(<PaywallScreen />);
    expect(screen.queryByText(/eligible new subscribers/)).toBeNull();
  });
});
