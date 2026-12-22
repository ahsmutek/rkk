// What a page must show, read straight from a document's source: the lines that
// are on screen whatever the settings, the date or the rotation.
const fs = require('fs');
const path = require('path');
const matter = require('./frontmatter');
const { SOURCE } = require('./env');

/** Blocks whose text depends on a setting, the date or the rotation. */
const CONDITIONAL =
  /<(WeeklyRotation|ExaminationOfConscience|Intercessions|CustomIntercessions)\b[^>]*?(\/>|>[\s\S]*?<\/\1>)/g;

const plain = text =>
  text
    .replace(/&nbsp;|\u00a0/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_\\`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Headings and paragraphs outside components, <p> contents and versicles. */
function lines(source) {
  const body = matter(source)
    .content.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}|<!--[\s\S]*?-->/g, '')
    .replace(CONDITIONAL, '')
    .replace(/<\/?>/g, '');
  const found = [];

  for (const [, template] of body.matchAll(/versicles=\{\[([\s\S]*?)\]\}/g)) {
    for (const [, verse] of template.matchAll(/`([^`$]*)`/g))
      found.push(...verse.split('\n'));
  }
  for (const [, paragraph] of body.matchAll(/<p>([^<>{}]*)<\/p>/g))
    found.push(paragraph);

  // Plain markdown: drop expressions and attribute values, then every element.
  let bare = body.replace(/=\s*"[^"]*"/g, '=""').replace(/`[^`]*`/g, '');
  for (let before; before !== bare; )
    [before, bare] = [bare, bare.replace(/\{[^{}]*\}/g, '')];
  let depth = 0;
  for (const part of bare.split(/(<\/?[A-Za-z][^<>]*>)/)) {
    const tag = /^<(\/?)([A-Za-z][\w.]*)[^<>]*?(\/?)>$/.exec(part);
    if (tag) {
      if (tag[1]) depth -= 1;
      else if (!tag[3] && !/^(br|hr|img)$/.test(tag[2])) depth += 1;
    } else if (depth === 0) {
      found.push(
        ...part
          .split('\n')
          .map(line =>
            line.replace(/^\s*(#{1,6}\s|>\s?|[-+]\s|\d+\.\s)\s*/, ''),
          ),
      );
    }
  }
  return [
    ...new Set(
      found
        .map(plain)
        .filter(line => (line.match(/\p{L}/gu) || []).length >= 8),
    ),
  ];
}

const read = (file, data = path.join(SOURCE, 'src/data')) =>
  fs.readFileSync(path.join(data, file), 'utf8');

module.exports = {
  plain,
  lines,
  read,
  linesOf: file => lines(read(file)),
  titleOf: file => matter(read(file)).data.title,
};
