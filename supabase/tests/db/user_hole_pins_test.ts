import { affected, assertEquals, createDb, denied, rows, USER_A, USER_B } from './db.ts';

const db = await createDb();

Deno.test('user_hole_pins: owner-only read; anon nothing', async () => {
  assertEquals((await rows(db, USER_A, 'select user_id from public.user_hole_pins')).map((r) => r.user_id), [USER_A]);
  await denied(db, 'anon', 'select * from public.user_hole_pins');
});

Deno.test('user_hole_pins: insert defaults user_id to the caller; cannot insert for others', async () => {
  const r = await rows(db, USER_A,
    'insert into public.user_hole_pins (course_id, hole_number, green_center_lat, green_center_lng) values (1, 3, 1, 1) returning user_id');
  assertEquals(r, [{ user_id: USER_A }]);
  await denied(db, USER_A,
    'insert into public.user_hole_pins (user_id, course_id, hole_number, green_center_lat, green_center_lng) values ($1, 1, 3, 1, 1)', [USER_B]);
  await denied(db, 'anon',
    'insert into public.user_hole_pins (course_id, hole_number, green_center_lat, green_center_lng) values (1, 3, 1, 1)');
});

Deno.test('user_hole_pins: upsert on the unique key, update and delete own only', async () => {
  assertEquals(await affected(db, USER_A, `insert into public.user_hole_pins (course_id, hole_number, green_center_lat, green_center_lng)
    values (1, 2, 5, 5) on conflict (user_id, course_id, loop_key, hole_number) do update set green_center_lat = excluded.green_center_lat`), 1);
  assertEquals(await affected(db, USER_A, 'update public.user_hole_pins set par = 4 where user_id = $1', [USER_B]), 0);
  assertEquals(await affected(db, USER_A, 'delete from public.user_hole_pins where user_id = $1', [USER_B]), 0);
  assertEquals(await affected(db, USER_A, 'delete from public.user_hole_pins where user_id = $1', [USER_A]), 1);
  await denied(db, USER_A, 'update public.user_hole_pins set user_id = $1', [USER_B]);
  await denied(db, USER_A, 'truncate public.user_hole_pins');
});

Deno.test('user_hole_pins: coordinates are range-checked', async () => {
  await denied(db, USER_A, 'insert into public.user_hole_pins (course_id, hole_number, green_center_lat, green_center_lng) values (1, 4, 95, 1)', [], /check constraint/);
});
