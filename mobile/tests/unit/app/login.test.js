import { Alert, Platform } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useFonts } from 'expo-font';
import LoginScreen from '../../../app/login';
import { router } from '../../helpers/routerMock';

jest.mock('expo-font', () => ({ useFonts: jest.fn(() => [true]) }));
jest.mock('../../../src/AuthContext', () => ({ useAuth: jest.fn() }));
const { useAuth } = require('../../../src/AuthContext');

let signIn;
beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  signIn = jest.fn(async () => ({ user: { email_confirmed_at: 't' } }));
  useAuth.mockReturnValue({ signIn });
});

function fill(email = 'a@b.c', password = 'secret') {
  fireEvent.changeText(screen.getByPlaceholderText('Email'), email);
  fireEvent.changeText(screen.getByPlaceholderText('Password'), password);
}
const submit = () => act(async () => fireEvent.press(screen.getByText('Sign In')));

it('needs both fields', async () => {
  render(<LoginScreen />);
  await submit();
  expect(Alert.alert).toHaveBeenCalledWith('Error', 'Please fill in all fields');
  expect(signIn).not.toHaveBeenCalled();
});

it('verified: into the app', async () => {
  render(<LoginScreen />);
  fill();
  await act(async () => fireEvent(screen.getByPlaceholderText('Password'), 'submitEditing'));
  expect(signIn).toHaveBeenCalledWith('a@b.c', 'secret');
  expect(router.replace).toHaveBeenCalledWith('/(tabs)');
});

it('unverified (returned or as an error): to verify-email', async () => {
  signIn.mockResolvedValueOnce({ user: {} }).mockRejectedValueOnce(new Error('Email not confirmed'));
  render(<LoginScreen />);
  fill();
  await submit();
  await submit();
  expect(router.replace.mock.calls).toEqual([
    [{ pathname: '/verify-email', params: { email: 'a@b.c' } }],
    [{ pathname: '/verify-email', params: { email: 'a@b.c' } }],
  ]);
});

it('other errors are shown; empty ones get a default', async () => {
  signIn.mockRejectedValueOnce(new Error('Invalid login credentials')).mockRejectedValueOnce({});
  render(<LoginScreen />);
  fill();
  await submit();
  await submit();
  expect(Alert.alert.mock.calls).toEqual([['Login Failed', 'Invalid login credentials'], ['Login Failed', 'Login failed']]);
});

it('shows progress; links to register', async () => {
  let finish;
  signIn.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
  render(<LoginScreen />);
  fill();
  act(() => { fireEvent.press(screen.getByText('Sign In')); });
  expect(screen.getByText('Signing in...')).toBeTruthy();
  await act(async () => finish(null));
  fireEvent.press(screen.getByText('Create one'));
  expect(router.push).toHaveBeenCalledWith('/register');
});

it('renders before fonts load and on Android', () => {
  useFonts.mockReturnValueOnce([false]);
  jest.replaceProperty(Platform, 'OS', 'android');
  render(<LoginScreen />);
  expect(screen.getByText('Club Sense')).toBeTruthy();
});
