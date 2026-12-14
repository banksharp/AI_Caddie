import { render } from '@testing-library/react-native';
import AuthCallbackScreen from '../../../../app/auth/callback';
import { router } from '../../../helpers/routerMock';

jest.mock('../../../../src/AuthContext', () => ({ useAuth: jest.fn() }));
const { useAuth } = require('../../../../src/AuthContext');

it('waits while the session loads', () => {
  useAuth.mockReturnValue({ loading: true });
  render(<AuthCallbackScreen />);
  expect(router.replace).not.toHaveBeenCalled();
});

it('waits while a verification link is being exchanged for a session', () => {
  useAuth.mockReturnValue({ loading: false, linkPending: true, user: null });
  render(<AuthCallbackScreen />);
  expect(router.replace).not.toHaveBeenCalled();
});

it('verified user: into the app', () => {
  useAuth.mockReturnValue({ loading: false, user: { email_confirmed_at: 't' } });
  render(<AuthCallbackScreen />);
  expect(router.replace).toHaveBeenCalledWith('/(tabs)');
});

it('unverified or failed link: to verify-email with the reason', () => {
  useAuth.mockReturnValue({ loading: false, user: { email: 'a@b.c' }, authLinkError: { code: 'otp_expired' } });
  render(<AuthCallbackScreen />);
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/verify-email', params: { email: 'a@b.c', reason: 'otp_expired' } });
  useAuth.mockReturnValue({ loading: false, user: null, authLinkError: null });
  render(<AuthCallbackScreen />);
  expect(router.replace).toHaveBeenLastCalledWith({ pathname: '/verify-email', params: { email: '', reason: '' } });
});
