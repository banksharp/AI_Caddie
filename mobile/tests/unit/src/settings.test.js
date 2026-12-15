import AsyncStorage from '@react-native-async-storage/async-storage';

// settings.js keeps module state, so each test loads a fresh copy (with its own React and
// Testing Library, so hooks and renderer agree).
let act, renderHook, waitFor;
function load() {
  let mod;
  jest.isolateModules(() => {
    ({ act, renderHook, waitFor } = require('@testing-library/react-native/pure'));
    mod = require('../../../src/settings');
  });
  return mod;
}

beforeEach(() => AsyncStorage.clear());

it('reads the saved value once and shares it across hooks', async () => {
  await AsyncStorage.setItem('settings:tournamentMode', '1');
  const { useTournamentMode } = load();
  const a = renderHook(() => useTournamentMode());
  const b = renderHook(() => useTournamentMode());
  await waitFor(() => expect(a.result.current[0]).toBe(true));
  expect(b.result.current[0]).toBe(true);
  expect(AsyncStorage.getItem).toHaveBeenCalledTimes(1);
  await act(() => a.result.current[1](false));
  expect(b.result.current[0]).toBe(false);
  expect(await AsyncStorage.getItem('settings:tournamentMode')).toBe('0');
  // Mounted after loading: no second read.
  const c = renderHook(() => useTournamentMode());
  expect(c.result.current[0]).toBe(false);
  a.unmount();
  c.unmount();
});

it('defaults to off when storage fails, and keeps the value when saving fails', async () => {
  AsyncStorage.getItem.mockRejectedValueOnce(new Error('x'));
  const { useTournamentMode, setTournamentMode } = load();
  const { result } = renderHook(() => useTournamentMode());
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalled());
  expect(result.current[0]).toBe(false);
  AsyncStorage.setItem.mockRejectedValueOnce(new Error('full'));
  await act(() => setTournamentMode(1));
  expect(result.current[0]).toBe(true);
});
