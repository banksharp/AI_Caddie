import { as, assertEquals, createDb, denied, rows, USER_A, USER_B } from './db.ts';

const db = await createDb();

Deno.test('ai_usage: clients can neither read nor write it', async () => {
  for (const who of [USER_A, 'anon']) {
    await denied(db, who, 'select * from public.ai_usage');
    await denied(db, who, `insert into public.ai_usage (user_id, day, requests) values ('${USER_A}', current_date, 0)`);
  }
  assertEquals(await rows(db, 'service_role', 'select * from public.ai_usage'), []);
});

Deno.test('consume_ai_request: service_role only', async () => {
  await denied(db, USER_A, `select public.consume_ai_request('${USER_A}', 5)`);
  await denied(db, 'anon', `select public.consume_ai_request('${USER_A}', 5)`);
});

Deno.test('consume_ai_request: allows up to the daily limit per user, then refuses; a new day starts over', async () => {
  await as(db, 'service_role', async (tx) => {
    const consume = async (user: string) =>
      (await tx.query<{ ok: boolean }>('select public.consume_ai_request($1, 2) as ok', [user])).rows[0].ok;
    assertEquals([await consume(USER_A), await consume(USER_A), await consume(USER_A)], [true, true, false]);
    assertEquals(await consume(USER_B), true);
    const used = await tx.query<{ requests: number }>('select requests from public.ai_usage where user_id = $1', [USER_A]);
    assertEquals(used.rows, [{ requests: 2 }]);
    await tx.exec(`update public.ai_usage set day = day - 1`);
    assertEquals(await consume(USER_A), true);
  });
});

Deno.test('ai_usage: rows go away with the profile', async () => {
  await as(db, 'service_role', async (tx) => {
    await tx.query('select public.consume_ai_request($1, 5)', [USER_A]);
    await tx.query('delete from public.profiles where id = $1', [USER_A]);
    assertEquals((await tx.query('select * from public.ai_usage')).rows, []);
  });
});
