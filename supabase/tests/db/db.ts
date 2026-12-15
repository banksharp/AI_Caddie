// Test database: real migrations applied to PGlite (Postgres in WASM), no Docker needed.
// `as(who, fn)` runs fn inside a transaction as anon, service_role, or a signed-in user id,
// then rolls back, so every check starts from the same seeded state.
import { PGlite, type Transaction } from 'npm:@electric-sql/pglite@0.3';
import { pg_trgm } from 'npm:@electric-sql/pglite@0.3/contrib/pg_trgm';
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';

const ROOT = new URL('../../', import.meta.url);
export const USER_A = '00000000-0000-0000-0000-00000000000a';
export const USER_B = '00000000-0000-0000-0000-00000000000b';

export type Tx = Transaction;

export async function createDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { pg_trgm } });
  await db.exec(await Deno.readTextFile(new URL('tests/supabase_prelude.sql', ROOT)));
  const dir = new URL('migrations/', ROOT);
  const files = [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => n.endsWith('.sql')).sort();
  for (const f of files) await db.exec(await Deno.readTextFile(new URL(f, dir)));
  await seed(db);
  return db;
}

/** Two users, each with a round + holes and a green pin; one course with holes; one search cell. */
async function seed(db: PGlite) {
  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${USER_A}', 'a@test.dev', '{"first_name":"Ann","last_name":"A"}'),
      ('${USER_B}', 'b@test.dev', '{}');
    insert into public.rounds (id, user_id, course_name) values (1, '${USER_A}', 'A course'), (2, '${USER_B}', 'B course');
    select setval('public.rounds_id_seq', 2);
    insert into public.holes (round_id, hole_number, par, strokes) values (1, 1, 4, 5), (1, 2, 3, 3), (2, 1, 4, 4);
    insert into public.courses (osm_type, osm_id, name, center_lat, center_lng) overriding system value
      values ('way', 1, 'Torrey Pines South', 32.9, -117.25);
    insert into public.course_holes (course_id, hole_number, par) values (1, 1, 4);
    insert into public.course_search_cells (cell_key, course_ids) values ('32.9:-117.3', '{1}');
    insert into public.user_hole_pins (user_id, course_id, hole_number, green_center_lat, green_center_lng) values
      ('${USER_A}', 1, 2, 32.9, -117.25), ('${USER_B}', 1, 2, 32.91, -117.26);
  `);
}

export type Who = 'anon' | 'service_role' | string;

export async function as<T>(db: PGlite, who: Who, fn: (tx: Tx) => Promise<T>): Promise<T> {
  let result!: T;
  await db.transaction(async (tx) => {
    if (who === 'anon' || who === 'service_role') {
      await tx.exec(`set local role ${who}`);
    } else {
      await tx.exec('set local role authenticated');
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })]);
    }
    result = await fn(tx);
    await tx.rollback();
  });
  return result;
}

/** Rows visible to `who` from a query. */
export async function rows<R = Record<string, unknown>>(db: PGlite, who: Who, sql: string, params: unknown[] = []): Promise<R[]> {
  return await as(db, who, async (tx) => (await tx.query<R>(sql, params)).rows);
}

/** Number of rows a write statement changed, as `who`. */
export async function affected(db: PGlite, who: Who, sql: string, params: unknown[] = []): Promise<number> {
  return await as(db, who, async (tx) => (await tx.query(sql, params)).affectedRows ?? 0);
}

/** Asserts the statement is refused (permission denied or RLS violation). */
export async function denied(db: PGlite, who: Who, sql: string, params: unknown[] = [], pattern = /permission denied|row-level security/) {
  await assertRejects(() => as(db, who, (tx) => tx.query(sql, params)), Error, undefined).then((e) => {
    if (!pattern.test((e as Error).message)) throw new Error(`expected ${pattern}, got: ${(e as Error).message}`);
  });
}

export { assertEquals };
