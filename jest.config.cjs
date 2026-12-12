module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/server/tests/**/*.test.ts'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.test.json' }]
  },
  maxWorkers: 1,
  clearMocks: true
};
