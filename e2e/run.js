// Builds what is missing, serves, and runs a suite.
// usage: node run.js [migration] [name filter]
//   E2E_BUILD_DIR[_CONTENT|_CONTENT2|_CODE|_SCHEMA]: use existing builds
//   E2E_ONLY: run only the tests whose name matches this
//   E2E_SOURCE_DIR: build from this tree instead of the repository
//   E2E_BASELINE_DIR: a built copy of the previous release (migration only)
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const env = require('./lib/env');
const { build, sourceHash } = require('./lib/build');
const { startServer } = require('./lib/server');

const args = process.argv.slice(2);
const isMigration = args[0] === 'migration';
const filter = (isMigration ? args[1] : args[0]) || '';
const list = folder =>
  fs
    .readdirSync(path.join(env.E2E, folder))
    .filter(
      name => name.endsWith('.test.js') && `${folder}/${name}`.includes(filter),
    )
    .map(name => path.join(folder, name));

/** Build directories by variant, at most three builds at once. */
async function builds(variants) {
  const key = sourceHash();
  const directories = {};
  const queue = [...variants];
  const worker = async () => {
    for (let variant = queue.shift(); variant; variant = queue.shift()) {
      const name =
        variant === 'v1'
          ? 'E2E_BUILD_DIR'
          : `E2E_BUILD_DIR_${variant.toUpperCase()}`;
      directories[name] = path.resolve(
        process.env[name] || (await build(variant, key)),
      );
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return directories;
}

const nodeTest = (files, childEnv) =>
  new Promise(resolve => {
    spawn(
      process.execPath,
      [
        '--test',
        '--test-concurrency=3',
        '--test-reporter=spec',
        ...(process.env.E2E_ONLY
          ? [`--test-name-pattern=${process.env.E2E_ONLY}`]
          : []),
        ...files,
      ],
      { cwd: env.E2E, stdio: 'inherit', env: childEnv },
    ).on('exit', status => resolve(status ?? 1));
  });

(async () => {
  const files = isMigration
    ? list('migration')
    : [...list('specs'), ...list('swap')];
  if (files.length === 0) throw new Error(`No test file matches "${filter}"`);
  // Only the upgrade scenarios need later deployments.
  const needsLater = files.some(file => file.startsWith('swap'));
  const childEnv = {
    ...process.env,
    ...(await builds(
      needsLater ? ['v1', 'content', 'content2', 'code', 'schema'] : ['v1'],
    )),
  };
  const servers = [];
  try {
    // Read-only scenarios share these; upgrade scenarios start their own, each on its own port.
    if (isMigration) {
      const {
        prepareBaseline,
        BASELINE_PORT,
      } = require('./migration/lib/baseline');
      childEnv.E2E_BASELINE_DIR = await prepareBaseline();
      servers.push(await startServer(childEnv.E2E_BASELINE_DIR, BASELINE_PORT));
    }
    servers.push(await startServer(childEnv.E2E_BUILD_DIR, env.MAIN_PORT));
    // The performance measurements run afterwards, alone.
    const alone = files.filter(file => file.endsWith('report.test.js'));
    const together = files.filter(file => !alone.includes(file));
    for (const group of [together, alone].filter(list => list.length)) {
      process.exitCode ||= await nodeTest(group, childEnv);
    }
  } finally {
    await Promise.all(servers.map(server => server.stop()));
  }
})().catch(error => {
  process.stderr.write(`${error.stack}\n`);
  process.exit(1);
});
