// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'coverage/*'],
  },
  {
    // Jest globals (and Node's, for the structure test) in tests and their config.
    files: ['tests/**/*.js', 'jest.config.js'],
    languageOptions: {
      globals: {
        ...Object.fromEntries(
          ['jest', 'describe', 'it', 'test', 'expect', 'beforeEach', 'afterEach', 'beforeAll', 'afterAll'].map((g) => [g, 'readonly']),
        ),
        __dirname: 'readonly',
      },
    },
  },
]);
