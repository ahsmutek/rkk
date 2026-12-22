// Renders texts with the OLD PrayerPage at given instants. Run by the baseline's jest.
const fs = require('fs');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('render', () => {
  const { sources, jobs, out } = JSON.parse(
    fs.readFileSync(process.env.ORACLE_INPUT),
  );
  jest.useFakeTimers({ now: new Date(jobs[0].now) });
  const Page = require('components/layout/PrayerPage').default;
  // Silences the old page, which logs on every render.
  // eslint-disable-next-line no-console
  console.warn = console.error = () => {};
  const result = {};
  for (const { key, now, file } of jobs) {
    jest.setSystemTime(new Date(now));
    result[key] = renderToStaticMarkup(
      React.createElement(Page, { prayer: { source: sources[file] } }),
    );
  }
  fs.writeFileSync(out, JSON.stringify(result));
});
