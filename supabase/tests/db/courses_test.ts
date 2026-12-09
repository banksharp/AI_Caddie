import { affected, assertEquals, createDb, denied, rows, USER_A } from './db.ts';

const db = await createDb();

Deno.test('courses: signed-in users read; anon reads nothing', async () => {
  assertEquals((await rows(db, USER_A, 'select name from public.courses')).map((r) => r.name), ['Torrey Pines South']);
  await denied(db, 'anon', 'select id from public.courses');
});

Deno.test('courses: clients cannot write; service_role can', async () => {
  await denied(db, USER_A, `insert into public.courses (name, center_lat, center_lng) values ('x', 0, 0)`);
  await denied(db, USER_A, `update public.courses set name = 'x'`);
  await denied(db, USER_A, 'delete from public.courses');
  await denied(db, USER_A, 'truncate public.courses');
  await denied(db, 'anon', `insert into public.courses (name, center_lat, center_lng) values ('x', 0, 0)`);
  assertEquals(await affected(db, 'service_role', `insert into public.courses (name, center_lat, center_lng) values ('x', 0, 0)`), 1);
});

Deno.test('courses: coordinate and status checks', async () => {
  await denied(db, 'service_role', `insert into public.courses (name, center_lat, center_lng) values ('x', 91, 0)`, [], /check constraint/);
  await denied(db, 'service_role', `update public.courses set hole_data_status = 'bogus'`, [], /check constraint/);
});
