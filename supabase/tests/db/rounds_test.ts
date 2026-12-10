import { affected, as, assertEquals, createDb, denied, rows, USER_A, USER_B } from './db.ts';

const db = await createDb();

Deno.test('rounds: a user sees only their own rounds; anon sees none', async () => {
  assertEquals((await rows(db, USER_A, 'select id from public.rounds')).map((r) => r.id), [1]);
  assertEquals(await rows(db, 'anon', 'select id from public.rounds'), []);
});

Deno.test('rounds: insert only for yourself', async () => {
  assertEquals(await affected(db, USER_A, 'insert into public.rounds (user_id, course_name, course_id, loop_keys) values ($1, $2, 1, $3)', [USER_A, 'x', ['A']]), 1);
  await denied(db, USER_A, 'insert into public.rounds (user_id) values ($1)', [USER_B]);
  await denied(db, 'anon', 'insert into public.rounds (user_id) values ($1)', [USER_A]);
});

Deno.test("rounds: update and delete only your own", async () => {
  assertEquals(await affected(db, USER_A, 'update public.rounds set finished_at = now() where id = 1'), 1);
  assertEquals(await affected(db, USER_A, 'update public.rounds set course_name = $1 where id = 2', ['x']), 0);
  assertEquals(await affected(db, USER_A, 'delete from public.rounds where id = 2'), 0);
  assertEquals(await affected(db, USER_A, 'delete from public.rounds where id = 1'), 1);
});

Deno.test('rounds: a round cannot be moved to another user', async () => {
  await denied(db, USER_A, 'update public.rounds set user_id = $1 where id = 1', [USER_B]);
});

Deno.test('rounds: deleting a course keeps the round and clears course_id', async () => {
  const r = await as(db, 'service_role', async (tx) => {
    await tx.exec('update public.rounds set course_id = 1 where id = 1; delete from public.courses where id = 1;');
    return (await tx.query('select id, course_id from public.rounds where id = 1')).rows;
  });
  assertEquals(r, [{ id: 1, course_id: null }]);
});
