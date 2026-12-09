import { assertEquals } from 'jsr:@std/assert@1';
import { authRoute, calls, json, on, read, request, routes, serve, USER_ID } from '../helpers/fake.ts';
import { handler } from '../../delete-account/handler.ts';

const del = `DELETE /auth/v1/admin/users/${USER_ID}`;
// auth-js 2.120+ looks the user up before deleting.
const lookup = on(`GET /auth/v1/admin/users/${USER_ID}`, () => json({ id: USER_ID }));

Deno.test('delete-account: OPTIONS and 401', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
  serve(authRoute);
  assertEquals((await handler(request({}, { auth: 'bad' }))).status, 401);
});

Deno.test('delete-account: deletes only the caller, with the service key', async () => {
  serve(routes(authRoute, lookup, on(del, () => json({}))));
  assertEquals((await handler(request({}))).status, 204);
  const d = calls.find((c) => c.method === 'DELETE')!;
  assertEquals(d.headers.get('apikey'), 'service-key');
});

Deno.test('delete-account: auth admin error -> 500; thrown error -> 500', async () => {
  serve(routes(authRoute, lookup, on(del, () => json({ code: 500, msg: 'nope', error_code: 'unexpected_failure' }, 500))));
  assertEquals((await handler(request({}))).status, 500);
  // The lookup failing (e.g. user already gone) is also an error.
  serve(routes(authRoute, on(`GET /auth/v1/admin/users/${USER_ID}`, () => json({ code: 404, msg: 'User not found', error_code: 'user_not_found' }, 404))));
  assertEquals((await handler(request({}))).status, 500);
  assertEquals(calls.some((c) => c.method === 'DELETE'), false);
  serve(authRoute);
  Deno.env.delete('SUPABASE_SERVICE_ROLE_KEY');
  try {
    assertEquals(await read(await handler(request({}))), { status: 500, body: { detail: 'supabaseKey is required.' } as never });
  } finally {
    Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
  }
});
