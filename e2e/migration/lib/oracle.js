// Expected markup, produced by the application as it was before the rebuild.
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { E2E, OUT } = require('../../lib/env');
const baseline = require('./baseline');

/** jobs: [{ key, now: local time, file: relative to src/data }] -> { key: html } */
function oracle(jobs) {
  const BASELINE = baseline.directory();
  const directory = path.join(OUT, 'oracle');
  fs.mkdirSync(directory, { recursive: true });
  const id = crypto
    .createHash('sha256')
    .update(JSON.stringify([BASELINE, jobs]))
    .digest('hex')
    .slice(0, 16);
  const out = path.join(directory, `${id}.json`);
  if (!fs.existsSync(out)) {
    const files = [...new Set(jobs.map(job => job.file))];
    const sources = JSON.parse(
      execFileSync(
        process.execPath,
        [path.join(E2E, 'migration/oracle/serialize.js'), BASELINE],
        {
          input: JSON.stringify(files),
          maxBuffer: 1e8,
        },
      ),
    );
    const input = path.join(directory, `${id}.input.json`);
    fs.writeFileSync(input, JSON.stringify({ sources, jobs, out }));
    execFileSync(
      process.execPath,
      [
        path.join(BASELINE, 'node_modules/jest/bin/jest.js'),
        '-c',
        path.join(E2E, 'migration/oracle/jest.config.js'),
        '--no-watchman',
      ],
      {
        stdio: 'pipe',
        env: { ...process.env, ORACLE_ROOT: BASELINE, ORACLE_INPUT: input },
      },
    );
    fs.rmSync(input);
  }
  return JSON.parse(fs.readFileSync(out));
}

module.exports = { oracle };
