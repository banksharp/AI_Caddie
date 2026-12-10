// Fails when total coverage in an lcov file is below the thresholds.
// Thresholds only ever go up (see ~/.claude/CLAUDE.md "Tests scale with the code").
const THRESHOLDS = { lines: 100, branches: 100, functions: 100 };

const lcov = await Deno.readTextFile(Deno.args[0]);
const sum = (key: string) => [...lcov.matchAll(new RegExp(`^${key}:(\\d+)$`, 'gm'))].reduce((s, m) => s + Number(m[1]), 0);
const pct = (hit: number, found: number) => (found === 0 ? 100 : (hit / found) * 100);
const actual = {
  lines: pct(sum('LH'), sum('LF')),
  branches: pct(sum('BRH'), sum('BRF')),
  functions: pct(sum('FNH'), sum('FNF')),
};
let failed = false;
for (const [k, min] of Object.entries(THRESHOLDS)) {
  const v = actual[k as keyof typeof actual];
  const ok = v >= min;
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${k.padEnd(9)} ${v.toFixed(2)}% (threshold ${min}%)`);
}
if (failed) Deno.exit(1);
