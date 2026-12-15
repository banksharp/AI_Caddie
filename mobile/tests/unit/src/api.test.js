import * as apiModule from '../../../src/api';
import { supabase, setUser, onQuery, queries, functionsError } from '../../helpers/supabaseMock';

const api = { ...apiModule }; // looked up by name in the table-driven tests

const USER = { id: 'user-1', email: 'golfer@test.dev' };
const ok = (data) => () => ({ data, error: null });
const fail = (message) => () => ({ data: null, error: { message } });
const opsOf = (i = 0) => queries[i].ops;

describe('signed-out guard', () => {
  it.each(['getProfile', 'changePassword', 'setupClubs', 'startRound', 'getActiveRound', 'getRounds'])('%s throws when signed out', async (fn) => {
    setUser(null);
    await expect(api[fn]('a', 'b')).rejects.toThrow('Not authenticated');
  });
});

describe('getProfile', () => {
  it('maps the row and derives subscription flags', async () => {
    onQuery(ok({
      first_name: 'Ann', last_name: 'A', email: 'a@b.c', clubs: null,
      subscription_expires_at: new Date(Date.now() + 86400000).toISOString(),
      subscription_will_renew: null, apple_original_transaction_id: 'OT1',
    }));
    const p = await api.getProfile();
    expect(p).toMatchObject({ first_name: 'Ann', clubs: {}, subscription_active: true, subscription_will_renew: true, has_apple_subscription: true });
    expect(queries[0].table).toBe('profiles');
    expect(opsOf()).toEqual([['select', '*'], ['eq', 'id', 'user-1'], ['single']]);
  });

  it('inactive without expiry, cancelled when will_renew is false, and errors are thrown', async () => {
    onQuery(ok({ clubs: { PW: 120 }, subscription_expires_at: null, subscription_will_renew: false }));
    expect(await api.getProfile()).toMatchObject({ clubs: { PW: 120 }, subscription_active: false, subscription_will_renew: false, has_apple_subscription: false });
    onQuery(fail('boom'));
    await expect(api.getProfile()).rejects.toThrow('boom');
  });
});

describe('edge function calls', () => {
  const cases = [
    ['syncSubscription', [], 'subscription-sync', {}],
    ['verifySubscription', ['T1'], 'subscription-verify', { transactionId: 'T1' }],
    ['deleteAccount', [], 'delete-account', {}],
    ['getClubRecommendation', ['150.5', 'rough', 'calm'], 'club-recommendation', { distance: 150.5, lie: 'rough', wind: 'calm' }],
    ['getCourseStrategy', [4, 380, 'water', 'dogleg'], 'course-strategy', { hole_par: 4, hole_length: 380, hazards: 'water', hole_shape: 'dogleg' }],
  ];

  it.each(cases)('%s invokes %s with the right body and returns data', async (fn, args, name, body) => {
    supabase.functions.invoke.mockResolvedValueOnce({ data: { ok: 1 }, error: null });
    expect(await api[fn](...args)).toEqual({ ok: 1 });
    expect(supabase.functions.invoke).toHaveBeenCalledWith(name, { body });
  });

  it.each(cases)('%s surfaces the server detail and Apple raw response', async (fn, args) => {
    supabase.functions.invoke.mockResolvedValueOnce({ data: null, error: functionsError(400, { detail: 'Nope', raw: { why: 'x' } }) });
    await expect(api[fn](...args)).rejects.toThrow('Nope\n\nApple response: {"why":"x"}');
  });

  it('string raw, missing detail, and unreadable bodies fall back sensibly', async () => {
    supabase.functions.invoke.mockResolvedValueOnce({ data: null, error: functionsError(400, { raw: 'text' }) });
    await expect(api.syncSubscription()).rejects.toThrow('Edge Function returned a non-2xx status code\n\nApple response: text');
    supabase.functions.invoke.mockResolvedValueOnce({ data: null, error: functionsError(500) });
    await expect(api.syncSubscription()).rejects.toThrow('Edge Function returned a non-2xx status code');
    const noContext = new Error('offline');
    supabase.functions.invoke.mockResolvedValueOnce({ data: null, error: noContext });
    await expect(api.syncSubscription()).rejects.toThrow('offline');
  });
});

describe('changePassword', () => {
  it('re-verifies the current password before updating', async () => {
    setUser(USER);
    expect(await api.changePassword('old', 'newpass')).toEqual({ message: 'Password updated' });
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({ email: USER.email, password: 'old' });
    expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'newpass' });
  });

  it('wrong current password, or an update error, throws', async () => {
    supabase.auth.signInWithPassword.mockResolvedValueOnce({ error: { message: 'bad' } });
    await expect(api.changePassword('x', 'y')).rejects.toThrow('Current password is incorrect');
    expect(supabase.auth.updateUser).not.toHaveBeenCalled();
    supabase.auth.updateUser.mockResolvedValueOnce({ error: { message: 'weak' } });
    await expect(api.changePassword('x', 'y')).rejects.toThrow('weak');
  });
});

