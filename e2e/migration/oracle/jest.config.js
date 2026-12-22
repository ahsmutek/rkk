const path = require('path');

const root = process.env.ORACLE_ROOT;

module.exports = {
  rootDir: __dirname,
  testEnvironment: 'node',
  testTimeout: 120000,
  moduleDirectories: ['node_modules', path.join(root, 'node_modules')],
  modulePaths: [path.join(root, 'src')],
  transform: {
    '^.+\\.(js|jsx|ts|tsx)$': [
      path.join(root, 'node_modules/babel-jest'),
      {
        babelrc: false,
        configFile: false,
        presets: [require.resolve('next/babel', { paths: [root] })],
      },
    ],
  },
  transformIgnorePatterns: ['/node_modules/'],
};
