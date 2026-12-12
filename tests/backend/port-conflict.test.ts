import assert from 'node:assert/strict';
import test from 'node:test';
import { startTestServer } from './harness.ts';

const srv = await startTestServer();
test.after(async () => {
  await srv.close();
});

test('a port already in use rejects instead of crashing the process', async () => {
  const { createSandmanServer } = await import('../../server.ts');
  await assert.rejects(
    () => createSandmanServer({ port: srv.port, host: '127.0.0.1' }),
    /EADDRINUSE/
  );
});
