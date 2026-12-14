import { assertEquals } from 'jsr:@std/assert@1';
import { authRoute, calls, json, on, pgError, quiet, read, request, type Route, routes, serve, USER_ID } from '../helpers/fake.ts';
import { appleOn, clearAppleEnv, DAY, PROD, setAppleEnv, statuses } from '../helpers/apple.ts';
import { handler } from '../../subscription-sync/handler.ts';

setAppleEnv();
const stored = (otid: string | null): Route => on('GET /rest/v1/profiles', () => json({ apple_original_transaction_id: otid }));
const state = (items: Parameters<typeof statuses>[0]): Route => appleOn(PROD, 'subscriptions/OT1', () => statuses(items));
const update = (res: Response = json(undefined, 204)): Route => on('PATCH /rest/v1/profiles', () => res);
const post = async () => await quiet(async () => await read(await handler(request({}))));

Deno.test('sync: OPTIONS, 401', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
  serve(authRoute);
  assertEquals((await handler(request({}, { auth: 'bad' }))).status, 401);
});

Deno.test('sync: nothing stored, or the profile read fails -> ok false', async () => {
  serve(routes(authRoute, stored(null)));
  assertEquals(await post(), { status: 200, body: { ok: false, detail: 'No stored Apple subscription to sync' } as never });
  serve(routes(authRoute, on('GET /rest/v1/profiles', () => pgError('x', 'PGRST116', 406))));
  assertEquals((await post()).body.ok, false);
});

Deno.test('sync: 503 unconfigured; Apple failure -> ok false with the error', async () => {
  serve(routes(authRoute, stored('OT1')));
  clearAppleEnv();
  assertEquals((await post()).status, 503);
  setAppleEnv();
  serve(routes(authRoute, stored('OT1'), appleOn(PROD, 'subscriptions/OT1', () => new Response('nope', { status: 500 }))));
  assertEquals((await post()).body, { ok: false, detail: 'Apple subscription lookup failed', raw: 'nope' } as never);
});

Deno.test('sync: purchase bound to another account -> 403; missing expiry -> ok false', async () => {
  serve(routes(authRoute, stored('OT1'), state([{ otid: 'OT1', status: 1, tx: { appAccountToken: 'other', expiresDate: Date.now() + DAY } }])));
  assertEquals((await post()).status, 403);
  serve(routes(authRoute, stored('OT1'), state([{ otid: 'OT1', status: 1, tx: {} }])));
  assertEquals((await post()).body.detail, 'Could not read expiration from Apple');
});

Deno.test('sync: active subscription stores the latest expiry and renewal flag', async () => {
  const exp = Date.now() + 10 * DAY;
  serve(routes(authRoute, stored('OT1'), state([{ otid: 'OT1', status: 1, tx: { expiresDate: exp }, renewal: { autoRenewStatus: 0 } }]), update()));
  assertEquals((await post()).body, { ok: true, subscription_active: true, subscription_expires_at: new Date(exp).toISOString(), subscription_will_renew: false } as never);
  const patch = calls.find((c) => c.method === 'PATCH')!;
  assertEquals(patch.url.searchParams.get('id'), `eq.${USER_ID}`);
});

for (const status of [2, 5]) {
  Deno.test(`sync: status ${status} (expired/revoked) ends access now even if the date is later`, async () => {
    serve(routes(authRoute, stored('OT1'), state([{ otid: 'OT1', status, tx: { expiresDate: Date.now() + 10 * DAY }, renewal: { autoRenewStatus: 1 } }]), update()));
    const r = await post();
    assertEquals([r.body.subscription_active, r.body.subscription_will_renew], [false, false]);
    assertEquals(new Date(r.body.subscription_expires_at as string).getTime() <= Date.now(), true);
  });
}

Deno.test('sync: a revoked latest transaction ends access even with status 1', async () => {
  serve(routes(authRoute, stored('OT1'), state([{ otid: 'OT1', status: 1, tx: { expiresDate: Date.now() + 10 * DAY, revocationDate: Date.now() - DAY } }]), update()));
  const r = await post();
  assertEquals([r.body.subscription_active, r.body.subscription_will_renew], [false, false]);
});

Deno.test('sync: a past expiry with status 1 is inactive; update error -> 500; thrown -> 500', async () => {
  serve(routes(authRoute, stored('OT1'), state([{ otid: 'OT1', status: 1, tx: { expiresDate: Date.now() - DAY } }]), update()));
  assertEquals((await post()).body.subscription_active, false);
  serve(routes(authRoute, stored('OT1'), state([{ otid: 'OT1', status: 1, tx: { expiresDate: Date.now() + DAY } }]), update(pgError('nope'))));
  assertEquals(await post(), { status: 500, body: { detail: 'nope' } as never });
  serve(authRoute);
  Deno.env.delete('SUPABASE_SERVICE_ROLE_KEY');
  try {
    assertEquals((await post()).status, 500);
  } finally {
    Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
  }
});
