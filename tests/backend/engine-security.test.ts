import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runNodeScript, startTestServer } from './harness.ts';

const srv = await startTestServer();
test.after(async () => {
  await srv.close();
});

const BOX = 'DefaultBox';

test('a symbolic link planted in a box cannot leak host files', async () => {
  const { output } = await runNodeScript(
    srv,
    BOX,
    "const fs=require('fs');fs.symlinkSync('/etc/passwd','leak.txt');console.log('linked');"
  );
  assert.match(output, /linked/);

  // Listing must not expose the link as a box file.
  const list = await srv.request('GET', `/api/boxes/${BOX}/files`);
  assert.equal(list.status, 200);
  assert.ok(
    !list.json.files.some((f: any) => f.relativePath.endsWith('leak.txt')),
    'symlink must not be listed as a box file'
  );

  // Preview, download, recovery and export must all refuse it.
  const preview = await srv.request(
    'GET',
    `/api/boxes/${BOX}/files/preview?path=${encodeURIComponent('home/leak.txt')}`
  );
  assert.ok(preview.status >= 400 && preview.status < 500, `preview status ${preview.status}`);
  assert.ok(!preview.text.includes('root:'), 'host file content must never be returned');

  const download = await srv.request(
    'GET',
    `/api/boxes/${BOX}/files/download?path=${encodeURIComponent('home/leak.txt')}`
  );
  assert.ok(download.status >= 400 && download.status < 500, `download status ${download.status}`);
  assert.ok(!download.text.includes('root:'));

  const recover = await srv.request('POST', `/api/boxes/${BOX}/recover`, {
    body: { relativePath: 'home/leak.txt', deleteOriginal: false },
  });
  assert.ok(recover.status >= 400 && recover.status < 500, `recover status ${recover.status}`);
  const recoveredDir = path.join(srv.dataRoot, 'recovered', BOX);
  assert.ok(
    !fs.existsSync(recoveredDir) || !fs.readdirSync(recoveredDir).includes('leak.txt'),
    'host file must not be copied into the recovery folder'
  );

  const exported = await srv.request('GET', `/api/boxes/${BOX}/export`);
  assert.equal(exported.status, 200);
  assert.ok(
    !exported.json.files.some((f: any) => f.relativePath.endsWith('leak.txt')),
    'symlink must not be exported'
  );
});

test('a broken symbolic link does not break box listings', async () => {
  await runNodeScript(
    srv,
    BOX,
    "const fs=require('fs');fs.symlinkSync('/nonexistent-target-caprivesands','broken.txt');console.log('linked');"
  );
  for (const url of ['/api/boxes', '/api/files', `/api/boxes/${BOX}/files`]) {
    const res = await srv.request('GET', url);
    assert.equal(res.status, 200, `${url} must stay available`);
  }
});

test('lexical traversal is still rejected', async () => {
  const res = await srv.request(
    'GET',
    `/api/boxes/${BOX}/files/preview?path=${encodeURIComponent('../../../../etc/passwd')}`
  );
  assert.equal(res.status, 400);
  assert.ok(!res.text.includes('root:'));
});

test('a FIFO inside a box cannot hang the preview endpoint', async () => {
  const { output } = await runNodeScript(
    srv,
    BOX,
    "const {execFileSync}=require('child_process');execFileSync('mkfifo',['fifo.txt']);console.log('fifo');"
  );
  assert.match(output, /fifo/);
  const preview = await srv.request(
    'GET',
    `/api/boxes/${BOX}/files/preview?path=${encodeURIComponent('home/fifo.txt')}`,
    { timeoutMs: 4000 }
  );
  assert.ok(preview.status >= 400 && preview.status < 500, `preview status ${preview.status}`);
});

test('malformed box options are rejected and cannot corrupt engine state', async () => {
  const bad: Array<[string, unknown]> = [
    ['null run command', { runCommands: [null] }],
    ['string process limit', { processLimit: 'abc' }],
    ['INI injection through group', { group: 'a\n[Evil]\nEnabled=y' }],
    ['unknown option', { somethingElse: true }],
    ['rule with unknown kind', { rules: [{ id: 'r', kind: 'Bogus', path: '/tmp' }] }],
    ['network rule with bad action', { networkRules: [{ id: 'n', program: '*', action: 'Maybe', port: '1', protocol: 'TCP', remoteAddress: '*' }] }],
  ];
  for (const [label, patch] of bad) {
    const res = await srv.request('PATCH', `/api/boxes/${BOX}/options`, { body: patch });
    assert.equal(res.status, 400, `${label} must be rejected (got ${res.status})`);
  }

  const good = await srv.request('PATCH', `/api/boxes/${BOX}/options`, {
    body: { processLimit: 3, group: 'Audited' },
  });
  assert.equal(good.status, 200);
  assert.equal(good.json.box.options.processLimit, 3);

  // The engine and its INI must still be healthy, and a fresh engine must start.
  assert.equal((await srv.request('GET', '/api/boxes')).status, 200);
  const ini = await srv.request('GET', '/api/ini');
  assert.equal(ini.status, 200);
  assert.ok(!ini.json.content.includes('[Evil]'), 'INI injection must be impossible');

  const { SandboxEngine } = await import('../../server/sandboxEngine.ts');
  const reloaded = new SandboxEngine();
  assert.ok(reloaded.listBoxes().length >= 4);
});

test('export reports the files it had to skip', async () => {
  const { output } = await runNodeScript(
    srv,
    BOX,
    "const fs=require('fs');fs.writeFileSync('big.bin',Buffer.alloc(300*1024,1));console.log('wrote');"
  );
  assert.match(output, /wrote/);
  const exported = await srv.request('GET', `/api/boxes/${BOX}/export`);
  assert.equal(exported.status, 200);
  assert.ok(exported.json.skippedFiles >= 1, 'oversized files must be reported as skipped');
  assert.ok(!exported.json.files.some((f: any) => f.relativePath.endsWith('big.bin')));
});
