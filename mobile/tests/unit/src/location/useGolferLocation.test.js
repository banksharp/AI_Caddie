import { AppState, Linking } from 'react-native';
import * as Location from 'expo-location';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import useDefault, { useGolferLocation } from '../../../../src/location/useGolferLocation';
import { getTestPoint, setTestLocation } from '../../../../src/location/testLocation';

// Load the saved Test location setting before any hook mounts (it is read once per app run).
beforeAll(() => getTestPoint());

let appStateListener;
let watcher;
let removeWatch;
beforeEach(() => {
  jest.useFakeTimers({ now: 1_000_000 });
  appStateListener = null;
  watcher = null;
  removeWatch = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
    appStateListener = fn;
    return { remove: jest.fn() };
  });
  AppState.currentState = 'active';
  Location.watchPositionAsync.mockImplementation(async (_opts, cb) => {
    watcher = cb;
    return { remove: removeWatch };
  });
  Location.getLastKnownPositionAsync.mockResolvedValue(null);
});
afterEach(() => jest.useRealTimers());

const fix = (lat, lng, accuracy = 5, timestamp = Date.now()) => ({ coords: { latitude: lat, longitude: lng, accuracy }, timestamp });

it('disabled: checks permission but does not watch', async () => {
  const { result } = renderHook(() => useGolferLocation());
  await waitFor(() => expect(result.current.status).toBe('granted'));
  expect(Location.watchPositionAsync).not.toHaveBeenCalled();
  expect([result.current.position, result.current.accuracyM, result.current.ageMs]).toEqual([null, null, null]);
  expect(useDefault).toBe(useGolferLocation);
});

it('enabled: last known fix first, then live fixes throttled to one per second', async () => {
  Location.getLastKnownPositionAsync.mockResolvedValueOnce(fix(1, 1));
  const { result } = renderHook(() => useGolferLocation({ enabled: true }));
  await waitFor(() => expect(watcher).toBeTruthy());
  expect(result.current.position).toEqual([1, 1]);
  act(() => watcher(fix(2, 2)));
  act(() => watcher(fix(3, 3)));
  expect(result.current.position).toEqual([1, 1]); // throttled
  await act(() => jest.advanceTimersByTimeAsync(1000));
  expect(result.current.position).toEqual([3, 3]); // trailing edge keeps the latest
  await act(() => jest.advanceTimersByTimeAsync(1500));
  act(() => watcher({ coords: { latitude: 4, longitude: 4 }, timestamp: NaN }));
  expect([result.current.position, result.current.accuracyM]).toEqual([[4, 4], null]);
  await act(() => jest.advanceTimersByTimeAsync(2000));
  expect(result.current.ageMs).toBeGreaterThanOrEqual(1000); // ticks once a second
});

it('inaccurate or broken fixes are ignored', async () => {
  const { result } = renderHook(() => useGolferLocation({ enabled: true }));
  await waitFor(() => expect(watcher).toBeTruthy());
  act(() => watcher(fix(1, 1, 80)));
  act(() => watcher({ coords: { latitude: NaN, longitude: 1 } }));
  act(() => watcher(null));
  expect(result.current.position).toBeNull();
});

it('stops watching when disabled, unmounted or backgrounded; resumes in the foreground', async () => {
  const { result, rerender, unmount } = renderHook(({ enabled }) => useGolferLocation({ enabled }), { initialProps: { enabled: true } });
  await waitFor(() => expect(watcher).toBeTruthy());
  act(() => watcher(fix(1, 1)));
  act(() => watcher(fix(2, 2))); // pending timer
  act(() => appStateListener('background'));
  expect(removeWatch).toHaveBeenCalledTimes(1);
  act(() => appStateListener('active'));
  await waitFor(() => expect(Location.watchPositionAsync).toHaveBeenCalledTimes(2));
  rerender({ enabled: false });
  expect(removeWatch).toHaveBeenCalledTimes(2);
  expect(result.current.position).toEqual([1, 1]);
  unmount();
});

it('a watch that resolves after cleanup is removed at once', async () => {
  let resolveWatch;
  Location.watchPositionAsync.mockImplementationOnce(() => new Promise((r) => { resolveWatch = r; }));
  const { unmount } = renderHook(() => useGolferLocation({ enabled: true }));
  await waitFor(() => expect(resolveWatch).toBeTruthy());
  unmount();
  const late = { remove: jest.fn() };
  await act(async () => resolveWatch(late));
  expect(late.remove).toHaveBeenCalled();
});

