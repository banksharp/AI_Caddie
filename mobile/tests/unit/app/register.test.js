import { Alert, Platform } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useFonts } from 'expo-font';
import RegisterScreen from '../../../app/register';
import { router } from '../../helpers/routerMock';

jest.mock('expo-font', () => ({ useFonts: jest.fn(() => [true]) }));
jest.mock('../../../src/AuthContext', () => ({ useAuth: jest.fn() }));
const { useAuth } = require('../../../src/AuthContext');

let signUp;
beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  signUp = jest.fn(async () => {});
  useAuth.mockReturnValue({ signUp });
});

function fill({ first = 'Ann', last = 'A', email = 'a@b.c', password = 'secret', confirm = password } = {}) {
  fireEvent.changeText(screen.getByPlaceholderText('First name'), first);
  fireEvent.changeText(screen.getByPlaceholderText('Last name'), last);
  fireEvent.changeText(screen.getByPlaceholderText('Email'), email);
  fireEvent.changeText(screen.getByPlaceholderText('Password'), password);
  fireEvent.changeText(screen.getByPlaceholderText('Confirm password'), confirm);
}
const submit = () => act(async () => fireEvent.press(screen.getByText('Create Account')));

it.each([
  [{ first: '' }, 'Please fill in all fields'],
  [{ last: '' }, 'Please fill in all fields'],
  [{ email: '' }, 'Please fill in all fields'],
  [{ password: '', confirm: 'x' }, 'Please fill in all fields'],
  [{ confirm: '' }, 'Please fill in all fields'],
  [{ confirm: 'other1' }, 'Passwords do not match'],
  [{ password: 'abc' }, 'Password must be at least 6 characters'],
])('validation %j', async (over, msg) => {
  render(<RegisterScreen />);
  fill(over);
  await submit();
  expect(Alert.alert).toHaveBeenCalledWith('Error', msg);
  expect(signUp).not.toHaveBeenCalled();
});

it('creates the account and asks to verify the email', async () => {
  render(<RegisterScreen />);
  fill();
  await act(async () => fireEvent(screen.getByPlaceholderText('Confirm password'), 'submitEditing'));
  expect(signUp).toHaveBeenCalledWith('Ann', 'A', 'a@b.c', 'secret');
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/verify-email', params: { email: 'a@b.c' } });
});

it('shows sign-up errors and progress; back to sign in', async () => {
  let fail;
  signUp.mockImplementationOnce(() => new Promise((_, r) => { fail = r; }));
  render(<RegisterScreen />);
  fill();
  act(() => { fireEvent.press(screen.getByText('Create Account')); });
  expect(screen.getByText('Creating...')).toBeTruthy();
  await act(async () => fail(new Error('User already registered')));
  expect(Alert.alert).toHaveBeenCalledWith('Registration Failed', 'User already registered');
  fireEvent.press(screen.getByText('Sign in'));
  expect(router.back).toHaveBeenCalled();
});

it('renders before fonts load and on Android', () => {
  useFonts.mockReturnValueOnce([false]);
  jest.replaceProperty(Platform, 'OS', 'android');
  render(<RegisterScreen />);
  expect(screen.getByText('Create account')).toBeTruthy();
});
