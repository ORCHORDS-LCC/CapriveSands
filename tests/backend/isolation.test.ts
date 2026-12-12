import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { runNodeScript, startTestServer, waitForProcessExit } from './harness.ts';

const srv = await startTestServer();
test.after(async () => {
  await srv.close();
});

const system = await srv.request('GET', '/api/system');
const caps = system.json.platform.isolationCapabilities as Record<string, any>;
const backendAvailable = Boolean(
  caps.windowsSbieDriver || caps.linuxBubblewrap || caps.macosSandboxExec
);
const skipReason = backendAvailable
  ? false
  : 'no kernel isolation backend available on this host';

const workDir = path.dirname(srv.dataRoot);
const BOX = 'IsoBox';

await srv.request('POST', '/api/boxes', { body: { name: BOX } });

async function setOptions(patch: Record<string, unknown>) {
  const res = await srv.request('PATCH', `/api/boxes/${BOX}/options`, { body: patch });
  assert.equal(res.status, 200, res.text);
}

function writeOutsideScript(target: string): string {
  return `const fs=require('fs');try{fs.writeFileSync(${JSON.stringify(target)},'x');console.log('WROTE_OUTSIDE');}catch(e){console.log('BLOCKED '+e.code);}`;
}

function readScript(target: string): string {
  return `const fs=require('fs');try{console.log('READ '+fs.readFileSync(${JSON.stringify(target)},'utf8').trim());}catch(e){console.log('DENIED '+e.code);}`;
}

function connectScript(port: number): string {
  return `const net=require('net');const s=net.connect({host:'127.0.0.1',port:${port},timeout:3000});s.on('connect',()=>{console.log('CONNECTED');s.destroy();});s.on('timeout',()=>{console.log('TIMEOUT');s.destroy();});s.on('error',(e)=>{console.log('FAILED '+e.code);});`;
}

test('a sandboxed process can write inside its box', { skip: skipReason }, async () => {
  await setOptions({ noSecurityIsolation: false, allowNetworkAccess: true, rules: [] });
  const { output } = await runNodeScript(
    srv,
    BOX,
    "const fs=require('fs');fs.writeFileSync('inside.txt','ok');console.log('WROTE_INSIDE');"
  );
  assert.match(output, /WROTE_INSIDE/);
});

test('a sandboxed process cannot write outside its box', { skip: skipReason }, async () => {
  await setOptions({ noSecurityIsolation: false, allowNetworkAccess: true, rules: [] });
  const marker = path.join(workDir, 'outside-marker.txt');
  fs.rmSync(marker, { force: true });
  const { output, process: proc } = await runNodeScript(srv, BOX, writeOutsideScript(marker));
  assert.match(output, /BLOCKED/, `expected a denial, got: ${output}`);
  assert.ok(!fs.existsSync(marker), 'the host file must not be created');
  assert.ok(!/no kernel backend/.test(proc.isolationBackend), proc.isolationBackend);
  assert.ok((proc.isolationEnforced ?? []).length > 0, 'enforced directives must be reported');
  assert.ok((proc.isolationNotEnforced ?? []).length > 0, 'unenforced directives must be reported');
});

