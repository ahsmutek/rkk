// The public calendar API: methods, CORS and shape.
const { test } = require('node:test');
const assert = require('assert/strict');
const http = require('http');
const { BASE } = require('../lib/env');

const call = (method, headers = {}) =>
  fetch(`${BASE}/api/config`, { method, headers });

test('/api/config serves the calendar to any origin', async () => {
  const bodies = [];
  for (const method of ['GET', 'POST', 'PUT', 'HEAD']) {
    const response = await call(method, { origin: 'https://example.com' });
    assert.equal(response.status, 200, method);
    assert.equal(
      response.headers.get('access-control-allow-origin'),
      '*',
      method,
    );
    assert.match(
      response.headers.get('content-type'),
      /application\/json/,
      method,
    );
    bodies.push(await response.text());
  }
  assert.equal(bodies[3], '', 'HEAD has no body');
  assert.equal(bodies[1], bodies[0]);
  assert.equal(bodies[2], bodies[0]);
  const days = JSON.parse(bodies[0]);
  assert.ok(days.length > 1900);
  for (const day of days) assert.match(day.date, /^\d{4}-\d{2}-\d{2}$/);

  const options = await call('OPTIONS', {
    origin: 'https://example.com',
    'access-control-request-method': 'GET',
  });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get('access-control-allow-methods'), 'GET');

  const etag = (await call('GET')).headers.get('etag');
  // Not fetch(): it adds Cache-Control: no-cache to conditional requests, which forces a 200.
  const status = await new Promise((resolve, reject) => {
    http
      .get(
        `${BASE}/api/config`,
        { headers: { 'if-none-match': etag } },
        response => resolve(response.resume().statusCode),
      )
      .on('error', reject);
  });
  assert.equal(status, 304);
});
