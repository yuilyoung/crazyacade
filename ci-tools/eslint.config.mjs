import globals from 'globals';

export default [
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { ecmaVersion: 'latest' },
    linterOptions: { noInlineConfig: true },
    rules: {
      'constructor-super': 'error',
      'for-direction': 'error',
      'getter-return': 'error',
      'no-async-promise-executor': 'error',
      'no-class-assign': 'error',
      'no-compare-neg-zero': 'error',
      'no-cond-assign': 'error',
      'no-const-assign': 'error',
      'no-constant-binary-expression': 'error',
      'no-control-regex': 'error',
      'no-dupe-args': 'error',
      'no-dupe-class-members': 'error',
      'no-dupe-else-if': 'error',
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-empty-character-class': 'error',
      'no-ex-assign': 'error',
      'no-fallthrough': 'error',
      'no-func-assign': 'error',
      'no-import-assign': 'error',
      'no-invalid-regexp': 'error',
      'no-loss-of-precision': 'error',
      'no-new-native-nonconstructor': 'error',
      'no-obj-calls': 'error',
      'no-self-assign': 'error',
      'no-setter-return': 'error',
      'no-sparse-arrays': 'error',
      'no-this-before-super': 'error',
      'no-undef': 'error',
      'no-unexpected-multiline': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error',
      'no-unsafe-negation': 'error',
      'no-unsafe-optional-chaining': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
    },
  },
  {
    files: ['Server/src/**/*.js', 'Server/test/**/*.js', '**/*.mjs'],
    languageOptions: { globals: globals.nodeBuiltin },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: { globals: globals.node, sourceType: 'commonjs' },
  },
  {
    files: ['Server/public/**/*.js', 'art/**/*.js', 'scripts/fixtures/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    // Both forms intentionally reject control bytes in account input.
    files: ['Server/public/account-client.js', 'Server/src/account-service.js'],
    rules: { 'no-control-regex': 'off' },
  },
  {
    // A throwing assert.fail() getter detects unwanted reads. The test supplies a document stub.
    files: ['Server/test/experience.test.js'],
    languageOptions: { globals: { document: 'readonly' } },
    rules: { 'getter-return': 'off' },
  },
  {
    // Runs page callbacks and catches a failed video check inside its own finally block.
    files: ['.agents/skills/web-game-playtest/scripts/playtest.mjs'],
    languageOptions: { globals: { document: 'readonly', window: 'readonly', getComputedStyle: 'readonly' } },
    rules: { 'no-unsafe-finally': 'off' },
  },
];
