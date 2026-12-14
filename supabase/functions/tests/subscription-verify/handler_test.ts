import { assertEquals } from 'jsr:@std/assert@1';
import { authRoute, calls, json, on, pgError, read, request, type Route, routes, serve, USER_ID } from '../helpers/fake.ts';
import { appleOn, clearAppleEnv, DAY, jws, PROD, SANDBOX, setAppleEnv, statuses } from '../helpers/apple.ts';
import { handler } from '../../subscription-verify/handler.ts';

setAppleEnv();
const now = Date.now();
const tx = (p: Record<string, unknown> = {}) => ({ originalTransactionId: 'OT1', productId: 'caiddie_pro_monthly', expiresDate: now + DAY, ...p });

/** Apple: the transaction lookup (production) and the statuses lookup for OT1. */
function apple(opts: { txBody?: unknown; txStatus?: number; state?: Response; env?: string } = {}): Route {
  const base = opts.env === 'Sandbox' ? SANDBOX : PROD;
  return routes(
    opts.env === 'Sandbox' ? appleOn(PROD, 'transactions/T1', () => json({}, 404)) : () => undefined,
    appleOn(base, 'transactions/T1', () =>
      opts.txStatus ? new Response('bad', { status: opts.txStatus }) : json(opts.txBody ?? { signedTransactionInfo: jws(tx()) })),
    appleOn(base, 'subscriptions/OT1', () => opts.state ?? statuses([{ otid: 'OT1', status: 1, tx: tx(), renewal: { autoRenewStatus: 1 } }])),
  );
}
const claimedBy = (rows: unknown[] | Response): Route => on('GET /rest/v1/profiles', () => Array.isArray(rows) ? json(rows) : rows);
const update = (res: Response = json(undefined, 204)): Route => on('PATCH /rest/v1/profiles', () => res);
const db = routes(claimedBy([]), update());
const post = async (body: unknown = { transactionId: 'T1' }) => await read(await handler(request(body)));

Deno.test('verify: OPTIONS, 401, transactionId required, 503 when Apple is not configured', async () => {
  assertEquals((await handler(request(null, { method: 'OPTIONS' }))).status, 200);
  serve(authRoute);
  assertEquals((await handler(request({ transactionId: 'T1' }, { auth: 'bad' }))).status, 401);
  assertEquals((await post({})).status, 400);
  assertEquals((await post({ transactionId: 5 })).status, 400);
  clearAppleEnv();
  assertEquals((await post()).status, 503);
  setAppleEnv();
});

Deno.test('verify: Apple rejects the transaction, or returns no or unreadable info -> 400', async () => {
  serve(routes(authRoute, apple({ txStatus: 400 })));
  assertEquals(await post(), { status: 400, body: { detail: 'Invalid or expired transaction', raw: 'bad' } as never });
  serve(routes(authRoute, apple({ txBody: {} })));
  assertEquals((await post()).body.detail, 'No transaction info in response');
  serve(routes(authRoute, apple({ txBody: { signedTransactionInfo: 'junk' } })));
  assertEquals((await post()).body.detail, 'Invalid signed transaction');
});

Deno.test('verify: a purchase bound to another account is refused (transaction or latest state)', async () => {
  serve(routes(authRoute, apple({ txBody: { signedTransactionInfo: jws(tx({ appAccountToken: 'someone-else' })) } })));
  assertEquals((await post()).status, 403);
  serve(routes(authRoute, apple({ state: statuses([{ otid: 'OT1', tx: tx({ appAccountToken: 'someone-else' }) }]) })));
  assertEquals((await post()).status, 403);
});

Deno.test('verify: success stores the latest expiry, renewal flag and original id for the caller', async () => {
  const later = now + 30 * DAY;
  serve(routes(authRoute, apple({ state: statuses([{ otid: 'OT1', status: 1, tx: tx({ expiresDate: later }), renewal: { autoRenewStatus: 0 } }]) }), db));
  const r = await post();
  assertEquals(r, { status: 200, body: { subscription_active: true, subscription_expires_at: new Date(later).toISOString(), subscription_will_renew: false } as never });
  const claim = calls.find((c) => c.method === 'GET' && c.path === '/rest/v1/profiles')!;
  assertEquals([claim.url.searchParams.get('apple_original_transaction_id'), claim.url.searchParams.get('id')], ['eq.OT1', `neq.${USER_ID}`]);
  const patch = calls.find((c) => c.method === 'PATCH')!;
  assertEquals(patch.url.searchParams.get('id'), `eq.${USER_ID}`);
  assertEquals(patch.body, { subscription_expires_at: new Date(later).toISOString(), subscription_will_renew: false, apple_original_transaction_id: 'OT1' });
});

Deno.test('verify: sandbox transactions look up state in sandbox; earlier state expiry keeps the transaction expiry', async () => {
  serve(routes(authRoute, apple({ env: 'Sandbox', state: statuses([{ otid: 'OT1', tx: tx({ expiresDate: now - DAY }) }]) }), db));
  const r = await post();
  assertEquals([r.status, r.body.subscription_expires_at], [200, new Date(now + DAY).toISOString()]);
  assertEquals(calls.some((c) => c.path === `${SANDBOX}/inApps/v1/subscriptions/OT1`), true);
});

