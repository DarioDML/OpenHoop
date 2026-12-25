const injectedGlobals = require('./jest/injectedGlobals');

module.exports = {
  preset: 'jest-expo',
  roots: ['<rootDir>/__tests__'],
  testRegex: '\\.test\\.tsx?$',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^\\./NativeHealthConnect$': '<rootDir>/jest/nativeHealthConnect.js',
  },
  modulePaths: ['<rootDir>/node_modules'],
  setupFilesAfterEnv: ['<rootDir>/jest/equality.js'],
  sandboxInjectedGlobals: injectedGlobals,
  testSequencer: '<rootDir>/jest/sequencer.mjs',
  // A whole screen can take more than the default 5 s to render on a slow or busy computer.
  testTimeout: 30_000,
};
