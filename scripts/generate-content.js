// Compiles src/data/**/*.mdx into hashed bundles, a manifest and listing data.
// See docs/ARCHITECTURE.md. Usage: node scripts/generate-content.js [root]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const matter = require('gray-matter');
const { DateTime } = require('luxon');
const { serialize } = require('next-mdx-remote/serialize');

// Keep in step with CONTENT_SCHEMA in src/content/types.ts (the spec checks).
const SCHEMA = 1;

// Components that apps on this SCHEMA can render. An installed app silently
// drops the text of any other component, so a new name needs a new SCHEMA.
const COMPONENTS = [
  'AlleluiaCanticle',
  'Amen',
  'Antiphon',
  'Benedictus',
  'BlessingAndConcludingVersicle',
  'Canticle',
  'ComplineBlessingAndConcludingVersicle',
  'CustomIntercessions',
  'EasterSequence',
  'ExaminationOfConscience',
  'HolySpiritSequence',
  'Intercessions',
  'KyrieEleison',
  'List',
  'ListItem',
  'LordsPrayer',
  'Magnificat',
  // Used by two documents, but the app has never defined it.
  'Maranatha',
  'MiddayPassagePrayer',
  'Note',
  'NuncDimittis',
  'OpeningVersicle',
  'Or',
  'Passage',
  'PrayerForPeace',
  'PsalmSectionTitle',
  'R',
  'ReginaCaeli',
  'ResponsorialPsalm',
  'Responsory',
  'SaintFrancisPrayer',
  'SalveRegina',
  'Section',
  'Silence',
  'StyledLink',
  'SynodalPrayer',
  'V',
  'ViaCrucisResponsory',
  'ViaCrucisSong',
  'ViaLucisResponsory',
  'WeeklyRotation',
];

// Listing order. Keep in step with ALL_SEASONS in src/calendar/calendar.ts
// (the spec checks).
const SEASONS = [
  'ordinary',
  'advent',
  'christmas',
  'lent',
  'pascha',
  'easter',
  'pentecost',
];

const PRAYER_TYPES = {
  biogram: { name: 'biogram', order: 1 },
  wprowadzenie: { name: 'wprowadzenie', order: 1 },
  liturgia: { name: 'obrzędy liturgii', order: 2 },
  modlitwy: { name: 'modlitwy', order: 2 },
  wigilia: { name: 'wigilia', order: 3 },
  kompleta_1: { name: 'kompleta', order: 4 },
  jutrznia: { name: 'jutrznia', order: 5 },
  midday: { name: 'w ciągu dnia', order: 7 },
  nieszpory: { name: 'nieszpory', order: 9 },
  kompleta: { name: 'kompleta', order: 10 },
  kompleta_2: { name: 'kompleta', order: 10 },
};

const DAYS = {
  niedziela: { name: 'niedziela', order: 1 },
  poniedzialek: { name: 'poniedziałek', order: 2 },
  wtorek: { name: 'wtorek', order: 3 },
  sroda: { name: 'środa', order: 4 },
  czwartek: { name: 'czwartek', order: 5 },
  piatek: { name: 'piątek', order: 6 },
  sobota: { name: 'sobota', order: 7 },
};

const MDX_FILE = /\.mdx?$/;

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

// Code-unit order: the same on every machine, unlike localeCompare.
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const sortKeys = object =>
  Object.fromEntries(Object.entries(object).sort(([a], [b]) => compare(a, b)));

const readDir = directory =>
  fs
    .readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => compare(a.name.normalize('NFC'), b.name.normalize('NFC')));

const listMdxFiles = directory =>
  readDir(directory).flatMap(entry => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listMdxFiles(entryPath);
    return MDX_FILE.test(entry.name) ? [entryPath] : [];
  });

