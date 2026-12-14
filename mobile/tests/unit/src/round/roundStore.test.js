import AsyncStorage from '@react-native-async-storage/async-storage';
import * as store from '../../../../src/round/roundStore';

beforeEach(() => AsyncStorage.clear());

describe('active round', () => {
  it('round-trips and fills defaults', async () => {
    expect(await store.loadActiveRound()).toBeNull();
    await store.saveActiveRound({ roundId: 1 });
    expect(await store.loadActiveRound()).toEqual({
      roundId: 1, courseId: null, courseName: '', loopKeys: null, startedAt: null, currentHole: 1, startingHole: 1, holes: [], pendingSaves: [],
    });
    // startedAt must survive a reload: useRoundSession uses it to drop stale local rounds.
    const full = { roundId: 2, courseId: 3, courseName: 'C', loopKeys: ['A'], startedAt: '2026-12-09T15:00:00Z', currentHole: 5, startingHole: 10, holes: [{}], pendingSaves: [{}] };
    await store.saveActiveRound(full);
    expect(await store.loadActiveRound()).toEqual(full);
  });

  it('saving nothing, or a round without id, removes it; clear removes it', async () => {
    await store.saveActiveRound({ roundId: 1 });
    await store.saveActiveRound(null);
    expect(await store.loadActiveRound()).toBeNull();
    await store.saveActiveRound({ roundId: 1 });
    await store.saveActiveRound({ roundId: null });
    expect(await store.loadActiveRound()).toBeNull();
    await store.saveActiveRound({ roundId: 1 });
    await store.clearActiveRound();
    expect(await store.loadActiveRound()).toBeNull();
  });

  it('corrupt or id-less stored data reads as no round', async () => {
    await AsyncStorage.setItem(store.ACTIVE_ROUND_KEY, '{bad');
    expect(await store.loadActiveRound()).toBeNull();
    await AsyncStorage.setItem(store.ACTIVE_ROUND_KEY, 'null');
    expect(await store.loadActiveRound()).toBeNull();
    await AsyncStorage.setItem(store.ACTIVE_ROUND_KEY, '{"courseId":1}');
    expect(await store.loadActiveRound()).toBeNull();
  });

  it('storage failures never throw', async () => {
    AsyncStorage.setItem.mockRejectedValueOnce(new Error('full'));
    await expect(store.saveActiveRound({ roundId: 1 })).resolves.toBeUndefined();
    AsyncStorage.removeItem.mockRejectedValueOnce(new Error('x'));
    await expect(store.clearActiveRound()).resolves.toBeUndefined();
  });
});

describe('course cache', () => {
  it('round-trips with defaults; null course ids are ignored', async () => {
    expect(await store.loadCourseCache(null)).toBeNull();
    await store.saveCourseCache(null, { detail: {} });
    expect(await store.loadCourseCache(1)).toBeNull();
    await store.saveCourseCache(1, {});
    expect(await store.loadCourseCache(1)).toMatchObject({ detail: null, pins: [] });
    await store.saveCourseCache(1, { detail: { a: 1 }, pins: [{ b: 2 }] });
    expect(await store.loadCourseCache(1)).toMatchObject({ detail: { a: 1 }, pins: [{ b: 2 }] });
  });

  it('corrupt data and storage errors are swallowed', async () => {
    await AsyncStorage.setItem('course:1', '{');
    expect(await store.loadCourseCache(1)).toBeNull();
    AsyncStorage.setItem.mockRejectedValueOnce(new Error('full'));
    await expect(store.saveCourseCache(1, {})).resolves.toBeUndefined();
  });
});

describe('flushPendingSaves', () => {
  it('nothing to flush', async () => {
    expect(await store.flushPendingSaves(jest.fn())).toEqual({ flushedIds: [], remaining: [], lastResult: null });
    await store.saveActiveRound({ roundId: 1 });
    expect(await store.flushPendingSaves(jest.fn())).toEqual({ flushedIds: [], remaining: [], lastResult: null });
  });

  it('sends in order and stops at the first failure', async () => {
    await store.saveActiveRound({ roundId: 1, pendingSaves: [{ queueId: 'a' }, { queueId: 'b' }, { queueId: 'c' }] });
    const save = jest.fn().mockResolvedValueOnce('r1').mockRejectedValueOnce(new Error('offline'));
    const r = await store.flushPendingSaves(save);
    expect(r).toEqual({ flushedIds: ['a'], remaining: [{ queueId: 'b' }, { queueId: 'c' }], lastResult: 'r1' });
    expect(save).toHaveBeenCalledWith({ queueId: 'a' }, 1);
    expect((await store.loadActiveRound()).pendingSaves).toEqual([{ queueId: 'b' }, { queueId: 'c' }]);
  });

  it('keeps saves queued meanwhile, and leaves a different round alone', async () => {
    await store.saveActiveRound({ roundId: 1, pendingSaves: [{ queueId: 'a' }] });
    const r = await store.flushPendingSaves(async () => {
      await store.saveActiveRound({ roundId: 1, pendingSaves: [{ queueId: 'a' }, { queueId: 'new' }] });
      return 'ok';
    });
    expect(r.remaining).toEqual([{ queueId: 'new' }]);
    await store.saveActiveRound({ roundId: 1, pendingSaves: [{ queueId: 'a' }] });
    await store.flushPendingSaves(async () => {
      await store.saveActiveRound({ roundId: 2, pendingSaves: [{ queueId: 'a' }] });
    });
    expect(await store.loadActiveRound()).toMatchObject({ roundId: 2, pendingSaves: [{ queueId: 'a' }] });
  });

  it('a round cleared meanwhile (finished) stays cleared', async () => {
    await store.saveActiveRound({ roundId: 1, pendingSaves: [{ queueId: 'a' }, { queueId: 'b' }] });
    const r = await store.flushPendingSaves(async () => {
      await store.clearActiveRound();
    });
    expect(r.remaining).toEqual([]);
    expect(await store.loadActiveRound()).toBeNull();
  });
});
