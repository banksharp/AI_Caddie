import { affected, assertEquals, createDb, denied, rows, USER_A, USER_B } from './db.ts';

const db = await createDb();

Deno.test('profiles: signup trigger creates the profile from user metadata', async () => {
  const r = await rows(db, 'service_role', 'select id, first_name, last_name, email from public.profiles order by id');
  assertEquals(r, [
    { id: USER_A, first_name: 'Ann', last_name: 'A', email: 'a@test.dev' },
    { id: USER_B, first_name: '', last_name: '', email: 'b@test.dev' },
  ]);
});

Deno.test('profiles: a user reads only their own profile; anon reads nothing', async () => {
  assertEquals((await rows(db, USER_A, 'select id from public.profiles')).map((r) => r.id), [USER_A]);
  assertEquals(await rows(db, 'anon', 'select id from public.profiles'), []);
});

Deno.test('profiles: a user may update clubs on their own row only', async () => {
  assertEquals(await affected(db, USER_A, `update public.profiles set clubs = '{"Driver":250}' where id = $1`, [USER_A]), 1);
  assertEquals(await affected(db, USER_A, `update public.profiles set clubs = '{}' where id = $1`, [USER_B]), 0);
});

Deno.test('profiles: subscription and identity columns are not client-writable', async () => {
  for (const col of ["subscription_expires_at = '2099-01-01'", 'subscription_will_renew = true', "apple_original_transaction_id = 'x'", "email = 'x@y.z'", `id = '${USER_B}'`, "first_name = 'x'"]) {
    await denied(db, USER_A, `update public.profiles set ${col} where id = $1`, [USER_A]);
  }
});

Deno.test('profiles: clients cannot insert, delete or truncate', async () => {
  await denied(db, USER_A, `insert into public.profiles (id, first_name, last_name, email) values ($1, 'a', 'b', 'c')`, [USER_A]);
  await denied(db, USER_A, 'delete from public.profiles where id = $1', [USER_A]);
  await denied(db, USER_A, 'truncate public.profiles');
  await denied(db, 'anon', `update public.profiles set clubs = '{}'`);
});

Deno.test('profiles: one Apple subscription links to at most one account', async () => {
  await denied(db, 'service_role',
    `update public.profiles set apple_original_transaction_id = 'T1'`, [], /duplicate key/);
});

Deno.test('profiles: clubs must be a small map of club name to yards', async () => {
  const set = (clubs: unknown) => `update public.profiles set clubs = '${JSON.stringify(clubs)}' where id = '${USER_A}'`;
  const ok = async (clubs: unknown) => assertEquals(await affected(db, USER_A, set(clubs)), 1);
  const bad = (clubs: unknown) => denied(db, USER_A, set(clubs), [], /check constraint/);
  await ok({});
  await ok({ Driver: 250, 'Lob Wedge': 0, '3-Hybrid': 199.5 });
  await ok(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`Club ${i}`, 100])));
  await bad(Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`Club ${i}`, 100])));
  await bad({ ['x'.repeat(41)]: 100 });
  await bad({ Driver: '250' });
  await bad({ Driver: 501 });
  await bad({ Driver: -1 });
  await bad({ Driver: { yards: 250 } });
  await bad([250]);
  await bad('Driver');
  assertEquals(await affected(db, 'service_role', `update public.profiles set clubs = null where id = '${USER_A}'`), 1);
});
