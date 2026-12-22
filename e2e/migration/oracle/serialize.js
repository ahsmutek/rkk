// Compiles the given src/data files the way the old pages did. Runs in plain
// node with the baseline's modules. stdin: JSON [file], stdout: {file: source}
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const root = path.resolve(process.argv[2]);
const load = createRequire(path.join(root, 'package.json'));
const matter = load('gray-matter');
const { serialize } = load('next-mdx-remote/serialize');

(async () => {
  const sources = {};
  for (const file of JSON.parse(fs.readFileSync(0, 'utf8'))) {
    const { content, data } = matter(
      fs.readFileSync(path.join(root, 'src/data', file)),
    );
    sources[file] = await serialize(content, {
      mdxOptions: { remarkPlugins: [], rehypePlugins: [] },
      scope: data,
    });
  }
  process.stdout.write(JSON.stringify(sources));
})();
