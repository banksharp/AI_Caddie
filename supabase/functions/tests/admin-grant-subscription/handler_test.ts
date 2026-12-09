import { assertEquals } from 'jsr:@std/assert@1';
import { authRoute, calls, json, on, pgError, read, request, routes, serve, USER_ID } from '../helpers/fake.ts';
import { handler } from '../../admin-grant-subscription/handler.ts';

Deno.env.set('ADMIN_SECRET', 's3cret');
const admin = { 'x-admin-secret': 's3cret' };

Deno.test('admin-grant: OPTIONS preflight', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
});

Deno.test('admin-grant: 401 for a bad token, 403 without the admin secret', async () => {
  serve(authRoute);
  assertEquals((await handler(request({}, { auth: 'bad', headers: admin }))).status, 401);
  assertEquals((await handler(request({}, { headers: { 'x-admin-secret': 'nope' } }))).status, 403);
  assertEquals((await handler(request({}))).status, 403);
});

Deno.test('admin-grant: sets the caller expiry N years out (default 100)', async () => {
  serve(routes(authRoute, on('PATCH /rest/v1/profiles', () => json(undefined, 204))));
  const r = await read(await handler(request({ years: 2 }, { headers: admin })));
  assertEquals(r.status, 200);
  const year = new Date().getFullYear();
  assertEquals(new Date(r.body.expires_at as string).getFullYear(), year + 2);
  const patch = calls.find((c) => c.method === 'PATCH')!;
  assertEquals(patch.url.searchParams.get('id'), `eq.${USER_ID}`);
  assertEquals(new Date((await read(await handler(request({}, { headers: admin })))).body.expires_at as string).getFullYear(), year + 100);
});

Deno.test('admin-grant: database error -> 500; bad body -> 500', async () => {
  serve(routes(authRoute, on('PATCH /rest/v1/profiles', () => pgError('boom'))));
  assertEquals(await read(await handler(request({}, { headers: admin }))), { status: 500, body: { detail: 'boom' } as never });
  assertEquals((await handler(request(null, { headers: admin, raw: '{' }))).status, 500);
});
