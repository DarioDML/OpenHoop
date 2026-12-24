import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const portable = {
  files: ['packages/*/src/**/*.ts'],
  ignores: ['packages/core/src/node/**', 'packages/ble-node/**'],
  rules: {
    'no-restricted-globals': ['error', 'Buffer', 'process', 'TextEncoder', 'TextDecoder', '__dirname', '__filename'],
    'no-restricted-imports': ['error', { patterns: [{ group: ['node:*', 'fs', 'path', 'crypto', 'zlib'], message: 'packages must stay bundleable by Metro; put Node-only code behind a /node subpath' }] }],
  },
};

const noAssertions = {
  files: ['packages/*/src/**/*.ts', 'apps/cli/src/**/*.ts', 'apps/mobile/src/**/*.{ts,tsx}'],
  // The first four check a whole range once and then assert the reads inside it, for speed; a SQL driver cannot know its caller's row type.
  ignores: [
    'packages/protocol/src/crc.ts',
    'packages/protocol/src/uncheckedReads.ts',
    'packages/analytics/src/spectrum.ts',
    'packages/analytics/src/hiddenLayer.ts',
    'packages/core/src/node/sqliteDriver.ts',
  ],
  rules: {
    'no-restricted-syntax': [
      'error',
      {
        selector: 'TSAsExpression:not([typeAnnotation.typeName.name="const"]), TSTypeAssertion',
        message: 'Prove the type with a guard, narrowing or a generic instead of asserting it; see guards.ts in packages/protocol and packages/analytics.',
      },
    ],
  },
};

const mobileReact = {
  files: ['apps/mobile/**/*.{ts,tsx}'],
  plugins: { 'react-hooks': reactHooks },
  rules: {
    'react-hooks/rules-of-hooks': 'error',
    'react-hooks/exhaustive-deps': 'error',
    'no-control-regex': 'off',
  },
};

const mobileCommonJs = {
  files: ['apps/mobile/**/*.js'],
  languageOptions: {
    sourceType: 'commonjs',
    globals: { require: 'readonly', module: 'writable', exports: 'writable', process: 'readonly', console: 'readonly', __dirname: 'readonly', Buffer: 'readonly' },
  },
  rules: {
    '@typescript-eslint/no-require-imports': 'off',
  },
};

const nodeScripts = {
  files: ['apps/mobile/e2e/**/*.mjs', 'scripts/**/*.mjs'],
  languageOptions: { globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly', fetch: 'readonly', Response: 'readonly', URL: 'readonly' } },
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'openhoop-data/**',
      'apps/mobile/android/**',
      'apps/mobile/ios/**',
      'apps/mobile/.expo/**',
      'apps/mobile/expo-env.d.ts',
      'apps/mobile/e2e/ios/video/film/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  portable,
  noAssertions,
  mobileReact,
  mobileCommonJs,
  nodeScripts,
);
