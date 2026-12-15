import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import VerifyEmailScreen from '../../../app/verify-email';
import { router, setParams } from '../../helpers/routerMock';
import { supabase } from '../../helpers/supabaseMock';

jest.mock('../../../src/AuthContext', () => ({ useAuth: jest.fn() }));
const { useAuth } = require('../../../src/AuthContext');

let auth;
beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  auth = { signOut: jest.fn(async () => {}), clearAuthLinkError: jest.fn(), user: null };
  useAuth.mockImplementation(() => auth);
});
const resend = () => act(async () => fireEvent.press(screen.getByText('Resend verification email')));

it('resends to the address from the link', async () => {
  setParams({ email: 'a@b.c' });
  render(<VerifyEmailScreen />);
  expect(screen.getByText('a@b.c')).toBeTruthy();
  await resend();
  expect(supabase.auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'a@b.c' });
  expect(Alert.alert).toHaveBeenCalledWith('Email Sent', 'A new verification email has been sent.');
});

it("falls back to the signed-in user's email; shows the expired-link note", async () => {
  setParams({ reason: 'otp_expired' });
  auth.user = { email: 'u@b.c' };
  render(<VerifyEmailScreen />);
  expect(screen.getByText('Your previous verification link expired. Tap resend below for a new one.')).toBeTruthy();
  await resend();
  expect(supabase.auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'u@b.c' });
});

it('a link that could not sign in says so and points to Sign In', () => {
  setParams({ reason: 'link_failed' });
  render(<VerifyEmailScreen />);
  expect(screen.getByText("That link couldn't sign you in on this phone. If your email is confirmed, go back and sign in.")).toBeTruthy();
});

it('no email anywhere: asks to sign in again', async () => {
  render(<VerifyEmailScreen />);
  expect(screen.getByText('your email')).toBeTruthy();
  await resend();
  expect(Alert.alert).toHaveBeenCalledWith('Missing email', 'Please sign in again and tap resend from this screen.');
  expect(supabase.auth.resend).not.toHaveBeenCalled();
});

it('resend errors, with and without a message; progress text', async () => {
  setParams({ email: 'a@b.c' });
  supabase.auth.resend
    .mockResolvedValueOnce({ error: new Error('Email rate limit exceeded') })
    .mockRejectedValueOnce({});
  render(<VerifyEmailScreen />);
  await resend();
  await resend();
  expect(Alert.alert.mock.calls).toEqual([['Error', 'Email rate limit exceeded'], ['Error', 'Could not resend email.']]);
  let finish;
  supabase.auth.resend.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
  act(() => { fireEvent.press(screen.getByText('Resend verification email')); });
  expect(screen.getByText('Sending...')).toBeTruthy();
  await act(async () => finish({ error: null }));
});

it('back to sign in clears the link error and signs out', async () => {
  render(<VerifyEmailScreen />);
  await act(async () => fireEvent.press(screen.getByText('Back to Sign In')));
  expect(auth.clearAuthLinkError).toHaveBeenCalled();
  expect(auth.signOut).toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith('/login');
  auth.clearAuthLinkError = undefined;
  await act(async () => fireEvent.press(screen.getByText('Back to Sign In')));
  expect(router.replace).toHaveBeenCalledTimes(2);
});
