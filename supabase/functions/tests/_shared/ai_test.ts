// deno-lint-ignore-file no-explicit-any -- tests read loosely-typed JSON bodies.
import { assertEquals } from 'jsr:@std/assert@1';
import { bagFromClubs, clamp, nearestClubName, toEnum } from '../../_shared/ai.ts';

const CLUBS = {
  Driver: 250, '3-Wood': 225, '5-Iron': 180, '6-Iron': 168, '7-Iron': 155, '8-Iron': 145,
  '9-Iron': 133, PW: 120, SW: '90', LW: 0, Hybrid: 'n/a', Putter: -1,
};

Deno.test('toEnum matches case-insensitively and rejects others', () => {
  const allowed = ['flat', 'uphill', 'downhill'] as const;
  assertEquals(toEnum('Uphill ', allowed), 'uphill');
  assertEquals(toEnum('sideways', allowed), null);
  assertEquals(toEnum(3, allowed), null);
  assertEquals(toEnum(undefined, allowed), null);
});

Deno.test('clamp bounds values', () => {
  assertEquals(clamp(5, 1, 10), 5);
  assertEquals(clamp(-3, 1, 10), 1);
  assertEquals(clamp(99, 1, 10), 10);
  assertEquals(clamp(NaN, 1, 10), 1);
  assertEquals(clamp(-80, -60, 60), -60);
});

Deno.test('bagFromClubs drops bad distances and sorts longest first', () => {
  const bag = bagFromClubs(CLUBS);
  assertEquals(bag.map((c) => c.name), ['Driver', '3-Wood', '5-Iron', '6-Iron', '7-Iron', '8-Iron', '9-Iron', 'PW', 'SW']);
  assertEquals(bag.find((c) => c.name === 'SW')?.yds, 90);
  assertEquals(bagFromClubs({}), []);
  assertEquals(bagFromClubs(null), []);
});

Deno.test('nearestClubName prefers exact match, then nearest distance', () => {
  const bag = bagFromClubs(CLUBS);
  assertEquals(nearestClubName('7-iron', bag, 200), '7-Iron');
  assertEquals(nearestClubName('Seven iron', bag, 150), '7-Iron'); // tie (5 vs 5): the longer club wins
  assertEquals(nearestClubName('4-Iron', bag, 190), '5-Iron');
  assertEquals(nearestClubName('', bag, 95), 'SW');
  assertEquals(nearestClubName('Unknown', bag), null);
  assertEquals(nearestClubName('7-Iron', [], 150), null);
});

import {
  AI_DAILY_LIMIT, AI_MODEL, formatClubs, generateStructured, jsonResponse, MAX_TEXT_LEN, requireSubscriberClubs, toNumber, toText,
} from '../../_shared/ai.ts';
import { aiQuotaRoute, anthropicRoute, authRoute, calls, json, pgError, profileRoute, quiet, read, request, routes, serve, subscriber, USER_ID } from '../helpers/fake.ts';

Deno.test('toNumber parses numbers and numeric strings only', () => {
  assertEquals([toNumber(5), toNumber(' 7.5 '), toNumber(Infinity), toNumber(''), toNumber('x'), toNumber(null), toNumber('1e999')], [5, 7.5, null, null, null, null, null]);
});

Deno.test('toText trims and caps, rejects empty and non-strings', () => {
  assertEquals([toText('  hi '), toText('   '), toText(3)], ['hi', null, null]);
  assertEquals(toText('x'.repeat(500))!.length, MAX_TEXT_LEN);
});

Deno.test('formatClubs and jsonResponse', async () => {
  assertEquals(formatClubs({ Driver: 250, PW: 120 }), 'Driver: 250 yards\nPW: 120 yards');
  assertEquals((await read(jsonResponse({ a: 1 }))).status, 200);
});

Deno.test('requireSubscriberClubs: 401, 404, 403 (expired), 400 (no clubs), then clubs', async () => {
  const gate = async (profile: Record<string, unknown> | null, auth?: string | null) => {
    serve(routes(authRoute, profileRoute(profile), aiQuotaRoute()));
    const r = await requireSubscriberClubs(request({}, { auth }));
    return 'error' in r ? [r.error.status, (await read(r.error)).body.code ?? null] : r.clubs;
  };
  assertEquals(await gate(subscriber(), null), [401, null]);
  assertEquals(await gate(subscriber(), 'bad'), [401, null]);
  assertEquals(await gate(null), [404, null]);
  assertEquals(await gate({ ...subscriber(), subscription_expires_at: '2000-01-01' }), [403, 'subscription_required']);
  assertEquals(await gate({ ...subscriber(), clubs: {} }), [400, null]);
  assertEquals(await gate({ ...subscriber(), clubs: null }), [400, null]);
  assertEquals(await gate(subscriber({ PW: 120 })), { PW: 120 });
});

