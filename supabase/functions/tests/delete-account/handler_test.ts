import { assertEquals } from 'jsr:@std/assert@1';
import { authRoute, calls, json, on, read, request, routes, serve, USER_ID } from '../helpers/fake.ts';
import { handler } from '../../delete-account/handler.ts';

const del = `DELETE /auth/v1/admin/users/${USER_ID}`;

Deno.test('delete-account: OPTIONS and 401', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
  serve(authRoute);
  assertEquals((await handler(request({}, { auth: 'bad' }))).status, 401);
});

Deno.test('delete-account: deletes only the caller, with the service key', async () => {
  serve(routes(authRoute, on(del, () => json({}))));
  assertEquals((await handler(request({}))).status, 204);
  const d = calls.find((c) => c.method === 'DELETE')!;
  assertEquals(d.headers.get('apikey'), 'service-key');
});

Deno.test('delete-account: auth admin error -> 500; thrown error -> 500', async () => {
  serve(routes(authRoute, on(del, () => json({ code: 500, msg: 'nope', error_code: 'unexpected_failure' }, 500))));
  assertEquals((await handler(request({}))).status, 500);
  serve(authRoute);
  Deno.env.delete('SUPABASE_SERVICE_ROLE_KEY');
  try {
    assertEquals(await read(await handler(request({}))), { status: 500, body: { detail: 'supabaseKey is required.' } as never });
  } finally {
    Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
  }
});