test('network access follows AllowNetworkAccess', { skip: skipReason }, async () => {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as net.AddressInfo).port;
  try {
    await setOptions({ noSecurityIsolation: false, allowNetworkAccess: true, rules: [] });
    const allowed = await runNodeScript(srv, BOX, connectScript(port));
    assert.match(allowed.output, /CONNECTED/, `expected a connection, got: ${allowed.output}`);

    await setOptions({ allowNetworkAccess: false });
    const denied = await runNodeScript(srv, BOX, connectScript(port));
    assert.ok(!/CONNECTED/.test(denied.output), `network must be denied, got: ${denied.output}`);
    assert.match(denied.output, /FAILED|TIMEOUT/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('ClosedFilePath denies reads of the host path', { skip: skipReason }, async () => {
  const secret = path.join(workDir, 'host-secret.txt');
  fs.writeFileSync(secret, 'TOP-SECRET');

  await setOptions({
    noSecurityIsolation: false,
    allowNetworkAccess: true,
    rules: [{ id: 'rule_secret', kind: 'ClosedFilePath', path: secret, note: 'test' }],
  });
  const denied = await runNodeScript(srv, BOX, readScript(secret));
  assert.ok(!denied.output.includes('TOP-SECRET'), `secret content must not leak: ${denied.output}`);
  // Seatbelt raises EPERM; bubblewrap can only mask a single file, which yields an
  // empty read. Either way the secret must be unreachable.
  assert.ok(
    /DENIED/.test(denied.output) || /(^|\n)READ\s*$/.test(denied.output),
    `expected the read to be denied or emptied, got: ${denied.output}`
  );

  await setOptions({ rules: [] });
  const allowed = await runNodeScript(srv, BOX, readScript(secret));
  assert.match(allowed.output, /READ TOP-SECRET/, 'without the rule the path is readable');
});

test('NoSecurityIsolation=y really runs unconfined', { skip: skipReason }, async () => {
  await setOptions({ noSecurityIsolation: true, allowNetworkAccess: true, rules: [] });
  const marker = path.join(workDir, 'unconfined-marker.txt');
  fs.rmSync(marker, { force: true });
  const { output, process: proc } = await runNodeScript(srv, BOX, writeOutsideScript(marker));
  assert.match(output, /WROTE_OUTSIDE/, `expected an unconfined write, got: ${output}`);
  assert.ok(fs.existsSync(marker));
  assert.match(proc.isolationBackend, /NoSecurityIsolation/);
  await setOptions({ noSecurityIsolation: false });
});

test('the blocked-ssh probe records the observed outcome', async () => {
  await setOptions({ noSecurityIsolation: false, allowNetworkAccess: true, rules: [] });
  const probe = await srv.request('POST', `/api/boxes/${BOX}/probe`, {
    body: { probe: 'blocked-ssh' },
  });
  assert.equal(probe.status, 201);
  await waitForProcessExit(srv, probe.json.process.pid);

  const bundle = (await srv.request('GET', `/api/logs/bundle?boxId=${BOX}`)).json;
  const trace = bundle.traces.find((t: any) => t.operation === 'NtOpenFile');
  assert.ok(trace, 'the probe must record a file trace');
  assert.match(trace.ruleApplied, /^observed/, 'the verdict must come from the real attempt');
  const apiLog = bundle.apiLogs.find((a: any) => a.apiName === 'NtOpenFile');
  assert.ok(apiLog, 'the probe must record an API log');
  assert.match(
    apiLog.returnStatus,
    /ENOENT|EPERM|EACCES/,
    `the recorded status must be the observed errno, got: ${apiLog.returnStatus}`
  );
});

test('the network-check probe records the observed outcome', async () => {
  const probe = await srv.request('POST', `/api/boxes/${BOX}/probe`, {
    body: { probe: 'network-check' },
  });
  assert.equal(probe.status, 201);
  await waitForProcessExit(srv, probe.json.process.pid);

  const bundle = (await srv.request('GET', `/api/logs/bundle?boxId=${BOX}`)).json;
  const trace = bundle.traces.find((t: any) => t.operation === 'ConnectSocket');
  assert.ok(trace, 'the probe must record a network trace');
  assert.match(trace.ruleApplied, /observed/, 'the verdict must come from the real attempt');
});

test('launcher scripts use the same confinement as the engine', async () => {
  await setOptions({ noSecurityIsolation: false, allowNetworkAccess: true, rules: [] });
  const mac = await srv.request('GET', `/api/boxes/${BOX}/launcher?os=darwin`);
  assert.equal(mac.status, 200);
  assert.match(mac.json.content, /sandbox-exec/);
  const linux = await srv.request('GET', `/api/boxes/${BOX}/launcher?os=linux`);
  assert.equal(linux.status, 200);
  assert.match(linux.json.content, /bwrap/);
  const win = await srv.request('GET', `/api/boxes/${BOX}/launcher?os=win32`);
  assert.match(win.json.content, /Start\.exe/);
});
