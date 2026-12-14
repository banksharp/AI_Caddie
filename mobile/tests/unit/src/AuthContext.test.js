import { Linking, Text } from 'react-native';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '../../../src/AuthContext';
import { supabase, setUser } from '../../helpers/supabaseMock';

let urlListener;
let initialUrl;
beforeEach(() => {
  initialUrl = null;
  urlListener = null;
  jest.spyOn(Linking, 'getInitialURL').mockImplementation(async () => initialUrl);
  jest.spyOn(Linking, 'addEventListener').mockImplementation((_, fn) => {
    urlListener = fn;
    return { remove: jest.fn() };
  });
});

const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;

it('loads the stored session and follows auth changes', async () => {
  const { result, unmount } = renderHook(() => useAuth(), { wrapper });
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.user.id).toBe('user-1');
  const onChange = supabase.auth.onAuthStateChange.mock.calls[0][0];
  act(() => onChange('SIGNED_OUT', null));
  expect(result.current.user).toBeNull();
  const sub = supabase.auth.onAuthStateChange.mock.results[0].value.data.subscription;
  unmount();
  expect(sub.unsubscribe).toHaveBeenCalled();
});

it('signUp, signIn and signOut call Supabase and throw its errors', async () => {
  const { result } = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  await result.current.signUp('Ann', 'A', 'a@b.c', 'secret');
  expect(supabase.auth.signUp).toHaveBeenCalledWith({
    email: 'a@b.c', password: 'secret',
    options: { data: { first_name: 'Ann', last_name: 'A' }, emailRedirectTo: 'clubsense://auth/callback' },
  });
  expect(await result.current.signIn('a@b.c', 'pw')).toEqual({ user: expect.any(Object) });
  await result.current.signOut();
  for (const [fn, mock, args] of [['signUp', 'signUp', ['a', 'b', 'c', 'd']], ['signIn', 'signInWithPassword', ['a', 'b']], ['signOut', 'signOut', []]]) {
    supabase.auth[mock].mockResolvedValueOnce({ data: null, error: new Error(`${fn} failed`) });
    await expect(result.current[fn](...args)).rejects.toThrow(`${fn} failed`);
  }
});

it('a verification link with a code signs the user in', async () => {
  initialUrl = 'clubsense://auth/callback?code=abc123&x=1';
  const { result } = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledWith('abc123'));
  expect(result.current.authLinkError).toBeNull();
});

it('a code that cannot be exchanged records a link error instead of failing silently', async () => {
  supabase.auth.exchangeCodeForSession.mockResolvedValueOnce({ data: {}, error: new Error('code verifier missing') });
  initialUrl = 'clubsense://auth/callback?code=abc123';
  const { result } = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.authLinkError).toEqual({ code: 'link_failed', description: 'code verifier missing' }));
  expect(result.current.linkPending).toBe(false);
  supabase.auth.exchangeCodeForSession.mockRejectedValueOnce(new Error('offline'));
  await act(() => urlListener({ url: 'clubsense://auth/callback?code=def' }));
  expect(result.current.authLinkError).toEqual({ code: 'link_failed', description: 'offline' });
});

it('linkPending holds until the opening link is handled and while a code is exchanged', async () => {
  let finish;
  supabase.auth.exchangeCodeForSession.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
  initialUrl = 'clubsense://auth/callback?code=slow';
  const { result } = renderHook(() => useAuth(), { wrapper });
  expect(result.current.linkPending).toBe(true);
  await waitFor(() => expect(finish).toBeDefined());
  expect(result.current.linkPending).toBe(true);
  await act(async () => finish({ data: {}, error: null }));
  expect(result.current.linkPending).toBe(false);
  initialUrl = null;
  const other = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(other.result.current.linkPending).toBe(false));
});

it('an expired link records the error; a later good link clears it', async () => {
  const { result } = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(urlListener).toBeTruthy());
  await act(() => urlListener({ url: 'clubsense://auth/callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid' }));
  expect(result.current.authLinkError).toEqual({ code: 'otp_expired', description: 'Email link is invalid' });
  act(() => result.current.clearAuthLinkError());
  expect(result.current.authLinkError).toBeNull();
  await act(() => urlListener({ url: 'clubsense://x?error_description=Bad' }));
  expect(result.current.authLinkError).toEqual({ code: 'unknown_error', description: 'Bad' });
  await act(() => urlListener({ url: 'clubsense://x?error_code=e1' }));
  expect(result.current.authLinkError).toEqual({ code: 'e1', description: 'Verification link is invalid or expired.' });
  await act(() => urlListener({ url: 'clubsense://x#code=zzz' }));
  expect(result.current.authLinkError).toBeNull();
});

it('unrelated or malformed links are ignored', async () => {
  const { result } = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(urlListener).toBeTruthy());
  await act(() => urlListener({ url: 'clubsense://round' }));
  await act(() => urlListener({ url: 'clubsense://x?error_code=%E0%A4%A' })); // bad percent-encoding
  await act(() => urlListener({ url: undefined }));
  expect(result.current.authLinkError).toBeNull();
  expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
});

it('signed out: user is null', async () => {
  setUser(null);
  render(<AuthProvider><Probe /></AuthProvider>);
  expect(await screen.findByText('user:none')).toBeTruthy();
});

function Probe() {
  const { user, loading } = useAuth();
  return <Text>{loading ? 'loading' : `user:${user?.id ?? 'none'}`}</Text>;
}
