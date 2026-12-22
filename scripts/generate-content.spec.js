const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { ALL_SEASONS } = require('calendar/calendar');
const { CONTENT_SCHEMA } = require('content/types');
const { COMPONENTS, SCHEMA, SEASONS } = require('./generate-content');

const REPO = path.join(__dirname, '..');
const SCRIPT = path.join(__dirname, 'generate-content.js');

const FIXTURE = {
  'advent/sroda-1-jutrznia.mdx':
    '---\ntitle: Advent\nday: sroda\ntype: jutrznia\nweek: 1\n---\nAdvent text',
  'advent/niedziela-1-kompleta.mdx':
    '---\ntitle: Kompleta\nday: niedziela\ntype: kompleta_1\nweek: 1\n---\nText',
  'lent/sroda-1-jutrznia.mdx':
    '---\ntitle: Lent\nday: sroda\ntype: jutrznia\nweek: 1\n---\nLent text',
  'pascha/.gitignore': '',
  'custom/b-undated.mdx': '# No frontmatter',
  'custom/a-swieto.mdx':
    "---\ntitle: Święto\ntype: midday\ndate: '2023-12-25'\nrecurring: true\n---\nText",
  'readings/vol-1/late.mdx': "---\ntitle: Late\npage: '20'\n---\nText",
  'readings/vol-2/early.mdx': '---\ntitle: Early\npage: 3\n---\nText',
};

let root;

const write = (file, contents) => {
  const filePath = path.join(root, 'src/data', file);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
};

// A child process, because @mdx-js/mdx 1.x does not run inside jest's sandbox.
const run = () =>
  spawnSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' });

const generate = () => {
  const { status, stderr } = run();
  expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
};

const readJson = file =>
  JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

const readOutput = () =>
  Object.fromEntries(
    ['public/content', 'src/generated'].flatMap(directory =>
      fs
        .readdirSync(path.join(root, directory))
        .map(name => [
          `${directory}/${name}`,
          fs.readFileSync(path.join(root, directory, name), 'utf8'),
        ]),
    ),
  );

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'generate-content-'));
  Object.entries(FIXTURE).forEach(([file, contents]) => write(file, contents));
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('shares its constants with the application', () => {
  expect(SCHEMA).toBe(CONTENT_SCHEMA);
  expect(SEASONS).toEqual(ALL_SEASONS);
});

it('keeps the component list sorted and unique', () => {
  expect(COMPONENTS).toEqual([...new Set(COMPONENTS)].sort());
});

it('writes verifiable bundles and one manifest', () => {
  generate();
  const manifest = readJson('src/generated/manifest.json');
  expect(readJson('public/content/manifest.json')).toEqual(manifest);
  expect(Object.keys(manifest.bundles)).toEqual([
    'advent',
    'custom',
    'lent',
    'vol-1',
    'vol-2',
  ]);

  for (const [name, record] of Object.entries(manifest.bundles)) {
    const bytes = fs.readFileSync(path.join(root, 'public', record.url));
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    expect(record.sha256).toBe(hash);
    expect(record.url).toBe(`/content/${name}.${hash.slice(0, 16)}.json`);
    expect(record.bytes).toBe(bytes.length);
    const bundle = JSON.parse(bytes);
    expect(bundle).toMatchObject({ schema: SCHEMA, name });
    expect(Object.keys(bundle.entries)).toEqual(record.slugs);
  }
});

it('keeps different texts under the same slug', () => {
  generate();
  const { bundles } = readJson('src/generated/manifest.json');
  const entry = name =>
    readJson(`public${bundles[name].url}`).entries['sroda-1-jutrznia'];
  expect(entry('advent').title).toBe('Advent');
  expect(entry('advent').code).toContain('Advent text');
  expect(entry('lent').title).toBe('Lent');
  expect(entry('lent').code).toContain('Lent text');
});