it('fixes arriving after cleanup are dropped; errors from the location API are tolerated', async () => {
  Location.getLastKnownPositionAsync.mockRejectedValueOnce(new Error('none'));
  const { result, rerender } = renderHook(({ enabled }) => useGolferLocation({ enabled }), { initialProps: { enabled: true } });
  await waitFor(() => expect(watcher).toBeTruthy());
  rerender({ enabled: false });
  act(() => watcher(fix(5, 5)));
  expect(result.current.position).toBeNull();
  Location.watchPositionAsync.mockRejectedValueOnce(new Error('services off'));
  rerender({ enabled: true });
  await act(() => jest.advanceTimersByTimeAsync(10));
  expect(result.current.position).toBeNull();
});

it('a last-known fix arriving after cleanup is dropped', async () => {
  let resolveLast;
  Location.getLastKnownPositionAsync.mockImplementationOnce(() => new Promise((r) => { resolveLast = r; }));
  const { result, unmount } = renderHook(() => useGolferLocation({ enabled: true }));
  await waitFor(() => expect(resolveLast).toBeTruthy());
  unmount();
  await act(async () => resolveLast(fix(1, 1)));
  expect(result.current.position).toBeNull();
});

it('a throttled fix pending at unmount is not applied', async () => {
  const { unmount } = renderHook(() => useGolferLocation({ enabled: true }));
  await waitFor(() => expect(watcher).toBeTruthy());
  act(() => watcher(fix(1, 1)));
  act(() => watcher(fix(2, 2)));
  unmount();
  await act(() => jest.advanceTimersByTimeAsync(1000));
});

it('permission: request, denied, errors, and Settings', async () => {
  Location.getForegroundPermissionsAsync.mockResolvedValueOnce({ status: 'restricted' });
  const { result } = renderHook(() => useGolferLocation());
  await act(() => jest.advanceTimersByTimeAsync(0));
  expect(result.current.status).toBe('undetermined');
  Location.requestForegroundPermissionsAsync.mockResolvedValueOnce({ status: 'denied' });
  expect(await act(() => result.current.requestPermission())).toBe('denied');
  expect(result.current.status).toBe('denied');
  Location.requestForegroundPermissionsAsync.mockRejectedValueOnce(new Error('x'));
  expect(await act(() => result.current.requestPermission())).toBe('undetermined');
  Location.getForegroundPermissionsAsync.mockRejectedValueOnce(new Error('x'));
  await act(async () => appStateListener('active'));
  expect(result.current.status).toBe('denied');
  const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  await result.current.openSettings();
  expect(open).toHaveBeenCalled();
});

it('results after unmount do not update state', async () => {
  let resolvePerm;
  Location.getForegroundPermissionsAsync.mockImplementationOnce(() => new Promise((r) => { resolvePerm = r; }));
  const { result, unmount } = renderHook(() => useGolferLocation());
  const req = result.current.requestPermission;
  unmount();
  await act(async () => resolvePerm({ status: 'granted' }));
  expect(await req()).toBe('granted');
});

describe('Test location (development builds)', () => {
  afterEach(() => act(() => setTestLocation({ enabled: false, point: null })));

  it('uses the chosen spot instead of GPS, as a fresh, accurate fix with permission granted', async () => {
    Location.getForegroundPermissionsAsync.mockResolvedValue({ status: 'denied' });
    await setTestLocation({ enabled: true, point: [36.5, -121.9] });
    const { result } = renderHook(() => useGolferLocation({ enabled: true }));
    await act(async () => {});
    expect(result.current).toMatchObject({ status: 'granted', position: [36.5, -121.9], accuracyM: 3, ageMs: 0 });
    expect(Location.watchPositionAsync).not.toHaveBeenCalled();
    await act(() => setTestLocation({ point: [36.6, -121.8] }));
    expect(result.current.position).toEqual([36.6, -121.8]);
    Location.getForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' });
  });

  it('no spot chosen yet: still locating', async () => {
    await setTestLocation({ enabled: true, point: null });
    const { result } = renderHook(() => useGolferLocation({ enabled: true }));
    await act(async () => {});
    expect(result.current).toMatchObject({ status: 'granted', position: null, accuracyM: null, ageMs: null });
  });

  it('turning it off goes back to real GPS', async () => {
    await setTestLocation({ enabled: true, point: [36.5, -121.9] });
    const { result } = renderHook(() => useGolferLocation({ enabled: true }));
    await act(async () => {});
    await act(() => setTestLocation({ enabled: false }));
    await waitFor(() => expect(watcher).toBeTruthy());
    act(() => watcher(fix(2, 2)));
    expect(result.current.position).toEqual([2, 2]);
  });
});
