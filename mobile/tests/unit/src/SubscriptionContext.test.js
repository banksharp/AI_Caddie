import { act, renderHook, waitFor } from '@testing-library/react-native';
import { SubscriptionProvider, useSubscription } from '../../../src/SubscriptionContext';

jest.mock('../../../src/api', () => ({ getProfile: jest.fn() }));
jest.mock('../../../src/AuthContext', () => ({ useAuth: jest.fn() }));
const api = require('../../../src/api');
const { useAuth } = require('../../../src/AuthContext');

const wrapper = ({ children }) => <SubscriptionProvider>{children}</SubscriptionProvider>;

beforeEach(() => {
  useAuth.mockReturnValue({ user: { id: 'u' } });
  api.getProfile.mockResolvedValue({ subscription_active: true, subscription_expires_at: '2030-01-01' });
});

it('loads the status for the signed-in user', async () => {
  const { result } = renderHook(() => useSubscription(), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect([result.current.subscriptionActive, result.current.subscriptionExpiresAt]).toEqual([true, '2030-01-01']);
});

it('signed out, or a failed load, means no subscription', async () => {
  useAuth.mockReturnValue({ user: null });
  const out = renderHook(() => useSubscription(), { wrapper });
  await waitFor(() => expect(out.result.current.loading).toBe(false));
  expect(out.result.current.subscriptionActive).toBe(false);
  expect(api.getProfile).not.toHaveBeenCalled();

  useAuth.mockReturnValue({ user: { id: 'u' } });
  api.getProfile.mockRejectedValueOnce(new Error('offline'));
  const failed = renderHook(() => useSubscription(), { wrapper });
  await waitFor(() => expect(failed.result.current.loading).toBe(false));
  expect([failed.result.current.subscriptionActive, failed.result.current.subscriptionExpiresAt]).toEqual([false, null]);
});

it('missing fields default; applySubscription updates without refetching', async () => {
  api.getProfile.mockResolvedValueOnce({});
  const { result } = renderHook(() => useSubscription(), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect([result.current.subscriptionActive, result.current.subscriptionExpiresAt]).toEqual([false, null]);
  act(() => result.current.applySubscription({ subscription_active: true, subscription_expires_at: 'x' }));
  expect([result.current.subscriptionActive, result.current.subscriptionExpiresAt]).toEqual([true, 'x']);
  act(() => result.current.applySubscription(null));
  expect(result.current.subscriptionActive).toBe(false);
  await act(() => result.current.refreshSubscription());
  expect(api.getProfile).toHaveBeenCalledTimes(2);
});

it('useSubscription outside the provider throws', () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => renderHook(() => useSubscription())).toThrow('useSubscription must be used inside SubscriptionProvider');
});
