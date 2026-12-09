// Guards that new code can't arrive untested:
// - every source file under functions/ has a test at tests/<same path>_test.ts
// - every function's index.ts is only the Deno.serve entrypoint (its logic lives in handler.ts)
// - every table created by a migration has a database test at supabase/tests/db/<table>_test.ts
import { assertEquals } from 'jsr:@std/assert@1';

const FUNCTIONS = new URL('../', import.meta.url);
const SUPABASE = new URL('../../', import.meta.url);
const ENTRYPOINT = "import { handler } from './handler.ts';\n\nDeno.serve(handler);\n";

function walk(dir: URL, rel = ''): string[] {
  const out: string[] = [];
  for (const e of Deno.readDirSync(dir)) {
    const path = rel + e.name;
    if (e.isDirectory) {
      if (path === 'tests') continue;
      out.push(...walk(new URL(`${e.name}/`, dir), `${path}/`));
    } else if (e.name.endsWith('.ts')) {
      out.push(path);
    }
  }
  return out.sort();
}

const exists = (url: URL) => {
  try {
    Deno.statSync(url);
    return true;
  } catch {
    return false;
  }
};

Deno.test('every function source file has a mirrored test file', () => {
  const missing = walk(FUNCTIONS)
    .filter((p) => !p.endsWith('/index.ts'))
    .filter((p) => !exists(new URL(`tests/${p.replace(/\.ts$/, '_test.ts')}`, FUNCTIONS)));
  assertEquals(missing, [], 'add a test file at functions/tests/<path>_test.ts for each of these');
});

Deno.test('index.ts files are only the entrypoint', () => {
  const notThin = walk(FUNCTIONS)
    .filter((p) => p.endsWith('/index.ts'))
    .filter((p) => Deno.readTextFileSync(new URL(p, FUNCTIONS)) !== ENTRYPOINT);
  assertEquals(notThin, [], 'move logic into handler.ts (exported `handler`) and keep index.ts as the 2-line entrypoint');
});

Deno.test('every table created in a migration has a database test', () => {
  const dir = new URL('migrations/', SUPABASE);
  const tables = new Set<string>();
  for (const e of Deno.readDirSync(dir)) {
    const sql = Deno.readTextFileSync(new URL(e.name, dir));
    for (const m of sql.matchAll(/create table (?:if not exists )?public\.(\w+)/gi)) tables.add(m[1]);
  }
  const missing = [...tables].sort().filter((t) => !exists(new URL(`tests/db/${t}_test.ts`, SUPABASE)));
  assertEquals(missing, [], 'add supabase/tests/db/<table>_test.ts with RLS/grant tests, including denied cases');
});
