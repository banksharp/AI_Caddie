// PaywallScreen in a build without the expo-iap native module (requiring it throws).
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PaywallScreen } from '../../../src/PaywallScreen';

jest.mock('expo-iap', () => {
  throw new Error('native module missing');
});
jest.mock('../../../src/SubscriptionContext', () => ({ useSubscription: () => ({ refreshSubscription: jest.fn() }) }));
jest.mock('../../../src/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));

it('says purchases are unavailable for both subscribe and restore', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  render(<PaywallScreen />);
  await act(async () => fireEvent.press(screen.getByText('Subscribe monthly')));
  await act(async () => fireEvent.press(screen.getByText('Restore purchases')));
  expect(alert.mock.calls).toEqual([
    ['Purchase failed', 'In-app purchases not available in this build.'],
    ['Restore failed', 'In-app purchases not available in this build.'],
  ]);
});
