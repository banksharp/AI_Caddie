// deno-lint-ignore-file no-explicit-any -- tests read loosely-typed JSON bodies.
import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { aiQuotaRoute, anthropicRoute, authRoute, calls, profileRoute, quiet, read, request, routes, serve, subscriber } from '../helpers/fake.ts';
import { handler } from '../../course-strategy/handler.ts';

const plan = { teeShot: { club: 'Driver', aim: 'left', notes: '' }, otherShots: [], approach: { club: 'PW', aim: 'c', notes: '' }, avoid: [], notes: [] };
const ok = routes(authRoute, profileRoute(subscriber()), aiQuotaRoute(), anthropicRoute(JSON.stringify(plan)));
const valid = { hole_par: 4, hole_length: 380, hazards: 'bunker right', hole_shape: 'dogleg left' };

Deno.test('course-strategy: OPTIONS and gate', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
  serve(ok);
  assertEquals((await handler(request(valid, { auth: 'bad' }))).status, 401);
});

Deno.test('course-strategy: validates par, length, hazards and shape', async () => {
  serve(ok);
  const status = async (body: unknown, raw?: string) => (await handler(request(body, { raw }))).status;
  assertEquals(await status(null, '{'), 400);
  for (const hole_par of [2, 7, 4.5, 'x', undefined]) assertEquals(await status({ ...valid, hole_par }), 400);
  for (const hole_length of [0, 1001, 'x']) assertEquals(await status({ ...valid, hole_length }), 400);
  assertEquals(await status({ ...valid, hazards: '' }), 400);
  assertEquals(await status({ ...valid, hole_shape: undefined }), 400);
});

Deno.test('course-strategy: builds the prompt with medium effort and returns the plan', async () => {
  serve(ok);
  const r = await read(await handler(request(valid)));
  assertEquals(r.body, { data: plan, status: 'success' } as never);
  const body = calls.at(-1)!.body as any;
  assertEquals(body.output_config.effort, 'medium');
  for (const s of ['Par: 4', 'Length: 380 yards', 'Shape: dogleg left', 'Hazards: bunker right', 'PW: 120 yards']) assertStringIncludes(body.messages[0].content, s);
});

Deno.test('course-strategy: AI failure -> 500', async () => {
  serve(routes(authRoute, profileRoute(subscriber()), aiQuotaRoute()));
  assertEquals((await quiet(() => handler(request(valid)))).status, 500);
});