Deno.test('verify: renewal info from the transaction lookup is used when the state lookup fails', async () => {
  serve(routes(authRoute, apple({
    txBody: { signedTransactionInfo: jws(tx()), signedRenewalInfo: jws({ autoRenewStatus: 0 }) },
    state: new Response('down', { status: 500 }),
  }), db));
  assertEquals((await post()).body.subscription_will_renew, false);
  serve(routes(authRoute, apple({ txBody: { signedTransactionInfo: jws(tx()), signedRenewalInfo: jws({}) }, state: new Response('', { status: 500 }) }), db));
  assertEquals((await post()).body.subscription_will_renew, true);
});

Deno.test('verify: no original id skips the state lookup and the claim check', async () => {
  serve(routes(authRoute, apple({ txBody: { signedTransactionInfo: jws(tx({ originalTransactionId: undefined })) } }), update()));
  assertEquals((await post()).status, 200);
  assertEquals(calls.find((c) => c.method === 'PATCH')!.body, { subscription_expires_at: new Date(now + DAY).toISOString(), subscription_will_renew: true });
});

Deno.test('verify: no expiry, or already expired -> 400 with diagnostics', async () => {
  serve(routes(authRoute, apple({ txBody: { signedTransactionInfo: jws(tx({ expiresDate: undefined })) }, state: statuses([{ otid: 'OT1', tx: {} }]) })));
  assertEquals((await post()).body.detail, 'Transaction has no expiration');
  serve(routes(authRoute, apple({ txBody: { signedTransactionInfo: jws(tx({ expiresDate: now - DAY })) }, state: new Response('gone', { status: 404 }) })));
  const r = await post();
  assertEquals([r.status, r.body.detail], [400, 'Subscription already expired']);
  assertEquals((r.body.raw as Record<string, unknown>).statusLookupError, 'gone');
  serve(routes(authRoute, apple({ txBody: { signedTransactionInfo: jws(tx({ expiresDate: 'x' })) }, state: statuses([{ otid: 'OT1', status: 2, tx: tx({ expiresDate: now - DAY }) }]) })));
  const r2 = await post();
  assertEquals([(r2.body.raw as Record<string, unknown>).sentTransactionExpires, (r2.body.raw as Record<string, unknown>).latestStatus], [null, 2]);
  serve(routes(authRoute, apple({ txBody: { signedTransactionInfo: jws({ expiresDate: now - DAY }) } })));
  assertEquals(((await post()).body.raw as Record<string, unknown>).productId, null);
});

Deno.test('verify: a refunded or ended subscription is refused, even with a future expiry', async () => {
  const later = now + 30 * DAY;
  for (const status of [5, 2]) {
    serve(routes(authRoute, apple({ state: statuses([{ otid: 'OT1', status, tx: tx({ expiresDate: later }) }]) }), db));
    const r = await post();
    assertEquals([r.status, r.body.detail, (r.body.raw as Record<string, unknown>).latestStatus], [400, 'This subscription has ended or was refunded', status]);
    assertEquals(calls.some((c) => c.method === 'PATCH'), false);
  }
  // Revoked transaction sent by the device, and Apple's status lookup is down.
  serve(routes(authRoute, apple({
    txBody: { signedTransactionInfo: jws(tx({ expiresDate: later, revocationDate: now - DAY })) },
    state: new Response('down', { status: 500 }),
  }), db));
  assertEquals([(await post()).status, calls.some((c) => c.method === 'PATCH')], [400, false]);
  // An older, refunded transaction sent by the device does not override Apple's active latest state.
  serve(routes(authRoute, apple({
    txBody: { signedTransactionInfo: jws(tx({ revocationDate: now - DAY })) },
    state: statuses([{ otid: 'OT1', status: 1, tx: tx({ expiresDate: later }) }]),
  }), db));
  assertEquals((await post()).status, 200);
  // Revoked latest transaction with an active-looking status.
  serve(routes(authRoute, apple({ state: statuses([{ otid: 'OT1', status: 1, tx: tx({ expiresDate: later, revocationDate: now - DAY }) }]) }), db));
  assertEquals((await post()).status, 400);
});

Deno.test('verify: one subscription unlocks one account (409), database errors -> 500', async () => {
  serve(routes(authRoute, apple(), claimedBy([{ id: 'other' }])));
  assertEquals((await post()).status, 409);
  serve(routes(authRoute, apple(), claimedBy(pgError('read failed'))));
  assertEquals(await post(), { status: 500, body: { detail: 'read failed' } as never });
  serve(routes(authRoute, apple(), claimedBy([]), update(pgError('dup', '23505', 409))));
  assertEquals((await post()).status, 409);
  serve(routes(authRoute, apple(), claimedBy([]), update(pgError('write failed'))));
  assertEquals(await post(), { status: 500, body: { detail: 'write failed' } as never });
});

Deno.test('verify: malformed body -> 500', async () => {
  serve(authRoute);
  assertEquals((await read(await handler(request(null, { raw: '{' })))).status, 500);
});
