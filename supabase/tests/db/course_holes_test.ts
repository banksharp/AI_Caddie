import { affected, as, assertEquals, createDb, denied, rows, USER_A } from './db.ts';

const db = await createDb();

Deno.test('course_holes: signed-in users read; anon reads nothing', async () => {
  assertEquals((await rows(db, USER_A, 'select hole_number from public.course_holes')).map((r) => r.hole_number), [1]);
  await denied(db, 'anon', 'select id from public.course_holes');
});

Deno.test('course_holes: clients cannot write; service_role can', async () => {
  await denied(db, USER_A, 'insert into public.course_holes (course_id, hole_number) values (1, 2)');
  await denied(db, USER_A, 'update public.course_holes set par = 5');
  await denied(db, USER_A, 'delete from public.course_holes');
  await denied(db, 'anon', 'delete from public.course_holes');
  assertEquals(await affected(db, 'service_role', 'insert into public.course_holes (course_id, hole_number) values (1, 2)'), 1);
});

Deno.test('course_holes: deleting a course removes its holes', async () => {
  const n = await as(db, 'service_role', async (tx) => {
    await tx.exec('delete from public.courses');
    return (await tx.query<{ n: number }>('select count(*)::int as n from public.course_holes')).rows[0].n;
  });
  assertEquals(n, 0);
});