describe('setupClubs', () => {
  it('updates only clubs for the signed-in user', async () => {
    expect(await api.setupClubs({ PW: 120 })).toEqual({ message: 'Club distances saved', clubs: { PW: 120 } });
    expect(opsOf()).toEqual([['update', { clubs: { PW: 120 } }], ['eq', 'id', 'user-1']]);
    onQuery(fail('denied'));
    await expect(api.setupClubs({})).rejects.toThrow('denied');
  });
});

describe('rounds', () => {
  it('startRound sends GPS columns only when used', async () => {
    onQuery(ok({ id: 7, course_name: 'Links', started_at: 't' }));
    expect(await api.startRound('Links')).toEqual({ round_id: 7, course_name: 'Links', course_id: null, loop_keys: null, started_at: 't' });
    expect(opsOf()[0]).toEqual(['insert', { user_id: 'user-1', course_name: 'Links' }]);
    onQuery(ok({ id: 8, course_name: null, course_id: 3, loop_keys: ['A'], started_at: 't' }));
    await api.startRound('', 3, ['A']);
    expect(opsOf(1)[0]).toEqual(['insert', { user_id: 'user-1', course_name: null, course_id: 3, loop_keys: ['A'] }]);
    await api.startRound('x', null, []);
    expect(opsOf(2)[0]).toEqual(['insert', { user_id: 'user-1', course_name: 'x' }]);
    onQuery(fail('nope'));
    await expect(api.startRound('x')).rejects.toThrow('nope');
  });

  it('finishRound stamps finished_at; errors throw', async () => {
    await api.finishRound(7);
    expect(opsOf()[0][0]).toBe('update');
    expect(typeof opsOf()[0][1].finished_at).toBe('string');
    expect(opsOf()[1]).toEqual(['eq', 'id', 7]);
    onQuery(fail('x'));
    await expect(api.finishRound(7)).rejects.toThrow('x');
  });

  it('getActiveRound returns the newest unfinished round from the last 12 hours, or null', async () => {
    onQuery(ok([{ id: 1, course_name: 'C', started_at: 't', holes: [{ hole_number: 2, par: 4, strokes: 5 }, { hole_number: 1, par: null, strokes: 3 }] }]));
    const r = await api.getActiveRound();
    expect(r).toMatchObject({ round_id: 1, total_score: 8, total_vs_par: 1, finished_at: null });
    expect(r.holes.map((h) => [h.hole_number, h.score_vs_par])).toEqual([[1, null], [2, 1]]);
    const ops = opsOf();
    expect(ops.slice(0, 3)).toEqual([['select', '*, holes(*)'], ['eq', 'user_id', 'user-1'], ['is', 'finished_at', null]]);
    expect(ops[3][0]).toBe('gte');
    onQuery(ok([]));
    expect(await api.getActiveRound()).toBeNull();
    onQuery(ok(null));
    expect(await api.getActiveRound()).toBeNull();
    onQuery(fail('bad'));
    await expect(api.getActiveRound()).rejects.toThrow('bad');
  });

  it('addHole upserts on (round_id, hole_number) and returns the refreshed round', async () => {
    onQuery((q) => (q.table === 'holes' ? { error: null } : { data: { id: 3, total_score: 99, holes: [] }, error: null }));
    const r = await api.addHole(3, { hole_number: 1, par: '4', strokes: 5 });
    expect(queries[0].ops[0]).toEqual(['upsert', { round_id: 3, hole_number: 1, par: 4, strokes: 5, putts: null, fairway_hit: null, gir: null, notes: null }, { onConflict: 'round_id,hole_number' }]);
    expect(r).toMatchObject({ round_id: 3, total_score: 99, total_vs_par: null });
    await api.addHole(3, { hole_number: 2, par: null, strokes: 3, putts: 2, fairway_hit: true, gir: false, notes: 'n' });
    expect(queries[2].ops[0][1]).toMatchObject({ par: null, putts: 2, fairway_hit: true, gir: false, notes: 'n' });
  });

  it('addHole errors from the save or the reload', async () => {
    onQuery((q) => (q.table === 'holes' ? { error: { message: 'save' } } : { data: null, error: null }));
    await expect(api.addHole(1, { hole_number: 1, strokes: 1 })).rejects.toThrow('save');
    onQuery((q) => (q.table === 'holes' ? { error: null } : { data: null, error: { message: 'reload' } }));
    await expect(api.addHole(1, { hole_number: 1, strokes: 1 })).rejects.toThrow('reload');
  });

  it('getRounds lists newest first and handles empty data; deleteRound deletes by id', async () => {
    onQuery(ok([{ id: 1, holes: null, total_score: null, course_id: 4, loop_keys: ['A'], finished_at: 'f' }]));
    expect(await api.getRounds()).toEqual([{ round_id: 1, course_name: undefined, course_id: 4, loop_keys: ['A'], started_at: undefined, finished_at: 'f', total_score: 0, total_vs_par: null, holes: [] }]);
    onQuery(ok(null));
    expect(await api.getRounds()).toEqual([]);
    onQuery(fail('e'));
    await expect(api.getRounds()).rejects.toThrow('e');
    onQuery(ok(null));
    await api.deleteRound(5);
    expect(queries.at(-1).ops).toEqual([['delete'], ['eq', 'id', 5]]);
    onQuery(fail('d'));
    await expect(api.deleteRound(5)).rejects.toThrow('d');
  });
});
