import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isAlive, runInBox, runNodeScript, startTestServer, waitFor, waitForProcessExit } from './harness.ts';

const srv = await startTestServer();
test.after(async () => {
  await srv.close();
});

test('a process that ignores SIGTERM is force-killed', async () => {
  const { pid } = await runInBox(srv, 'DefaultBox', 'sh', [
    '-c',
    'trap "" TERM; while :; do sleep 0.1; done',
  ]);
  const res = await srv.request('POST', `/api/processes/${pid}/terminate`);
  assert.equal(res.status, 200);
  await waitFor(() => !isAlive(pid), 8000);
  assert.equal(isAlive(pid), false, 'terminate must escalate to SIGKILL');
});

test('trace logging can be switched off', async () => {
  const countTraces = async () =>
    (await srv.request('GET', '/api/logs/bundle')).json.traces.length as number;

  const off = await srv.request('PATCH', '/api/system/settings', {
    body: { enableTraceLogging: false },
  });
  assert.equal(off.status, 200);
  assert.equal(off.json.enableTraceLogging, false);

  const before = await countTraces();
  await runNodeScript(srv, 'DefaultBox', "console.log('quiet');");
  assert.equal(await countTraces(), before, 'no trace may be recorded while disabled');

  const on = await srv.request('PATCH', '/api/system/settings', {
    body: { enableTraceLogging: true },
  });
  assert.equal(on.json.enableTraceLogging, true);
  await runNodeScript(srv, 'DefaultBox', "console.log('loud');");
  assert.ok((await countTraces()) > before, 'traces must resume once re-enabled');
});

test('clearing messages for one box keeps the other boxes', async () => {
  for (const name of ['MsgBoxA', 'MsgBoxB']) {
    const created = await srv.request('POST', '/api/boxes', { body: { name } });
    assert.equal(created.status, 201);
  }
  const before = (await srv.request('GET', '/api/logs/bundle')).json.sbieMessages as any[];
  assert.ok(before.some((m) => m.boxName === 'MsgBoxA'));
  assert.ok(before.some((m) => m.boxName === 'MsgBoxB'));

  const cleared = await srv.request('DELETE', '/api/logs?kind=messages&boxId=MsgBoxA');
  assert.equal(cleared.status, 200);

  const after = (await srv.request('GET', '/api/logs/bundle')).json.sbieMessages as any[];
  assert.ok(!after.some((m) => m.boxName === 'MsgBoxA'), 'messages of the box must be cleared');
  assert.ok(after.some((m) => m.boxName === 'MsgBoxB'), 'other boxes must be untouched');
});

test('configuration reset restores global settings and removes orphaned box data', async () => {
  const patched = await srv.request('PATCH', '/api/system/settings', { body: { theme: 'light' } });
  assert.equal(patched.json.theme, 'light');

  const created = await srv.request('POST', '/api/boxes', { body: { name: 'OrphanBox' } });
  assert.equal(created.status, 201);
  await runNodeScript(srv, 'OrphanBox', "require('fs').writeFileSync('keep.txt','x');console.log('ok');");
  const snap = await srv.request('POST', '/api/boxes/OrphanBox/snapshots', {
    body: { name: 'before', description: '' },
  });
  assert.equal(snap.status, 201);

  assert.ok(fs.existsSync(path.join(srv.dataRoot, 'boxes', 'OrphanBox')));
  assert.ok(fs.existsSync(path.join(srv.dataRoot, 'snapshots', 'OrphanBox')));

  const reset = await srv.request('POST', '/api/system/reset-config');
  assert.equal(reset.status, 200);

  const system = await srv.request('GET', '/api/system');
  assert.equal(system.json.globalSettings.theme, 'dark', 'global settings must be reset too');
  const boxes = (await srv.request('GET', '/api/boxes')).json.boxes as any[];
  assert.ok(!boxes.some((b) => b.id === 'OrphanBox'));
  assert.ok(!fs.existsSync(path.join(srv.dataRoot, 'boxes', 'OrphanBox')), 'box data must be removed');
  assert.ok(
    !fs.existsSync(path.join(srv.dataRoot, 'snapshots', 'OrphanBox')),
    'snapshot data must be removed'
  );
});

