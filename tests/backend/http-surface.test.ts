import assert from 'node:assert/strict';
import test from 'node:test';
import { httpGet, startTestServer } from './harness.ts';

const srv = await startTestServer();
test.after(async () => {
  await srv.close();
});

test('the API binds to loopback by default', () => {
  assert.equal(srv.address().address, '127.0.0.1');
});

test('a foreign Host header is rejected (DNS rebinding)', async () => {
  const res = await srv.raw('GET', '/api/system', { Host: 'rebind.attacker.example' });
  assert.equal(res.status, 403);
  assert.match(res.json.error, /Host/);
});

test('localhost and IP-literal Host headers are accepted', async () => {
  const localhost = await srv.raw('GET', '/api/system', { Host: `localhost:${srv.port}` });
  assert.equal(localhost.status, 200);
  const ipLiteral = await srv.raw('GET', '/api/system', { Host: `127.0.0.1:${srv.port}` });
  assert.equal(ipLiteral.status, 200);
});

test('cross-site mutating requests are rejected', async () => {
  const res = await srv.request('POST', '/api/boxes', {
    body: { name: 'CrossSiteBox' },
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(res.status, 403);
  const sameOrigin = await srv.request('POST', '/api/boxes', {
    body: { name: 'SameOriginBox' },
    headers: { Origin: `http://127.0.0.1:${srv.port}` },
  });
  assert.equal(sameOrigin.status, 201);
});

test('deep links fall back to the SPA shell', async () => {
  const res = await srv.request('GET', '/some/deep/link');
  assert.equal(res.status, 200);
  assert.match(res.text, /SPA-SHELL/);
  const root = await srv.request('GET', '/');
  assert.equal(root.status, 200);
});

test('unknown API paths answer with JSON 404', async () => {
  const res = await srv.request('GET', '/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.match(String(res.headers['content-type']), /json/);
  assert.match(res.json.error, /Unknown API endpoint/);
});

test('invalid log filters are rejected instead of silently ignored', async () => {
  assert.equal((await srv.request('DELETE', '/api/logs?kind=bogus')).status, 400);
  assert.equal((await srv.request('GET', '/api/logs/bundle?decision=bogus')).status, 400);
  assert.equal((await srv.request('GET', '/api/logs/bundle?category=bogus')).status, 400);
  assert.equal((await srv.request('GET', '/api/logs/bundle?decision=blocked')).status, 200);
});

test('run arguments are bounded', async () => {
  const tooMany = await srv.request('POST', '/api/boxes/DefaultBox/run', {
    body: { command: 'echo', args: Array.from({ length: 100 }, () => 'x') },
  });
  assert.equal(tooMany.status, 400);
  const tooLong = await srv.request('POST', '/api/boxes/DefaultBox/run', {
    body: { command: 'echo', args: ['x'.repeat(5000)] },
  });
  assert.equal(tooLong.status, 400);
});

test('malformed JSON returns a JSON 400', async () => {
  const res = await srv.raw(
    'POST',
    '/api/boxes',
    { 'Content-Type': 'application/json' },
    '{not json'
  );
  assert.equal(res.status, 400);
  assert.match(String(res.headers['content-type']), /json/);
});

test('missing boxes answer 404 rather than 400', async () => {
  const res = await srv.request('GET', '/api/boxes/NoSuchBox/files');
  assert.equal(res.status, 404);
});

test('an explicit non-loopback bind is not blocked by the rebinding guard', async () => {
  const { createSandmanServer } = await import('../../server.ts');
  const exposed = await createSandmanServer({ port: 0, host: '0.0.0.0' });
  try {
    const res = await httpGet(exposed.port, '/api/system', { Host: 'app.example.com' });
    assert.equal(res.status, 200, 'a deliberately exposed server must keep working');
  } finally {
    await new Promise<void>((resolve) => exposed.server.close(() => resolve()));
  }
});

test('ALLOWED_HOSTS restricts an exposed bind', async () => {
  const { createSandmanServer } = await import('../../server.ts');
  process.env.ALLOWED_HOSTS = 'app.example.com';
  const exposed = await createSandmanServer({ port: 0, host: '0.0.0.0' });
  delete process.env.ALLOWED_HOSTS;
  try {
    assert.equal((await httpGet(exposed.port, '/api/system', { Host: 'app.example.com' })).status, 200);
    assert.equal((await httpGet(exposed.port, '/api/system', { Host: 'other.example' })).status, 403);
  } finally {
    await new Promise<void>((resolve) => exposed.server.close(() => resolve()));
  }
});

test('health of the seeded engine is intact', async () => {
  const res = await srv.request('GET', '/api/boxes');
  assert.equal(res.status, 200);
  assert.ok(res.json.boxes.length >= 4);
});
