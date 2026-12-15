import { affected, assertEquals, createDb, denied, USER_A } from './db.ts';

const db = await createDb();

Deno.test('course_search_cells: no client access at all', async () => {
  for (const who of [USER_A, 'anon']) {
    await denied(db, who, 'select * from public.course_search_cells');
    await denied(db, who, `insert into public.course_search_cells (cell_key) values ('x')`);
    await denied(db, who, `update public.course_search_cells set radius_m = 1`);
    await denied(db, who, 'delete from public.course_search_cells');
  }
});

Deno.test('course_search_cells: service_role reads and writes', async () => {
  assertEquals(await affected(db, 'service_role', `insert into public.course_search_cells (cell_key) values ('x')`), 1);
});
