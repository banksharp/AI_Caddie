// Guard for docs/bug-log.md "Migration script gave every migrated user the same password":
// no source file outside the test suites may set a literal password.
import { assertEquals } from 'jsr:@std/assert@1';

const ROOT = new URL('../../../', import.meta.url);
const SKIP_DIRS = new Set(['node_modules', '.git', '.expo', 'tests', 'coverage', 'dist', '.claude']);
const LITERAL_PASSWORD = /password\s*:\s*['"`][^'"`]+['"`]/i;

function* sourceFiles(dir: URL, rel = ''): Generator<string> {
  for (const e of Deno.readDirSync(dir)) {
    if (e.isDirectory && !SKIP_DIRS.has(e.name)) yield* sourceFiles(new URL(`${e.name}/`, dir), `${rel}${e.name}/`);
    else if (e.isFile && /\.(m?js|ts)$/.test(e.name)) yield `${rel}${e.name}`;
  }
}

Deno.test('no hard-coded passwords in app, server or script source', () => {
  const offenders = [...sourceFiles(ROOT)].filter((f) => LITERAL_PASSWORD.test(Deno.readTextFileSync(new URL(f, ROOT))));
  assertEquals(offenders, []);
});
