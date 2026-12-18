module.exports = {
  preset: 'jest-expo',
  rootDir: '../..',
  roots: ['<rootDir>/scripts/perf'],
  testRegex: 'mobile-bench\\.test\\.tsx$',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^\\./NativeHealthConnect$': '<rootDir>/jest/nativeHealthConnect.js',
  },
  modulePaths: ['<rootDir>/node_modules'],
};