function discoverBundles(dataPath) {
  const directories = readDir(dataPath)
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name);
  const unknown = directories.filter(
    name => ![...SEASONS, 'custom', 'readings'].includes(name),
  );
  if (unknown.length > 0) {
    throw new Error(
      `Unknown season directory in src/data: ${unknown.join(', ')}. ` +
        'Add it to ALL_SEASONS in src/calendar/calendar.ts and to SEASONS in ' +
        'scripts/generate-content.js.',
    );
  }

  const readingsPath = path.join(dataPath, 'readings');
  const volumes = directories.includes('readings')
    ? readDir(readingsPath).filter(
        entry => entry.isDirectory() && entry.name.startsWith('vol-'),
      )
    : [];

  return [
    ...SEASONS.filter(season => directories.includes(season)).map(name => ({
      kind: 'season',
      name,
      directory: path.join(dataPath, name),
    })),
    ...(directories.includes('custom')
      ? [
          {
            kind: 'custom',
            name: 'custom',
            directory: path.join(dataPath, 'custom'),
          },
        ]
      : []),
    ...volumes.map(({ name }) => ({
      kind: 'reading',
      name,
      directory: path.join(readingsPath, name),
    })),
  ];
}

async function compileDocument(filePath, root) {
  const file = path.relative(root, filePath);
  try {
    const { content, data } = matter(fs.readFileSync(filePath, 'utf8'));
    if (content.trim() === '') throw new Error('the document is empty');
    const { compiledSource } = await serialize(content, {
      mdxOptions: { remarkPlugins: [], rehypePlugins: [] },
      scope: data,
    });
    const slug = path.basename(filePath).replace(MDX_FILE, '').normalize('NFC');
    return { slug, file, data, code: compiledSource };
  } catch (error) {
    throw new Error(`Cannot compile ${file}: ${error.message}`);
  }
}

