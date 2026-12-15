import { assertEquals } from 'jsr:@std/assert@1';
import { aiQuotaRoute, anthropicRoute, authRoute, profileRoute, quiet, read, request, routes, serve, subscriber } from '../helpers/fake.ts';
import { handler } from '../../shot-recommendation/handler.ts';

const advice = { club: '7-Iron', shot_type: 'full', aim: { side: 'center', yds: 0 }, plays_as_yds: 156, risk: 'low', reasoning: 'r', alternatives: [] };
const body = { distance_to_pin_yds: 156 };

Deno.test('shot-recommendation: OPTIONS, gate, and a bag with no usable clubs', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
  serve(routes(authRoute, profileRoute(subscriber()), aiQuotaRoute()));
  assertEquals((await handler(request(body, { auth: null }))).status, 401);
  serve(routes(authRoute, profileRoute(subscriber({ Putter: 0, LW: 'n/a' })), aiQuotaRoute()));
  assertEquals(await read(await handler(request(body))), { status: 400, body: { detail: 'Club distances not set up' } as never });
});

Deno.test('shot-recommendation: bad JSON and contract violations -> 400', async () => {
  serve(routes(authRoute, profileRoute(subscriber()), aiQuotaRoute()));
  assertEquals((await handler(request(null, { raw: '{' }))).status, 400);
  const r = await read(await handler(request({ distance_to_pin_yds: 0 })));
  assertEquals(r.status, 400);
});

Deno.test('shot-recommendation: advice is normalized onto the bag', async () => {
  serve(routes(authRoute, profileRoute(subscriber()), aiQuotaRoute(), anthropicRoute(JSON.stringify({ ...advice, club: 'Not in bag' }))));
  const r = await read(await handler(request(body)));
  assertEquals(r.status, 200);
  assertEquals((r.body.data as Record<string, unknown>).club, '7-Iron');
});

Deno.test('shot-recommendation: text fallback passes through; errors give a generic 500', async () => {
  await quiet(async () => {
    serve(routes(authRoute, profileRoute(subscriber()), aiQuotaRoute(), anthropicRoute('plain words', 'max_tokens')));
    assertEquals((await read(await handler(request(body)))).body.format, 'text');
    serve(routes(authRoute, profileRoute(subscriber()), aiQuotaRoute()));
    assertEquals(await read(await handler(request(body))), { status: 500, body: { detail: 'Unable to get shot advice right now. Please try again.' } as never });
  });
});
