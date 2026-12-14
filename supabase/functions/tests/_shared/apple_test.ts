import { assert, assertEquals } from 'jsr:@std/assert@1';
import { verify } from 'https://deno.land/x/djwt@v3.0.2/mod.ts';
import { calls, json, routes, serve } from '../helpers/fake.ts';
import { appleOn, clearAppleEnv, DAY, jws, PROD, publicKey, SANDBOX, setAppleEnv, statuses } from '../helpers/apple.ts';
import {
  appAccountTokenMismatch, appleGet, appleGetIn, createAppStoreToken, decodeJwsPayload, getAppleConfig, getSubscriptionState,
  subscriptionEnded,
} from '../../_shared/apple.ts';

setAppleEnv();
const config = getAppleConfig()!;

Deno.test('getAppleConfig: null when any value is missing; unescapes the PEM', () => {
  assert(config.privateKeyPem.includes('\n-----END PRIVATE KEY-----'));
  assertEquals([config.keyId, config.issuerId, config.bundleId], ['KEY123', 'issuer-1', 'com.cAIddie.aicaddie']);
  for (const k of ['APPLE_KEY_ID', 'APPLE_ISSUER_ID', 'APPLE_PRIVATE_KEY', 'APPLE_BUNDLE_ID']) {
    const v = Deno.env.get(k)!;
    Deno.env.delete(k);
    assertEquals(getAppleConfig(), null);
    Deno.env.set(k, v);
  }
  clearAppleEnv();
  assertEquals(getAppleConfig(), null);
  setAppleEnv();
});

Deno.test('createAppStoreToken: ES256 JWT with the App Store claims, verifiable with the key', async () => {
  const token = await createAppStoreToken(config);
  const header = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
  assertEquals([header.alg, header.kid, header.typ], ['ES256', 'KEY123', 'JWT']);
  const claims = await verify(token, publicKey);
  assertEquals([claims.iss, claims.aud, claims.bid], ['issuer-1', 'appstoreconnect-v1', 'com.cAIddie.aicaddie']);
  // exp is rounded and iat floored, so the lifetime is 300-301 s.
  assert((claims.exp as number) - (claims.iat as number) <= 301);
});

Deno.test('appleGet: production first; sandbox only on 404', async () => {
  serve(routes(appleOn(PROD, 'x', () => json({ p: 1 }))));
  let r = await appleGet(config, '/inApps/v1/x');
  assertEquals([r.environment, await r.response.json()], ['Production', { p: 1 }]);
  assert(calls[0].headers.get('Authorization')!.startsWith('Bearer '));
  serve(routes(appleOn(PROD, 'x', () => json({}, 404)), appleOn(SANDBOX, 'x', () => json({ s: 1 }))));
  r = await appleGet(config, '/inApps/v1/x');
  assertEquals([r.environment, await r.response.json()], ['Sandbox', { s: 1 }]);
  serve(routes(appleOn(PROD, 'x', () => json({}, 500))));
  assertEquals((await appleGet(config, '/inApps/v1/x')).response.status, 500);
  serve(routes(appleOn(SANDBOX, 'y', () => json({}))));
  assertEquals((await appleGetIn(config, 'Sandbox', '/inApps/v1/y')).status, 200);
});

Deno.test('getSubscriptionState: picks the chain matching the stored id, not the first one', async () => {
  const exp = Date.now() + DAY;
  serve(appleOn(PROD, 'subscriptions/OT1', () => statuses([
    { otid: 'OT2', status: 1, tx: { productId: 'caiddie_pro_yearly', expiresDate: exp + DAY } },
    { otid: 'OT1', status: 2, tx: { productId: 'caiddie_pro_monthly', expiresDate: exp, appAccountToken: 'u' }, renewal: { autoRenewStatus: 0 } },
  ])));
  const { state } = await getSubscriptionState(config, 'Production', 'OT1');
  assertEquals([state!.environment, state!.expiresMs, state!.willRenew, state!.status], ['Production', exp, false, 2]);
  assertEquals(state!.chains.map((c) => [c.originalTransactionId, c.status, c.autoRenew]), [['OT2', 1, null], ['OT1', 2, false]]);
  assertEquals(state!.chains[1].expires, new Date(exp).toISOString());
});