it('lists only what the pages display', () => {
  generate();
  const common = { week: 1, season: 'advent' };
  expect(readJson('src/generated/home.json')).toEqual([
    {
      ...common,
      slug: 'niedziela-1-kompleta',
      ID: 114,
      day: 'niedziela',
      type: 'kompleta',
    },
    {
      ...common,
      slug: 'sroda-1-jutrznia',
      ID: 145,
      day: 'środa',
      type: 'jutrznia',
    },
    {
      week: 1,
      season: 'lent',
      slug: 'sroda-1-jutrznia',
      ID: 145,
      day: 'środa',
      type: 'jutrznia',
    },
  ]);
  expect(readJson('src/generated/custom.json')).toEqual([
    {
      slug: 'a-swieto',
      title: 'Święto',
      type: 'w ciągu dnia',
      date: { ISO: '2023-12-25', formatted: '25 grudnia' },
      recurring: true,
    },
    {
      slug: 'b-undated',
      title: '',
      type: 'jutrznia',
      date: null,
      recurring: false,
    },
  ]);
  expect(readJson('src/generated/readings.json')).toEqual([
    { slug: 'early', title: 'Early', page: 3 },
    { slug: 'late', title: 'Late', page: 20 },
  ]);
});

it('is deterministic and changes only the edited bundle', () => {
  generate();
  const before = readOutput();
  const old = readJson('src/generated/manifest.json');
  generate();
  expect(readOutput()).toEqual(before);

  write(
    'lent/sroda-1-jutrznia.mdx',
    FIXTURE['lent/sroda-1-jutrznia.mdx'].replace('Lent text', 'New text'),
  );
  generate();
  const updated = readJson('src/generated/manifest.json');
  expect(updated.version).not.toBe(old.version);
  expect(updated.bundles.lent.sha256).not.toBe(old.bundles.lent.sha256);
  expect({ ...updated.bundles, lent: null }).toEqual({
    ...old.bundles,
    lent: null,
  });
  expect(readOutput()).not.toHaveProperty([`public${old.bundles.lent.url}`]);
});

it.each([
  [
    'a duplicate reading',
    { 'readings/vol-2/late.mdx': '---\npage: 1\n---\nText' },
    /Duplicate slug "late": .*vol-1.*vol-2/,
  ],
  [
    'an empty document',
    { 'lent/x.mdx': '---\ntitle: X\n---\n' },
    /lent.x\.mdx/,
  ],
  ['invalid MDX', { 'lent/x.mdx': '<Open' }, /Cannot compile .*lent.x\.mdx/],
  [
    'an unknown component, even a nested one',
    { 'lent/x.mdx': '<Amen />\n\n{true && <Note><Brand /></Note>}' },
    /Unknown component in .*x\.mdx: Brand\. .*CONTENT_SCHEMA/,
  ],
  ['an unknown season', { 'summer/x.mdx': 'Text' }, /Unknown season.*summer/],
  [
    'a reading without a page',
    { 'readings/vol-1/x.mdx': 'Text' },
    /"page" in .*x\.mdx/,
  ],
])('fails on %s and keeps the previous output', (_, files, message) => {
  generate();
  const before = readOutput();
  Object.entries(files).forEach(([file, contents]) => write(file, contents));
  const { status, stderr } = run();
  expect(status).toBe(1);
  expect(stderr).toMatch(message);
  expect(readOutput()).toEqual(before);
});

it('includes every document in the repository', () => {
  fs.rmSync(path.join(root, 'src/data'), { recursive: true });
  fs.symlinkSync(path.join(REPO, 'src/data'), path.join(root, 'src/data'));
  generate();

  const { bundles } = readJson('src/generated/manifest.json');
  const generated = Object.entries(bundles).flatMap(([name, { kind, slugs }]) =>
    slugs.map(
      slug => `${kind === 'reading' ? 'readings/' : ''}${name}/${slug}`,
    ),
  );
  const sources = fs
    .readdirSync(path.join(REPO, 'src/data'), { recursive: true })
    .filter(file => file.endsWith('.mdx'))
    .map(file => file.replace(/\.mdx$/, '').normalize('NFC'));
  expect(sources.length).toBeGreaterThan(0);
  expect(generated.sort()).toEqual(sources.sort());
});