test('an unreadable state file is preserved instead of being overwritten', async () => {
  const stateFile = path.join(srv.dataRoot, 'state.json');
  const original = fs.readFileSync(stateFile, 'utf-8');
  fs.writeFileSync(stateFile, '{ this is not json');

  const { SandboxEngine } = await import('../../server/sandboxEngine.ts');
  const engine = new SandboxEngine();
  assert.ok(engine.listBoxes().length >= 4);

  const backups = fs
    .readdirSync(srv.dataRoot)
    .filter((f) => f.startsWith('state.json.corrupt-'));
  assert.equal(backups.length, 1, 'the unreadable file must be kept for inspection');
  assert.equal(fs.readFileSync(path.join(srv.dataRoot, backups[0]), 'utf-8'), '{ this is not json');

  // Restore the healthy state for any later test in this file.
  fs.writeFileSync(stateFile, original);
});

test('state writes leave no temporary files behind and stay parseable', async () => {
  await srv.request('POST', '/api/boxes', { body: { name: 'AtomicBox' } });
  const entries = fs.readdirSync(srv.dataRoot);
  assert.ok(!entries.some((f) => f.endsWith('.tmp')), `temp files left: ${entries.join(', ')}`);
  const parsed = JSON.parse(fs.readFileSync(path.join(srv.dataRoot, 'state.json'), 'utf-8'));
  assert.ok(Array.isArray(parsed.boxes));
});

test('RecoveryFolder in the INI round-trips and is honoured by recovery', async () => {
  const customRoot = path.join(path.dirname(srv.dataRoot), 'custom-recovery');
  const ini = `[GlobalSettings]\nRecoveryFolder=${customRoot}\n\n[DefaultBox]\nEnabled=y\n`;
  const applied = await srv.request('PUT', '/api/ini', { body: { content: ini } });
  assert.equal(applied.status, 200);

  const system = await srv.request('GET', '/api/system');
  assert.equal(system.json.globalSettings.defaultRecoveryFolder, customRoot);

  await runNodeScript(srv, 'DefaultBox', "require('fs').writeFileSync('recover-me.txt','data');console.log('ok');");
  const recovered = await srv.request('POST', '/api/boxes/DefaultBox/recover', {
    body: { relativePath: 'home/recover-me.txt', deleteOriginal: false },
  });
  assert.equal(recovered.status, 200);
  assert.ok(
    recovered.json.recoveredTo.startsWith(customRoot),
    `recovered to ${recovered.json.recoveredTo}`
  );
  assert.ok(fs.existsSync(recovered.json.recoveredTo));
});

test('the service check reports the backend that really exists', async () => {
  const res = await srv.request('POST', '/api/system/service');
  assert.equal(res.status, 200);
  const caps = res.json.capabilities;
  const backendAvailable = caps.windowsSbieDriver || caps.linuxBubblewrap || caps.macosSandboxExec;
  assert.equal(res.json.connected, backendAvailable, 'connected must reflect a real backend');
  if (process.platform !== 'win32') {
    assert.ok(!/SbieSvc/.test(res.json.serviceName), 'no Windows service may be claimed on POSIX');
  }
});

test('box statistics reflect an emptied box immediately', async () => {
  const created = await srv.request('POST', '/api/boxes', { body: { name: 'CacheBox' } });
  assert.equal(created.status, 201);
  await runNodeScript(srv, 'CacheBox', "require('fs').writeFileSync('file.txt','x');console.log('ok');");

  const before = (await srv.request('GET', '/api/boxes')).json.boxes.find(
    (b: any) => b.id === 'CacheBox'
  );
  assert.ok(before.fileCount >= 2, `expected the box to hold its file, got ${before.fileCount}`);

  const emptied = await srv.request('POST', '/api/boxes/CacheBox/empty');
  assert.equal(emptied.status, 200);

  const after = (await srv.request('GET', '/api/boxes')).json.boxes.find(
    (b: any) => b.id === 'CacheBox'
  );
  assert.ok(
    after.fileCount < before.fileCount,
    `the listing must not serve a stale cache after emptying (${before.fileCount} -> ${after.fileCount})`
  );
});

