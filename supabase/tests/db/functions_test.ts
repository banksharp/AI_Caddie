import { as, assertEquals, createDb, denied, rows, USER_A } from './db.ts';

const db = await createDb();

Deno.test('search_courses_by_name: signed-in only, fuzzy and substring match, escapes LIKE wildcards', async () => {
  await denied(db, 'anon', `select * from public.search_courses_by_name('torrey')`);
  const names = async (q: string, ...rest: unknown[]) =>
    (await rows(db, USER_A, `select name from public.search_courses_by_name($1, $2, $3, $4)`, [q, rest[0] ?? null, rest[1] ?? null, rest[2] ?? null])).map((r) => r.name);
  assertEquals(await names('torrey pine'), ['Torrey Pines South']);
  assertEquals(await names('Pines', 32.9, -117.2, 5), ['Torrey Pines South']);
  assertEquals(await names('%'), []);
  assertEquals(await names('zzzz'), []);
});

Deno.test('claim_course_fetch: service_role only; one fetcher at a time; TTL, force and error cooldown', async () => {
  await denied(db, USER_A, 'select public.claim_course_fetch(1)');
  await denied(db, 'anon', 'select public.claim_course_fetch(1)');
  await as(db, 'service_role', async (tx) => {
    const claim = async (args = '1') => ((await tx.query<{ c: boolean }>(`select public.claim_course_fetch(${args}) as c`)).rows[0].c);
    assertEquals(await claim(), true); // unknown -> fetching
    assertEquals(await claim(), false); // fresh claim held
    await tx.exec(`update public.courses set fetch_started_at = now() - interval '3 minutes'`);
    assertEquals(await claim(), true); // abandoned claim
    await tx.exec(`update public.courses set hole_data_status = 'ready', geometry_fetched_at = now()`);
    assertEquals(await claim(), false); // fresh data
    assertEquals(await claim(`1, interval '180 days', true`), true); // forced
    await tx.exec(`update public.courses set hole_data_status = 'ready', geometry_fetched_at = now() - interval '200 days'`);
    assertEquals(await claim(), true); // stale data
    await tx.exec(`update public.courses set hole_data_status = 'error', fetch_started_at = now()`);
    assertEquals(await claim(), false); // error cooldown
    await tx.exec(`update public.courses set fetch_started_at = now() - interval '3 minutes'`);
    assertEquals(await claim(), true);
    assertEquals(await claim('999'), false); // no such course
  });
});

Deno.test('replace_course_holes: service_role only; replaces holes, nulls out-of-range values, records status', async () => {
  await denied(db, USER_A, `select public.replace_course_holes(1, '[]', 'ready', '[]', null)`);
  const r = await as(db, 'service_role', async (tx) => {
    await tx.query(`select public.replace_course_holes(1, $1, 'partial', $2, $3, 'note')`, [
      JSON.stringify([
        { hole_number: 1, par: 9, handicap: 0, length_yds: 2000, loop_key: null },
        { hole_number: 2, par: 4, handicap: 5, length_yds: 400, loop_key: 'A', hazards: [{ id: 'w1' }] },
        { hole_number: 2, par: 5, loop_key: 'A' }, // duplicate: ignored
        { hole_number: 40 }, // out of range: dropped
      ]),
      JSON.stringify([[1, 2]]),
      JSON.stringify([[[0, 0]]]),
    ]);
    const holes = (await tx.query('select loop_key, hole_number, par, handicap, length_yds, hazards, tees from public.course_holes order by hole_number')).rows;
    const course = (await tx.query('select hole_data_status, hole_count, unassigned_greens, boundary, fetch_error from public.courses')).rows;
    return { holes, course };
  });
  assertEquals(r.holes, [
    { loop_key: '', hole_number: 1, par: null, handicap: null, length_yds: null, hazards: [], tees: [] },
    { loop_key: 'A', hole_number: 2, par: 4, handicap: 5, length_yds: 400, hazards: [{ id: 'w1' }], tees: [] },
  ]);
  assertEquals(r.course, [{ hole_data_status: 'partial', hole_count: 2, unassigned_greens: [[1, 2]], boundary: [[[0, 0]]], fetch_error: 'note' }]);
  await denied(db, 'service_role', `select public.replace_course_holes(1, '[]', 'fetching', '[]', null)`, [], /invalid status/);
  const empty = await as(db, 'service_role', async (tx) => {
    await tx.query(`select public.replace_course_holes(1, null, 'none', null, null)`);
    return (await tx.query('select hole_count, unassigned_greens from public.courses')).rows;
  });
  assertEquals(empty, [{ hole_count: 0, unassigned_greens: [] }]);
});
