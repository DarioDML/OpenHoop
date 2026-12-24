module.exports = {
  preset: 'jest-expo',
  roots: ['<rootDir>/__tests__'],
  testRegex: '\\.test\\.tsx?$',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^\\./NativeHealthConnect$': '<rootDir>/jest/nativeHealthConnect.js',
  },
  modulePaths: ['<rootDir>/node_modules'],
  // A whole screen can take more than the default 5 s to render on a slow or busy computer.
  testTimeout: 30_000,
};
