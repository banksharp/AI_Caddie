import { assertEquals } from 'jsr:@std/assert@1';
import { authRoute, read, request, serve, USER_ID } from '../helpers/fake.ts';
import { jsonResponse, requireUser } from '../../_shared/auth.ts';

Deno.test('jsonResponse sets status, JSON and CORS headers', async () => {
  const res = jsonResponse({ a: 1 }, 418);
  assertEquals(res.headers.get('Content-Type'), 'application/json');
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), '*');
  assertEquals(await read(res), { status: 418, body: { a: 1 } as never });
  assertEquals(jsonResponse(null).status, 200);
});

Deno.test('requireUser: 401 without a token or with a bad one; user + client with a good one', async () => {
  serve(authRoute);
  for (const auth of [null, 'bad']) {
    const r = await requireUser(request({}, { auth }));
    assertEquals('error' in r && r.error.status, 401);
  }
  const ok = await requireUser(request({}));
  assertEquals('user' in ok && ok.user.id, USER_ID);
});
