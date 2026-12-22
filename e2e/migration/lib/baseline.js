// The previous release, the yardstick of the migration suite: built once from git.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { OUT, REPO } = require('../../lib/env');
const { run } = require('../../lib/build');

const COMMIT = 'ca904f9';
const BASELINE_PORT = 4112;
const BASELINE_BASE = `http://localhost:${BASELINE_PORT}`;
/** Set by run.js once prepared; may name a prebuilt copy from the start. */
const directory = () =>
  path.resolve(
    process.env.E2E_BASELINE_DIR || path.join(OUT, `baseline-${COMMIT}`),
  );

async function prepareBaseline() {
  const target = directory();
  if (
    process.env.E2E_BASELINE_DIR ||
    fs.existsSync(path.join(target, '.e2e-built'))
  )
    return target;

  fs.mkdirSync(target, { recursive: true });
  const archive = execFileSync('git', ['-C', REPO, 'archive', COMMIT], {
    maxBuffer: 1e9,
  });
  execFileSync('tar', ['-x', '-C', target], { input: archive });
  const eslint = path.join(target, '.eslintrc.json');
  fs.writeFileSync(
    eslint,
    JSON.stringify({ root: true, ...JSON.parse(fs.readFileSync(eslint)) }),
  );

  const log = fs.openSync(`${target}.log`, 'w');
  const options = { cwd: target, stdio: ['ignore', log, log] };
  try {
    // No install scripts: husky would reconfigure this repository, and the rest is not needed.
    await run(
      'npx',
      [
        '--yes',
        'yarn@1.22.22',
        'install',
        '--frozen-lockfile',
        '--ignore-scripts',
      ],
      options,
    );
    // esbuild (used to compile the texts) is the one package whose install script is needed.
    for (const installer of fs.globSync('node_modules/**/esbuild/install.js', {
      cwd: target,
    })) {
      await run('node', [path.basename(installer)], {
        ...options,
        cwd: path.join(target, path.dirname(installer)),
      });
    }
    await run('npm', ['run', 'build'], options);
  } catch (error) {
    throw new Error(
      `Preparing the previous release failed (${error.message}); see ${target}.log`,
    );
  }
  fs.writeFileSync(path.join(target, '.e2e-built'), '');
  return target;
}

module.exports = {
  prepareBaseline,
  directory,
  COMMIT,
  BASELINE_PORT,
  BASELINE_BASE,
};
