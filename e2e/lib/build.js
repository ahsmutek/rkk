// Production builds in e2e/.out, never in the repository's own .next.
// Cached by a hash of the sources and the variant.
const { execFileSync, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { SOURCE, OUT, SCHEMA } = require('./env');

const SOURCES = [
  'src',
  'public',
  'scripts',
  'package.json',
  'yarn.lock',
  'next.config.js',
  'tsconfig.json',
  'postcss.config.js',
  'tailwind.config.js',
  'babel.config.json',
  '.eslintrc.json',
  'next-env.d.ts',
];
const GENERATED = /^(src\/generated|public\/content|public\/sw\.js)/;
const MARKER = 'E2E-CHANGED-PRAYER';
const MARKER2 = 'E2E-CHANGED-AGAIN';
const NEW_LABEL = 'wróć do spisu (e2e)';

/** Changes made to a copy of the sources, for the upgrade scenarios. */
const edit = (directory, file, pattern, replacement) => {
  const target = path.join(directory, file);
  const source = fs.readFileSync(target, 'utf8');
  if (!pattern.test(source)) throw new Error(`${file}: ${pattern} not found`);
  fs.writeFileSync(target, source.replace(pattern, replacement));
};
const changePrayer = (directory, marker) =>
  fs.appendFileSync(
    path.join(directory, 'src/data/custom/benedykt-jutrznia.mdx'),
    `\n${marker}\n`,
  );

/** Later deployments, made from a copy of the sources. */
const VARIANTS = {
  v1: () => {},
  // Two content releases, one after the other.
  content: directory => changePrayer(directory, MARKER),
  content2: directory => {
    changePrayer(directory, MARKER);
    changePrayer(directory, MARKER2);
  },
  code: directory =>
    edit(
      directory,
      'src/consts/copy.ts',
      /backToList: '[^']*'/,
      `backToList: '${NEW_LABEL}'`,
    ),
  schema: directory => {
    const next = SCHEMA + 1;
    edit(
      directory,
      'src/content/types.ts',
      /CONTENT_SCHEMA = \d+/,
      `CONTENT_SCHEMA = ${next}`,
    );
    edit(
      directory,
      'scripts/generate-content.js',
      /const SCHEMA = \d+;/,
      `const SCHEMA = ${next};`,
    );
  },
};

function sourceFiles(entry) {
  const full = path.join(SOURCE, entry);
  // Specs are not part of the application, so they do not call for a rebuild.
  if (GENERATED.test(entry) || /\.spec\./.test(entry) || !fs.existsSync(full))
    return [];
  if (!fs.statSync(full).isDirectory()) return [entry];
  return fs
    .readdirSync(full)
    .sort()
    .flatMap(name => sourceFiles(`${entry}/${name}`));
}

function sourceHash() {
  const hash = crypto.createHash('sha256');
  for (const file of SOURCES.flatMap(sourceFiles)) {
    hash.update(file).update(fs.readFileSync(path.join(SOURCE, file)));
  }
  return hash.digest('hex').slice(0, 12);
}

const run = (command, args, options) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, options);
    child.on('error', reject);
    child.on('exit', code =>
      code === 0 ? resolve() : reject(new Error(`exit ${code}`)),
    );
  });

async function build(variant, key = sourceHash()) {
  const directory = path.join(OUT, 'builds', `${key}-${variant}`);
  if (fs.existsSync(path.join(directory, '.e2e-built'))) return directory;

  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  for (const entry of [...SOURCES, 'node_modules']) {
    const from = path.join(SOURCE, entry);
    // -c clones on APFS, so copying node_modules is cheap.
    if (fs.existsSync(from))
      execFileSync('cp', ['-cR', from, path.join(directory, entry)]);
  }
  // Keep ESLint from also reading the repository's configuration above us.
  const eslint = path.join(directory, '.eslintrc.json');
  if (fs.existsSync(eslint)) {
    fs.writeFileSync(
      eslint,
      JSON.stringify({ root: true, ...JSON.parse(fs.readFileSync(eslint)) }),
    );
  }
  VARIANTS[variant](directory);

  const log = fs.openSync(`${directory}.log`, 'w');
  await run('npm', ['run', 'build'], {
    cwd: directory,
    stdio: ['ignore', log, log],
  }).catch(error => {
    throw new Error(
      `Build "${variant}" failed (${error.message}); see ${directory}.log`,
    );
  });
  fs.writeFileSync(path.join(directory, '.e2e-built'), '');
  return directory;
}

module.exports = { build, sourceHash, run, MARKER, MARKER2, NEW_LABEL };
