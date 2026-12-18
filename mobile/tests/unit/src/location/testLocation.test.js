import AsyncStorage from '@react-native-async-storage/async-storage';

// testLocation.js keeps module state, so each test loads a fresh copy (with its own React and
// Testing Library, so hooks and renderer agree).
let act, renderHook, waitFor;
function load() {
  let mod;
  jest.isolateModules(() => {
    ({ act, renderHook, waitFor } = require('@testing-library/react-native/pure'));
    mod = require('../../../../src/location/testLocation');
  });
  return mod;
}

const KEY = 'settings:testLocation';
const realDev = global.__DEV__;
beforeEach(() => AsyncStorage.clear());
afterEach(() => { global.__DEV__ = realDev; });

it('is off until turned on; then the chosen spot is shared by every screen and saved', async () => {
  const { useTestLocation, getTestPoint } = load();
  const a = renderHook(() => useTestLocation());
  const b = renderHook(() => useTestLocation());
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(1));
  expect(a.result.current).toMatchObject({ available: true, active: false, point: null });
  expect(await getTestPoint()).toBeNull();

  await act(() => a.result.current.setPoint([36.5, -121.9])); // a spot while off is kept for later
  expect(b.result.current.point).toBeNull();
  await act(() => a.result.current.setEnabled(true));
  expect(b.result.current).toMatchObject({ active: true, point: [36.5, -121.9] });
  expect(await getTestPoint()).toEqual([36.5, -121.9]);
  expect(JSON.parse(await AsyncStorage.getItem(KEY))).toEqual({ enabled: true, point: [36.5, -121.9] });

  await act(() => b.result.current.setEnabled(false));
  expect(a.result.current.active).toBe(false);
  expect(await getTestPoint()).toBeNull();
  a.unmount();
  b.unmount();
});

it('reads the saved setting once on start', async () => {
  await AsyncStorage.setItem(KEY, JSON.stringify({ enabled: true, point: [1, 2] }));
  const { useTestLocation, getTestPoint } = load();
  expect(await getTestPoint()).toEqual([1, 2]);
  const { result } = renderHook(() => useTestLocation());
  expect(result.current).toMatchObject({ active: true, point: [1, 2] });
  expect(AsyncStorage.getItem).toHaveBeenCalledTimes(1);
});

it('never turns on in a release build, whatever is saved', async () => {
  global.__DEV__ = false;
  await AsyncStorage.setItem(KEY, JSON.stringify({ enabled: true, point: [1, 2] }));
  const { useTestLocation, getTestPoint, testLocationAvailable } = load();
  expect(testLocationAvailable()).toBe(false);
  const { result } = renderHook(() => useTestLocation());
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalled());
  expect(result.current).toMatchObject({ available: false, active: false, point: null });
  expect(await getTestPoint()).toBeNull();
});

it('ignores a damaged saved value and a bad spot', async () => {
  await AsyncStorage.setItem(KEY, '{not json');
  let mod = load();
  expect(await mod.getTestPoint()).toBeNull();

  await AsyncStorage.setItem(KEY, JSON.stringify({ enabled: true, point: ['a', 2] }));
  mod = load();
  const { result } = renderHook(() => mod.useTestLocation());
  await waitFor(() => expect(result.current.active).toBe(true));
  expect(result.current.point).toBeNull();
  await act(() => result.current.setPoint([NaN, 1]));
  expect(result.current.point).toBeNull();
  await act(() => result.current.setPoint(null));
  expect(result.current.point).toBeNull();
});

it('defaults to off when storage fails, and keeps the value when saving fails', async () => {
  AsyncStorage.getItem.mockRejectedValueOnce(new Error('x'));
  const { useTestLocation } = load();
  const { result } = renderHook(() => useTestLocation());
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalled());
  expect(result.current.active).toBe(false);
  AsyncStorage.setItem.mockRejectedValueOnce(new Error('full'));
  await act(() => result.current.setEnabled(true));
  expect(result.current.active).toBe(true);
});
