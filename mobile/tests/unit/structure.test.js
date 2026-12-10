// Every source file in app/ and src/ has a test at the mirrored path under tests/unit/
// (app/(tabs)/round.js -> tests/unit/app/(tabs)/round.test.js), so new code can't arrive untested.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

function jsFiles(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) return jsFiles(rel);
    return e.name.endsWith('.js') ? [rel] : [];
  });
}

const sources = [...jsFiles('app'), ...jsFiles('src')];

it('finds the source files', () => {
  expect(sources).toContain(path.join('app', '(tabs)', 'round.js'));
  expect(sources).toContain(path.join('src', 'api.js'));
});

it.each(sources)('%s has a test file', (src) => {
  const test = path.join(ROOT, 'tests', 'unit', src.replace(/\.js$/, '.test.js'));
  expect(fs.existsSync(test)).toBe(true);
});

it('no test files are left next to the source', () => {
  const stray = sources.filter((f) => f.includes('__tests__') || /\.test\.js$/.test(f));
  expect(stray).toEqual([]);
});
