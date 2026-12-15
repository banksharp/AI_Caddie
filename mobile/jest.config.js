// Unit tests live in tests/unit/, mirroring app/ and src/ (expo-router treats every file in
// app/ as a route, so tests can't sit next to the screens). tests/unit/structure.test.js fails
// when a source file has no test. Coverage thresholds only ever go up.
module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],
  collectCoverageFrom: ['app/**/*.js', 'src/**/*.js'],
  // CI runners are much slower than a laptop (a cold CoursePicker test took over 5 s there).
  testTimeout: 20000,
  // Mock call history resets before every test (implementations stay).
  clearMocks: true,
  coverageReporters: ['text-summary', 'text', 'lcov'],
  coverageThreshold: {
    global: { lines: 100, statements: 100, functions: 100, branches: 100 },
  },
};
