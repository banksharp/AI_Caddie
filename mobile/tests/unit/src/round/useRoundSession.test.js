import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useRoundSession } from '../../../../src/round/useRoundSession';
import * as store from '../../../../src/round/roundStore';

jest.mock('../../../../src/api', () => ({
  getActiveRound: jest.fn(),
  startRound: jest.fn(),
  addHole: jest.fn(),
  finishRound: jest.fn(),
}));
const api = require('../../../../src/api');

let appStateListener;
beforeEach(async () => {
  await AsyncStorage.clear();
  appStateListener = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
    appStateListener = fn;
    return { remove: jest.fn() };
  });
  api.getActiveRound.mockResolvedValue(null);
  api.startRound.mockResolvedValue({ round_id: 7, course_name: 'Links', course_id: null, loop_keys: null, started_at: new Date().toISOString() });
  api.addHole.mockImplementation(async (roundId, h) => ({ round_id: roundId, holes: [{ hole_number: h.hole_number, par: h.par, strokes: h.strokes, score_vs_par: h.strokes - h.par }] }));
  api.finishRound.mockResolvedValue();
});

async function mount() {
  const hook = renderHook(() => useRoundSession());
  await waitFor(() => expect(hook.result.current.status).not.toBe('loading'));
  return hook;
}

const offline = () => Object.assign(new Error('Network request failed'));

describe('resume on launch', () => {
  it('no local or server round: idle', async () => {
    const { result } = await mount();
    expect([result.current.status, result.current.active, result.current.totalScore, result.current.totalVsPar]).toEqual(['idle', false, null, null]);
  });

  it('a server error also leaves it idle', async () => {
    api.getActiveRound.mockRejectedValueOnce(new Error('500'));
    const { result } = await mount();
    expect(result.current.status).toBe('idle');
  });

  it("resumes the server's unfinished round at the hole after the last scored one", async () => {
    api.getActiveRound.mockResolvedValueOnce({ round_id: 3, course_id: 9, course_name: null, loop_keys: ['A'], started_at: 't', holes: [{ hole_number: 1, par: 4, strokes: 5 }, { hole_number: 2, par: 3, strokes: 3 }] });
    const { result } = await mount();
    expect(result.current).toMatchObject({ status: 'active', roundId: 3, courseId: 9, courseName: '', loopKeys: ['A'], currentHole: 3, startingHole: 1, totalScore: 8, totalVsPar: 1 });
  });

  it('a server round with no holes starts at hole 1', async () => {
    api.getActiveRound.mockResolvedValueOnce({ round_id: 3, course_id: null, course_name: 'X', loop_keys: null, started_at: 't', holes: [] });
    const { result } = await mount();
    expect([result.current.currentHole, result.current.courseName]).toEqual([1, 'X']);
  });

  it('prefers the locally stored round', async () => {
    await store.saveActiveRound({ roundId: 4, courseName: 'Local', startedAt: new Date().toISOString(), currentHole: 6 });
    const { result } = await mount();
    expect(result.current).toMatchObject({ roundId: 4, courseName: 'Local', currentHole: 6 });
    expect(api.getActiveRound).not.toHaveBeenCalled();
  });

  it('drops a local round older than 24 hours with nothing to sync', async () => {
    await store.saveActiveRound({ roundId: 4, startedAt: new Date(Date.now() - 25 * 3600e3).toISOString() });
    const { result } = await mount();
    expect(result.current.status).toBe('idle');
    expect(await store.loadActiveRound()).toBeNull();
    expect(api.getActiveRound).toHaveBeenCalled();
  });

  it('keeps an old local round that still has queued saves', async () => {
    api.addHole.mockRejectedValue(offline());
    await store.saveActiveRound({ roundId: 4, startedAt: new Date(Date.now() - 25 * 3600e3).toISOString(), pendingSaves: [{ queueId: 'q', hole_number: 1, par: 4, strokes: 4 }] });
    const { result } = await mount();
    expect(result.current).toMatchObject({ roundId: 4, pendingCount: 1, totalVsPar: 0 });
    expect(result.current.holes[0]).toMatchObject({ hole_number: 1, pending: true, score_vs_par: 0 });
  });

  it('a local round without a start time is kept', async () => {
    await store.saveActiveRound({ roundId: 4 });
    const { result } = await mount();
    expect(result.current.roundId).toBe(4);
  });

  it('unmounting before the load finishes does nothing', async () => {
    let resolve;
    api.getActiveRound.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    const hook = renderHook(() => useRoundSession());
    await waitFor(() => expect(resolve).toBeTruthy());
    hook.unmount();
    await act(async () => resolve({ round_id: 1, holes: [] }));
    const hook2 = renderHook(() => useRoundSession());
    api.getActiveRound.mockImplementationOnce(() => new Promise((_, r) => { resolve = r; }));
    hook2.unmount();
    await act(async () => {});
  });

  it('unmounting before a failed load finishes does nothing', async () => {
    let reject;
    api.getActiveRound.mockImplementationOnce(() => new Promise((_, r) => { reject = r; }));
    const hook = renderHook(() => useRoundSession());
    await waitFor(() => expect(reject).toBeTruthy());
    hook.unmount();
    await act(async () => reject(new Error('x')));
  });

  it('unmounting before the local round loads does nothing', async () => {
    await store.saveActiveRound({ roundId: 4 });
    const hook = renderHook(() => useRoundSession());
    hook.unmount();
    await act(async () => {});
  });
});