test('AlertProcessStart emits a start notification that can be suppressed', async () => {
  const countStarts = async () =>
    ((await srv.request('GET', '/api/logs/bundle')).json.sbieMessages as any[]).filter(
      (m) => m.code === 'SBIE1300'
    ).length;

  const on = await srv.request('PATCH', '/api/system/settings', {
    body: { alertProcessStart: true, hideMessages: [] },
  });
  assert.equal(on.json.alertProcessStart, true);

  const before = await countStarts();
  await runNodeScript(srv, 'DefaultBox', "console.log('start-alert');");
  assert.ok((await countStarts()) > before, 'a start notification must be recorded');

  const suppressed = await srv.request('PATCH', '/api/system/settings', {
    body: { hideMessages: ['SBIE1300'] },
  });
  assert.deepEqual(suppressed.json.hideMessages, ['SBIE1300']);
  const beforeSuppressed = await countStarts();
  await runNodeScript(srv, 'DefaultBox', "console.log('start-alert-2');");
  assert.equal(await countStarts(), beforeSuppressed, 'HideMessage must suppress the alert');

  await srv.request('PATCH', '/api/system/settings', {
    body: { hideMessages: [], alertProcessStart: false },
  });
  const beforeOff = await countStarts();
  await runNodeScript(srv, 'DefaultBox', "console.log('start-alert-3');");
  assert.equal(await countStarts(), beforeOff, 'no alert while the switch is off');
  await srv.request('PATCH', '/api/system/settings', { body: { alertProcessStart: true } });
});

test('export and import round-trip a box with its files', async () => {
  const created = await srv.request('POST', '/api/boxes', { body: { name: 'RoundTripBox' } });
  assert.equal(created.status, 201);
  await runNodeScript(
    srv,
    'RoundTripBox',
    "require('fs').writeFileSync('artifact.txt','round-trip');console.log('ok');"
  );

  const exported = await srv.request('GET', '/api/boxes/RoundTripBox/export');
  assert.equal(exported.status, 200);
  assert.equal(exported.json.schema, 'caprivesands.box.v1');
  assert.ok(
    exported.json.files.some((f: any) => f.relativePath.endsWith('artifact.txt')),
    'the artifact must be part of the bundle'
  );

  const imported = await srv.request('POST', '/api/boxes/import', {
    body: { bundle: exported.json, targetName: 'ImportedBox' },
  });
  assert.equal(imported.status, 201, imported.text);
  const files = (await srv.request('GET', '/api/boxes/ImportedBox/files')).json.files as any[];
  const artifact = files.find((f) => f.relativePath.endsWith('artifact.txt'));
  assert.ok(artifact, 'the imported box must contain the artifact');
  const preview = await srv.request(
    'GET',
    `/api/boxes/ImportedBox/files/preview?path=${encodeURIComponent(artifact.relativePath)}`
  );
  assert.equal(preview.status, 200);
  assert.match(preview.json.preview, /round-trip/);
});

test('snapshot capture and restore bring a deleted file back', async () => {
  const created = await srv.request('POST', '/api/boxes', { body: { name: 'SnapBox' } });
  assert.equal(created.status, 201);
  await runNodeScript(
    srv,
    'SnapBox',
    "require('fs').writeFileSync('before.txt','kept');console.log('ok');"
  );

  const snap = await srv.request('POST', '/api/boxes/SnapBox/snapshots', {
    body: { name: 'with-file', description: '' },
  });
  assert.equal(snap.status, 201);

  const deleted = await srv.request(
    'DELETE',
    `/api/boxes/SnapBox/files?path=${encodeURIComponent('home/before.txt')}`
  );
  assert.equal(deleted.status, 200);

  const restored = await srv.request(
    'POST',
    `/api/boxes/SnapBox/snapshots/${snap.json.snapshot.id}/restore`
  );
  assert.equal(restored.status, 200, restored.text);

  const files = (await srv.request('GET', '/api/boxes/SnapBox/files')).json.files as any[];
  assert.ok(
    files.some((f) => f.relativePath.endsWith('before.txt')),
    'the restored snapshot must bring the file back'
  );
});

test('suspending and resuming a live process works on POSIX', async () => {
  if (process.platform === 'win32') return;
  const { pid } = await runInBox(srv, 'DefaultBox', 'sh', ['-c', 'sleep 5']);
  const suspended = await srv.request('POST', `/api/processes/${pid}/suspend`);
  assert.equal(suspended.status, 200);
  const resumed = await srv.request('POST', `/api/processes/${pid}/resume`);
  assert.equal(resumed.status, 200);
  await srv.request('POST', `/api/processes/${pid}/terminate`);
  await waitForProcessExit(srv, pid);
});
