import { affected, as, assertEquals, createDb, denied, rows, USER_A } from './db.ts';

const db = await createDb();
const total = async (tx: { query: (s: string) => Promise<{ rows: unknown[] }> }, id: number) =>
  ((await tx.query(`select total_score from public.rounds where id = ${id}`)).rows[0] as { total_score: number | null }).total_score;

Deno.test('holes: a user sees only holes in their own rounds; anon none', async () => {
  assertEquals((await rows(db, USER_A, 'select round_id, hole_number from public.holes order by hole_number')),
    [{ round_id: 1, hole_number: 1 }, { round_id: 1, hole_number: 2 }]);
  assertEquals(await rows(db, 'anon', 'select id from public.holes'), []);
});

Deno.test("holes: insert, update, delete only in your own rounds", async () => {
  assertEquals(await affected(db, USER_A, 'insert into public.holes (round_id, hole_number, strokes) values (1, 3, 4)'), 1);
  await denied(db, USER_A, 'insert into public.holes (round_id, hole_number, strokes) values (2, 3, 4)');
  assertEquals(await affected(db, USER_A, 'update public.holes set strokes = 9 where round_id = 2'), 0);
  assertEquals(await affected(db, USER_A, 'delete from public.holes where round_id = 2'), 0);
  assertEquals(await affected(db, USER_A, 'update public.holes set strokes = 6 where round_id = 1 and hole_number = 1'), 1);
  assertEquals(await affected(db, USER_A, 'delete from public.holes where round_id = 1 and hole_number = 2'), 1);
});

Deno.test('holes: one row per hole per round (client upserts)', async () => {
  await denied(db, USER_A, 'insert into public.holes (round_id, hole_number, strokes) values (1, 1, 4)', [], /duplicate key/);
  const n = await affected(db, USER_A,
    'insert into public.holes (round_id, hole_number, strokes) values (1, 1, 7) on conflict (round_id, hole_number) do update set strokes = excluded.strokes');
  assertEquals(n, 1);
});

Deno.test('holes: total_score follows inserts, updates, deletes and moves', async () => {
  await as(db, 'service_role', async (tx) => {
    assertEquals(await total(tx, 1), 8);
    await tx.exec('insert into public.holes (round_id, hole_number, strokes) values (1, 3, 4)');
    assertEquals(await total(tx, 1), 12);
    await tx.exec('update public.holes set strokes = 2 where round_id = 1 and hole_number = 3');
    assertEquals(await total(tx, 1), 10);
    await tx.exec('update public.holes set round_id = 2, hole_number = 9 where round_id = 1 and hole_number = 3');
    assertEquals([await total(tx, 1), await total(tx, 2)], [8, 6]);
    await tx.exec('delete from public.holes where round_id = 1');
    assertEquals(await total(tx, 1), null);
  });
});