describe('start, holes, finish', () => {
  it('start saves the round locally and opens it at the starting hole', async () => {
    const { result } = await mount();
    await act(() => result.current.start({ courseName: 'Links', courseId: 5, loopKeys: ['A', 'B'], startingHole: 10 }));
    expect(api.startRound).toHaveBeenCalledWith('Links', 5, ['A', 'B']);
    expect(result.current).toMatchObject({ status: 'active', roundId: 7, courseId: 5, loopKeys: ['A', 'B'], currentHole: 10, startingHole: 10, courseName: 'Links' });
    expect((await store.loadActiveRound()).roundId).toBe(7);
    act(() => result.current.setHole(11));
    expect(result.current.currentHole).toBe(11);
    await waitFor(async () => expect((await store.loadActiveRound()).currentHole).toBe(11));
  });

  it('start defaults and server-provided names win', async () => {
    api.startRound.mockResolvedValueOnce({ round_id: 8, course_name: '', course_id: 2, loop_keys: ['A'], started_at: 't' });
    const { result } = await mount();
    await act(() => result.current.start({}));
    expect(api.startRound).toHaveBeenCalledWith(undefined, null, null);
    expect(result.current).toMatchObject({ courseName: '', courseId: 2, loopKeys: ['A'], currentHole: 1 });
  });

  it('setHole does nothing without a round', async () => {
    const { result } = await mount();
    act(() => result.current.setHole(5));
    expect(result.current.currentHole).toBe(1);
  });

  it('saveHole stores the server scorecard', async () => {
    const { result } = await mount();
    await act(() => result.current.start({ courseName: 'Links' }));
    expect(await act(() => result.current.saveHole({ hole_number: 1, par: 4, strokes: 6 }))).toEqual({ queued: false });
    expect(api.addHole).toHaveBeenCalledWith(7, { hole_number: 1, par: 4, strokes: 6 });
    expect(result.current).toMatchObject({ totalScore: 6, totalVsPar: 2, pendingCount: 0 });
  });

  it('saveHole without a round throws; non-network errors throw', async () => {
    const { result } = await mount();
    await expect(result.current.saveHole({ hole_number: 1 })).rejects.toThrow('No round in progress');
    await act(() => result.current.start({ courseName: 'Links' }));
    api.addHole.mockRejectedValueOnce(new Error('permission denied'));
    await expect(result.current.saveHole({ hole_number: 1, strokes: 3 })).rejects.toThrow('permission denied');
  });

  it('offline saves are queued (newest per hole), shown as pending, and flushed later', async () => {
    jest.useFakeTimers();
    try {
      const { result } = await mount();
      await act(() => result.current.start({ courseName: 'Links' }));
      api.addHole.mockRejectedValue(offline());
      expect(await act(() => result.current.saveHole({ hole_number: 1, par: '4', strokes: 5 }))).toEqual({ queued: true });
      await act(() => result.current.saveHole({ hole_number: 1, par: null, strokes: 4, putts: 2, fairway_hit: true, gir: false, notes: 'n' }));
      await act(() => result.current.saveHole({ hole_number: 2, par: 3, strokes: 3 }));
      expect(result.current.pendingCount).toBe(2);
      expect(result.current.holes[0]).toMatchObject({ hole_number: 1, par: null, score_vs_par: null, putts: 2, pending: true });
      expect(result.current).toMatchObject({ totalScore: 7, totalVsPar: 0 });

      // Still offline at the 30 s retry: nothing changes.
      await act(() => jest.advanceTimersByTimeAsync(30_000));
      expect(result.current.pendingCount).toBe(2);

      // Back online: the next retry sends both, in order.
      api.addHole.mockImplementation(async (roundId, h) => ({ round_id: roundId, holes: [{ hole_number: h.hole_number, par: h.par, strokes: h.strokes }] }));
      await act(() => jest.advanceTimersByTimeAsync(30_000));
      expect(result.current.pendingCount).toBe(0);
      expect(api.addHole.mock.calls.slice(-2).map((c) => c[1].hole_number)).toEqual([1, 2]);
      expect(api.addHole.mock.calls.at(-1)[1]).not.toHaveProperty('queueId');
    } finally {
      jest.useRealTimers();
    }
  });

  it('returning to the foreground flushes; concurrent flushes run once', async () => {
    const { result } = await mount();
    await act(() => result.current.start({ courseName: 'Links' }));
    api.addHole.mockRejectedValue(new Error('The Internet connection appears to be offline.'));
    await act(() => result.current.saveHole({ hole_number: 1, par: 4, strokes: 4 }));
    await waitFor(() => expect(appStateListener).toBeTruthy());
    await act(async () => {}); // let the immediate (still offline) flush settle
    api.addHole.mockReset();
    let release;
    api.addHole.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    act(() => appStateListener('background'));
    act(() => appStateListener('active'));
    let second;
    act(() => { second = result.current.flush(); }); // already flushing: waits for that one
    await waitFor(() => expect(release).toBeTruthy());
    await act(async () => release({ round_id: 7, holes: [{ hole_number: 1, par: 4, strokes: 4 }] }));
    await act(() => second);
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
    expect(api.addHole).toHaveBeenCalledTimes(1);
    await act(() => result.current.flush()); // nothing pending
  });

  it('an online save replaces a queued save for the same hole; plain-string errors count as offline', async () => {
    const { result } = await mount();
    await act(() => result.current.start({ courseName: 'Links' }));
    api.addHole.mockRejectedValue('offline');
    expect(await act(() => result.current.saveHole({ hole_number: 1, par: 4, strokes: 9 }))).toEqual({ queued: true });
    await act(() => result.current.saveHole({ hole_number: 2, par: 4, strokes: 4 }));
    await act(async () => {});
    api.addHole.mockReset();
    api.addHole.mockResolvedValueOnce({ round_id: 7, holes: [{ hole_number: 1, par: 4, strokes: 5 }] });
    api.addHole.mockRejectedValue(offline());
    await act(() => result.current.saveHole({ hole_number: 1, par: 4, strokes: 5 }));
    expect(result.current.pendingCount).toBe(1);
    expect(result.current.holes.map((h) => [h.hole_number, h.strokes, !!h.pending])).toEqual([[1, 5, false], [2, 4, true]]);
  });

  it('finish flushes, marks the round finished and clears it', async () => {
    const { result } = await mount();
    await act(() => result.current.finish()); // no round: nothing
    expect(api.finishRound).not.toHaveBeenCalled();
    await act(() => result.current.start({ courseName: 'Links' }));
    await act(() => result.current.finish());
    expect(api.finishRound).toHaveBeenCalledWith(7);
    expect(result.current.status).toBe('idle');
    expect(await store.loadActiveRound()).toBeNull();
  });

  it('finish waits for a flush already in progress before finishing', async () => {
    const { result } = await mount();
    await act(() => result.current.start({ courseName: 'Links' }));
    api.addHole.mockRejectedValue(offline());
    await act(() => result.current.saveHole({ hole_number: 1, par: 4, strokes: 4 }));
    await act(async () => {});
    api.addHole.mockReset();
    let release;
    api.addHole.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    act(() => { result.current.flush(); });
    await waitFor(() => expect(release).toBeTruthy());
    let finishing;
    act(() => { finishing = result.current.finish(); });
    await act(async () => {});
    expect(api.finishRound).not.toHaveBeenCalled();
    await act(async () => release({ round_id: 7, holes: [{ hole_number: 1, par: 4, strokes: 4 }] }));
    await act(() => finishing);
    expect(api.finishRound).toHaveBeenCalledWith(7);
    expect(result.current.status).toBe('idle');
    expect(await store.loadActiveRound()).toBeNull();
  });

  it('finish refuses while scores are still unsent, so they are not lost', async () => {
    const { result } = await mount();
    await act(() => result.current.start({ courseName: 'Links' }));
    api.addHole.mockRejectedValue(offline());
    await act(() => result.current.saveHole({ hole_number: 1, par: 4, strokes: 4 }));
    await act(async () => {});
    await expect(result.current.finish()).rejects.toThrow("1 score hasn't synced yet.");
    expect(api.finishRound).not.toHaveBeenCalled();
    expect(result.current.status).toBe('active');
    await act(() => result.current.saveHole({ hole_number: 2, par: 4, strokes: 5 }));
    await expect(result.current.finish()).rejects.toThrow("2 scores haven't synced yet.");
  });

  it('finish errors keep the round; force clears it even offline', async () => {
    const { result } = await mount();
    await act(() => result.current.start({ courseName: 'Links' }));
    api.finishRound.mockRejectedValueOnce(offline());
    await expect(result.current.finish()).rejects.toThrow('Network request failed');
    expect(result.current.status).toBe('active');
    api.finishRound.mockRejectedValueOnce(offline());
    await act(() => result.current.finish({ force: true }));
    expect(result.current.status).toBe('idle');
  });
});