Deno.test('requireSubscriberClubs: an oversized club map is refused before any AI spend', async () => {
  const gate = async (clubs: Record<string, unknown>) => {
    serve(routes(authRoute, profileRoute(subscriber(clubs)), aiQuotaRoute()));
    const r = await requireSubscriberClubs(request({}));
    return 'error' in r ? [r.error.status, (await read(r.error)).body.code] : 'ok';
  };
  const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`Club ${i}`, 100]));
  assertEquals(await gate(many(30)), 'ok');
  assertEquals(await gate(many(31)), [400, 'clubs_invalid']);
  assertEquals(await gate({ ['x'.repeat(41)]: 100 }), [400, 'clubs_invalid']);
  assertEquals(await gate({ Driver: '2'.repeat(11) }), [400, 'clubs_invalid']);
  assertEquals(await gate({ Driver: { yards: 250 } }), [400, 'clubs_invalid']);
  assertEquals(calls.some((c) => c.path === '/rest/v1/rpc/consume_ai_request'), false);
});

Deno.test('requireSubscriberClubs: counts the request against the daily limit for this user', async () => {
  serve(routes(authRoute, profileRoute(subscriber()), aiQuotaRoute()));
  assertEquals('clubs' in await requireSubscriberClubs(request({})), true);
  const rpc = calls.find((c) => c.path === '/rest/v1/rpc/consume_ai_request')!;
  assertEquals(rpc.body, { p_user: USER_ID, p_daily_limit: AI_DAILY_LIMIT });
  assertEquals(rpc.headers.get('Authorization'), 'Bearer service-key');
});

Deno.test('requireSubscriberClubs: over the daily limit -> 429; quota check failing -> 503', async () => {
  const gate = async (quota: boolean | Response) => {
    serve(routes(authRoute, profileRoute(subscriber()), aiQuotaRoute(quota)));
    const r = await quiet(() => requireSubscriberClubs(request({})));
    return 'error' in r ? [r.error.status, (await read(r.error)).body.code ?? null] : 'ok';
  };
  assertEquals(await gate(false), [429, 'ai_daily_limit']);
  assertEquals(await gate(pgError('down')), [503, null]);
  assertEquals(await gate(json(null)), [429, 'ai_daily_limit']);
});

Deno.test('generateStructured: parsed JSON on end_turn, with model, effort and schema', async () => {
  serve(anthropicRoute('{"club":"PW"}'));
  const r = await generateStructured({ prompt: 'p', schema: { type: 'object' }, effort: 'low' });
  assertEquals(r, { data: { club: 'PW' }, status: 'success' });
  const body = calls[0].body as Record<string, any>;
  assertEquals([body.model, body.output_config.effort, body.output_config.format.schema, body.messages[0].content], [AI_MODEL, 'low', { type: 'object' }, 'p']);
  assertEquals(calls[0].headers.get('x-api-key'), 'test-key');
});

Deno.test('generateStructured: text fallback on bad JSON, truncation or empty output', async () => {
  await quiet(async () => {
    serve(anthropicRoute('not json'));
    assertEquals(await generateStructured({ prompt: 'p', schema: {}, effort: 'low' }), { advice: 'not json', status: 'success', format: 'text' });
    serve(anthropicRoute('{"a":', 'max_tokens'));
    assertEquals((await generateStructured({ prompt: 'p', schema: {}, effort: 'low' })).advice, '{"a":');
    serve(anthropicRoute('', 'refusal'));
    assertEquals((await generateStructured({ prompt: 'p', schema: {}, effort: 'low' })).advice, 'Unable to generate advice right now. Please try again.');
  });
});

Deno.test('bagFromClubs: equal distances sort by name', () => {
  assertEquals(bagFromClubs({ SW: 90, GW: 90 }).map((c) => c.name), ['GW', 'SW']);
  assertEquals(bagFromClubs(null), []);
});
