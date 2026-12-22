const nextJest = require('next/jest');

module.exports = nextJest({ dir: __dirname })({
  testPathIgnorePatterns: [
    '<rootDir>/.next/',
    '<rootDir>/node_modules/',
    '<rootDir>/e2e/',
  ],
  setupFilesAfterEnv: ['<rootDir>/setupTests.js'],
  modulePaths: ['<rootDir>/src/'],
});
