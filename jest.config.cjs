module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testRegex: '.spec.ts',
  testPathIgnorePatterns: [
    '/node_modules/', '<rootDir>/dist/', '<rootDir>/app/dist/', '<rootDir>/app/android/',
    // Battle-planning scratch harness: slow Monte Carlo runs, opt in with SCRATCH=1.
    ...(process.env.SCRATCH ? [] : ['<rootDir>/src/scratch/']),
  ],
  modulePathIgnorePatterns: ['<rootDir>/dist/', '<rootDir>/app/dist/', '<rootDir>/app/android/'],
  setupFilesAfterEnv: ['<rootDir>/src/extensions/simulator/jest-setup.ts'],
  globals: {
    'ts-jest': {
      packageJson: 'package.json',
    },
  },
};

