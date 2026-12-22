// The application's own frontmatter parser, from the tree under test.
const { createRequire } = require('module');
const path = require('path');
const { SOURCE } = require('./env');

module.exports = createRequire(path.join(SOURCE, 'package.json'))(
  'gray-matter',
);
