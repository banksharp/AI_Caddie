// deno-lint-ignore-file no-explicit-any -- tests read loosely-typed JSON bodies.
import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { aiQuotaRoute, anthropicRoute, authRoute, calls, profileRoute, quiet, read, request, routes, serve, subscriber } from '../helpers/fake.ts';
import { handler } from '../../club-recommendation/handler.ts';

const ok = routes(authRoute, profileRoute(subscriber()), aiQuotaRoute(), anthropicRoute('{"recommendedClub":"7-Iron","why":[],"tips":[],"adjustments":[]}'));

Deno.test('club-recommendation: OPTIONS, and the subscriber gate', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
  serve(ok);
  assertEquals((await handler(request({}, { auth: null }))).status, 401);
});

Deno.test('club-recommendation: validates the body', async () => {
  serve(ok);
  const bad = async (body: unknown, raw?: string) => (await read(await handler(request(body, { raw })))).status;
  assertEquals(await bad(null, '{'), 400);
  for (const distance of [undefined, 0, -5, 1001, 'abc']) assertEquals(await bad({ distance, lie: 'fairway', wind: 'none' }), 400);
  assertEquals(await bad({ distance: 150, lie: '', wind: 'none' }), 400);
  assertEquals(await bad({ distance: 150, lie: 'rough' }), 400);
});

Deno.test('club-recommendation: prompt carries bag and situation; returns the model output', async () => {
  serve(ok);
  const r = await read(await handler(request({ distance: '150', lie: 'rough', wind: 'into' })));
  assertEquals(r, { status: 200, body: { data: { recommendedClub: '7-Iron', why: [], tips: [], adjustments: [] }, status: 'success' } as never });
  const prompt = (calls.at(-1)!.body as any).messages[0].content as string;
  for (const s of ['Driver: 250 yards', 'Distance to hole: 150 yards', 'Current lie: rough', 'Wind conditions: into']) assertStringIncludes(prompt, s);
});

Deno.test('club-recommendation: unexpected errors -> 500', async () => {
  serve(routes(authRoute, profileRoute(subscriber()), aiQuotaRoute()));
  const r = await quiet(async () => await read(await handler(request({ distance: 150, lie: 'rough', wind: 'calm' }))));
  assertEquals(r.status, 500);
});