// MDX declares each component a document uses as `Name = makeShortcode("Name")`.
function assertKnownComponents({ file, code }) {
  const names = [...code.matchAll(/\bmakeShortcode\("([^"]+)"\)/g)].map(
    ([, name]) => name,
  );
  const unknown = names.filter(name => !COMPONENTS.includes(name));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown component in ${file}: ${unknown.join(', ')}. If it is not a ` +
        'typo: add the component to the app, add its name to COMPONENTS in ' +
        'scripts/generate-content.js, and bump both SCHEMA there and ' +
        'CONTENT_SCHEMA in src/content/types.ts.',
    );
  }
}

function assertUniqueSlugs(documents) {
  const seen = new Map();
  for (const { slug, file } of documents) {
    if (seen.has(slug)) {
      throw new Error(
        `Duplicate slug "${slug}": ${seen.get(slug)} and ${file}`,
      );
    }
    seen.set(slug, file);
  }
}

// JSON would silently turn NaN into null.
function assertNumber(value, field, file) {
  if (!Number.isFinite(value)) {
    throw new Error(`Missing or invalid "${field}" in ${file}`);
  }
  return value;
}

function formatDate(isoDate) {
  const date = DateTime.fromISO(isoDate);
  return date.isValid
    ? date.setLocale('pl').toLocaleString({ day: 'numeric', month: 'long' })
    : null;
}

function getPrayerData({ data }) {
  const type = PRAYER_TYPES[data.type] ?? PRAYER_TYPES.jutrznia;
  const day = DAYS[data.day] ?? DAYS.poniedzialek;
  // Undated custom prayers have no week, so their ID is NaN. NaN ties with
  // everything, which makes the listing depend on the input (filename) order.
  const ID = data.date
    ? Number(`${data.date.substring(4).replace(/-/g, '')}${type.order}`)
    : Number(`${data.week}${day.order}${type.order}`);
  return { ID, day: day.name, type: type.name };
}

const listSeason = ({ name, documents }) =>
  documents
    .map(document => {
      const { ID, day, type } = getPrayerData(document);
      return {
        slug: document.slug,
        ID: assertNumber(ID, 'week', document.file),
        day,
        week: document.data.week,
        type,
        season: name,
      };
    })
    .sort((a, b) => a.ID - b.ID);

const listCustom = ({ documents }) =>
  documents
    .map(document => ({ document, ...getPrayerData(document) }))
    .sort((a, b) => a.ID - b.ID)
    .map(({ document: { slug, data }, type }) => ({
      slug,
      title: data.title ?? '',
      type,
      date: data.date
        ? { ISO: data.date, formatted: formatDate(data.date) }
        : null,
      recurring: data.recurring ?? false,
    }));

const listReadings = documents =>
  documents
    .map(({ slug, data, file }) => ({
      slug,
      title: data.title ?? '',
      page: assertNumber(Number(data.page), 'page', file),
    }))
    .sort((a, b) => a.page - b.page);

function buildBundle({ kind, name, documents }) {
  const entries = sortKeys(
    Object.fromEntries(
      documents.map(({ slug, data, code }) => [
        slug,
        { title: data.title ?? '', code },
      ]),
    ),
  );
  const json = JSON.stringify({ schema: SCHEMA, name, entries });
  const hash = sha256(json);
  const fileName = `${name}.${hash.slice(0, 16)}.json`;
  return {
    name,
    fileName,
    json,
    record: {
      kind,
      url: `/content/${fileName}`,
      sha256: hash,
      bytes: Buffer.byteLength(json),
      slugs: Object.keys(entries),
    },
  };
}

function buildManifest(bundles) {
  const records = sortKeys(
    Object.fromEntries(bundles.map(({ name, record }) => [name, record])),
  );
  const hashes = Object.entries(records).map(
    ([name, record]) => `${name}:${record.sha256}\n`,
  );
  return { schema: SCHEMA, version: sha256(hashes.join('')), bundles: records };
}

// The directory holds generated files only, so anything else in it is stale.
// Unchanged files are left alone to keep `next dev` from rebuilding.
function syncDirectory(directory, files) {
  fs.mkdirSync(directory, { recursive: true });
  for (const [name, contents] of Object.entries(files)) {
    const filePath = path.join(directory, name);
    const isCurrent =
      fs.existsSync(filePath) && fs.readFileSync(filePath, 'utf8') === contents;
    if (!isCurrent) fs.writeFileSync(filePath, contents);
  }
  for (const name of fs.readdirSync(directory)) {
    if (!Object.hasOwn(files, name)) {
      fs.rmSync(path.join(directory, name), { recursive: true });
    }
  }
}

async function generateContent(root) {
  const groups = [];
  for (const bundle of discoverBundles(path.join(root, 'src/data'))) {
    const documents = [];
    for (const filePath of listMdxFiles(bundle.directory)) {
      documents.push(await compileDocument(filePath, root));
    }
    documents.forEach(assertKnownComponents);
    assertUniqueSlugs(documents);
    // A season without prayers (pascha) simply has no bundle.
    if (documents.length > 0) groups.push({ ...bundle, documents });
  }

  const ofKind = kind => groups.filter(group => group.kind === kind);
  const readings = ofKind('reading').flatMap(({ documents }) => documents);
  assertUniqueSlugs(readings);

  const bundles = groups.map(buildBundle);
  const manifest = JSON.stringify(buildManifest(bundles));
  const generated = {
    'manifest.json': manifest,
    'home.json': JSON.stringify(ofKind('season').flatMap(listSeason)),
    'custom.json': JSON.stringify(ofKind('custom').flatMap(listCustom)),
    'readings.json': JSON.stringify(listReadings(readings)),
  };

  // Nothing is written until everything has compiled.
  syncDirectory(path.join(root, 'public/content'), {
    ...Object.fromEntries(
      bundles.map(({ fileName, json }) => [fileName, json]),
    ),
    'manifest.json': manifest,
  });
  syncDirectory(path.join(root, 'src/generated'), generated);

  return {
    documents: groups.reduce((sum, group) => sum + group.documents.length, 0),
    bundles: bundles.length,
  };
}

module.exports = { COMPONENTS, SCHEMA, SEASONS };

if (require.main === module) {
  generateContent(path.resolve(process.argv[2] ?? path.join(__dirname, '..')))
    .then(({ documents, bundles }) => {
      process.stdout.write(
        `Generated ${bundles} content bundles from ${documents} documents.\n`,
      );
    })
    .catch(error => {
      process.stderr.write(`Content generation failed. ${error.message}\n`);
      process.exitCode = 1;
    });
}
