// Paths, ports and the timezone. Required first by every other module.
const fs = require('fs');
const path = require('path');
process.env.TZ = 'Europe/Warsaw';
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

const E2E = path.resolve(__dirname, '..');
const MAIN_PORT = 4104;
// The tree under test: a frozen copy of the repository can be named instead.
const SOURCE = process.env.E2E_SOURCE_DIR || path.resolve(E2E, '..');
const types = fs.readFileSync(
  path.join(SOURCE, 'src/content/types.ts'),
  'utf8',
);

module.exports = {
  E2E,
  REPO: path.resolve(E2E, '..'),
  SOURCE,
  OUT: path.join(E2E, '.out'),
  MAIN_PORT,
  BASE: `http://localhost:${MAIN_PORT}`,
  /** The content format of the tree under test. */
  SCHEMA: Number(/CONTENT_SCHEMA = (\d+)/.exec(types)[1]),
  /** A date the calendar covers: most scenarios pretend it is this moment. */
  NOW: '2026-12-22T10:00:00',
};