Deno.test('getSubscriptionState: auto mode, single unmatched chain, defaults', async () => {
  serve(routes(appleOn(PROD, 'subscriptions/OT1', () => json({}, 404)), appleOn(SANDBOX, 'subscriptions/OT1', () => statuses([
    { otid: undefined, tx: { productId: 'p' }, renewal: { other: 1 } },
  ]))));
  const { state } = await getSubscriptionState(config, 'auto', 'OT1');
  assertEquals([state!.environment, state!.expiresMs, state!.willRenew, state!.status], ['Sandbox', null, true, null]);
  assertEquals([state!.chains[0].expires, state!.chains[0].productId, state!.chains[0].autoRenew], [null, 'p', null]);
});

Deno.test('getSubscriptionState: a lone chain for a different purchase does not decide access', async () => {
  serve(appleOn(PROD, 'subscriptions/OT1', () => statuses([
    { otid: 'OT9', status: 1, tx: { productId: 'caiddie_pro_yearly', expiresDate: Date.now() + DAY } },
  ])));
  assertEquals(await getSubscriptionState(config, 'Production', 'OT1'), { state: null, error: 'No subscription matching OT1 from Apple' });
});

Deno.test('subscriptionEnded: expired or revoked status, or a revoked transaction', () => {
  assertEquals([1, 3, 4, null].map((s) => subscriptionEnded(s, {})), [false, false, false, false]);
  assertEquals([2, 5].map((s) => subscriptionEnded(s, {})), [true, true]);
  assertEquals(subscriptionEnded(1, { revocationDate: Date.now() - DAY }), true);
  assertEquals(subscriptionEnded(null, { revocationDate: 'soon' }), false);
});

Deno.test('getSubscriptionState: errors', async () => {
  serve(appleOn(PROD, 'subscriptions/OT1', () => new Response('nope', { status: 401 })));
  assertEquals(await getSubscriptionState(config, 'Production', 'OT1'), { state: null, error: 'nope' });
  serve(appleOn(PROD, 'subscriptions/OT1', () => json({})));
  assertEquals((await getSubscriptionState(config, 'Production', 'OT1')).error, 'No subscription matching OT1 from Apple');
  serve(appleOn(PROD, 'subscriptions/OT1', () => json({ data: [{}] })));
  assertEquals((await getSubscriptionState(config, 'Production', 'OT1')).error, 'No subscription matching OT1 from Apple');
  serve(appleOn(PROD, 'subscriptions/OT1', () => statuses([{ otid: 'OT2', tx: {} }, { otid: 'OT3', tx: {} }])));
  assertEquals((await getSubscriptionState(config, 'Production', 'OT1')).state, null);
  serve(appleOn(PROD, 'subscriptions/OT1', () => statuses([{ otid: 'OT1' }])));
  assertEquals((await getSubscriptionState(config, 'Production', 'OT1')).state, null);
  serve(appleOn(PROD, 'subscriptions/OT1', () => statuses([{ otid: 'OT1', tx: 'not-a-jws' }])));
  assertEquals((await getSubscriptionState(config, 'Production', 'OT1')).error, 'Could not read transaction from Apple');
});

Deno.test('decodeJwsPayload: payload object, or null for malformed input', () => {
  assertEquals(decodeJwsPayload(jws({ a: 1 })), { a: 1 });
  assertEquals(decodeJwsPayload(jws({ name: 'Ünïcode' }).replace(/=/g, '')), { name: 'Ünïcode' });
  assertEquals(decodeJwsPayload('a.b'), null);
  assertEquals(decodeJwsPayload('a.!!!.c'), null);
  assertEquals(decodeJwsPayload(jws(5)), null);
  assertEquals(decodeJwsPayload(jws(null)), null);
});

Deno.test('appAccountTokenMismatch: only a different, non-empty token is a mismatch', () => {
  assertEquals(appAccountTokenMismatch({}, 'u'), false);
  assertEquals(appAccountTokenMismatch({ appAccountToken: '' }, 'u'), false);
  assertEquals(appAccountTokenMismatch({ appAccountToken: 'ABC' }, 'abc'), false);
  assertEquals(appAccountTokenMismatch({ appAccountToken: 'other' }, 'abc'), true);
});
