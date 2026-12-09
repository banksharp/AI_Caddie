import { assertEquals } from 'jsr:@std/assert@1';
import { authRoute, calls, json, on, pgError, routes, serve, USER_ID } from '../helpers/fake.ts';
import { getAuthUser, getProfile, getSupabaseAdmin, getSupabaseClient, isSubscriptionActive } from '../../_shared/supabase.ts';

Deno.test('getSupabaseClient forwards the caller token; getAuthUser returns the user or null', async () => {
  serve(authRoute);
  assertEquals((await getAuthUser(getSupabaseClient('Bearer good')))?.id, USER_ID);
  assertEquals(calls[0].headers.get('apikey'), 'anon-key');
  assertEquals(await getAuthUser(getSupabaseClient('Bearer bad')), null);
});

Deno.test('getSupabaseAdmin uses the service role key', async () => {
  serve(on('GET /rest/v1/profiles', () => json([])));
  await getSupabaseAdmin().from('profiles').select('id');
  assertEquals(calls[0].headers.get('apikey'), 'service-key');
});

Deno.test('getProfile returns the row, or null on error', async () => {
  serve(routes(on('GET /rest/v1/profiles', (r) =>
    r.url.searchParams.get('id') === `eq.${USER_ID}` ? json({ id: USER_ID, clubs: {} }) : pgError('none', 'PGRST116', 406))));
  const c = getSupabaseClient('Bearer good');
  assertEquals((await getProfile(c, USER_ID))?.id, USER_ID);
  assertEquals(await getProfile(c, 'other'), null);
});

Deno.test('isSubscriptionActive compares the expiry with now', () => {
  assertEquals(isSubscriptionActive({ subscription_expires_at: null }), false);
  assertEquals(isSubscriptionActive({ subscription_expires_at: '2000-01-01T00:00:00Z' }), false);
  assertEquals(isSubscriptionActive({ subscription_expires_at: new Date(Date.now() + 60_000).toISOString() }), true);
});
