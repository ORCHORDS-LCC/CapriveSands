import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildBwrapArgs,
  buildSeatbeltProfile,
  planIsolation,
  resolveRulePath,
  selectBackend,
} from '../../server/isolation.ts';
import { coerceBoxOptions, validateBoxOptionsPatch } from '../../server/validation.ts';
import { buildPresetOptions } from '../../server/sandboxEngine.ts';

test('rule paths are expanded only when they can be resolved', () => {
  const home = os.homedir();
  assert.equal(resolveRulePath('~/.ssh/*'), path.join(fs.realpathSync.native(home), '.ssh'));
  assert.equal(resolveRulePath('%Personal%'), path.join(fs.realpathSync.native(home), 'Documents'));
  assert.equal(resolveRulePath('/etc/hosts'), fs.realpathSync.native('/etc/hosts'));
  assert.equal(resolveRulePath('relative/path'), null);
  assert.equal(resolveRulePath('%SystemRoot%/system32'), null);
  assert.equal(resolveRulePath('/opt/*/secret'), null);
});

test('the Seatbelt profile confines writes and denies the requested paths', () => {
  const profile = buildSeatbeltProfile({
    boxRoot: '/private/tmp/box',
    allowNetwork: false,
    closedTargets: [{ path: '/Users/me/.ssh', isDir: true, rule: {} as any }],
    blockedPorts: [],
  });
  assert.match(profile, /^\(version 1\)/);
  assert.match(profile, /\(deny file-write\*\)/);
  assert.match(profile, /\(allow file-write\* \(subpath "\/private\/tmp\/box"\)\)/);
  assert.match(profile, /\(deny network\*\)/);
  assert.match(
    profile,
    /\(allow network-outbound \(remote unix-socket \(subpath "\/private\/tmp\/box"\)\)\)/
  );
  assert.match(profile, /\(allow network-bind \(local unix-socket \(subpath "\/private\/tmp\/box"\)\)\)/);
  assert.match(profile, /\(deny file-read\* file-write\* \(subpath "\/Users\/me\/\.ssh"\)\)/);
  // Seatbelt is last-match-wins: the allow for the box root must come after the deny.
  assert.ok(profile.indexOf('(deny file-write*)') < profile.indexOf('(allow file-write* (subpath'));
});

test('port blocks are emitted per protocol and quoted', () => {
  const profile = buildSeatbeltProfile({
    boxRoot: '/private/tmp/box',
    allowNetwork: true,
    closedTargets: [],
    blockedPorts: [
      { port: 445, protocol: 'tcp', rule: {} as any },
      { port: 137, protocol: 'udp', rule: {} as any },
    ],
  });
  assert.match(profile, /\(deny network-outbound \(remote tcp "\*:445"\)\)/);
  assert.match(profile, /\(deny network-outbound \(remote udp "\*:137"\)\)/);
  assert.ok(!profile.includes('(deny network*)'));
  assert.ok(!profile.includes('unix-socket'));
});

test('the bubblewrap command line isolates the box root', () => {
  const argv = buildBwrapArgs({
    boxRoot: '/home/me/.sandboxman/boxes/Box',
    sandboxHome: '/home/me/.sandboxman/boxes/Box/home',
    allowNetwork: false,
    closedTargets: [
      { path: '/home/me/.ssh', isDir: true, rule: {} as any },
      { path: '/home/me/secret.txt', isDir: false, rule: {} as any },
    ],
    bin: 'node',
    args: ['-e', 'console.log(1)'],
  });
  assert.ok(argv.includes('--unshare-net'));
  assert.ok(argv.includes('--die-with-parent'));
  const roIndex = argv.indexOf('--ro-bind');
  assert.deepEqual(argv.slice(roIndex, roIndex + 3), ['--ro-bind', '/', '/']);
  const bindIndex = argv.indexOf('--bind');
  assert.deepEqual(argv.slice(bindIndex, bindIndex + 3), [
    '--bind',
    '/home/me/.sandboxman/boxes/Box',
    '/home/me/.sandboxman/boxes/Box',
  ]);
  assert.ok(argv.includes('--tmpfs'));
  assert.ok(argv.includes('/home/me/.ssh'));
  assert.ok(argv.includes('/dev/null'));
  assert.deepEqual(argv.slice(-4), ['--', 'node', '-e', 'console.log(1)']);
});

test('a box with NoSecurityIsolation=y is planned without a wrapper', () => {
  const options = buildPresetOptions('app-compartment', 'Workspaces');
  const plan = planIsolation({
    boxName: 'AppCompatBox',
    boxRoot: '/tmp/box',
    sandboxHome: '/tmp/box/home',
    options,
    bin: 'node',
    args: [],
    capabilities: {
      linuxUnshare: false,
      linuxBubblewrap: true,
      macosSandboxExec: false,
      windowsSbieDriver: false,
      activeEngine: 'x',
    },
  });
  assert.equal(plan.backend, 'none');
  assert.equal(plan.bin, 'node');
  assert.match(plan.backendLabel, /NoSecurityIsolation/);
});

test('an isolated plan reports what it enforces and what it cannot', () => {
  const options = buildPresetOptions('security-hardened', 'Untrusted');
  options.rules = [
    { id: 'a', kind: 'ClosedFilePath', path: '~/.ssh/*' },
    { id: 'b', kind: 'ClosedFilePath', path: 'relative/thing' },
    { id: 'c', kind: 'OpenIpcPath', path: '\\RPC Control\\lsass' },
    { id: 'd', kind: 'OpenFilePath', path: '%Downloads%/SharedExchange/*' },
  ];
  const plan = planIsolation({
    boxName: 'MalwareLab',
    boxRoot: '/tmp/box',
    sandboxHome: '/tmp/box/home',
    options,
    bin: 'node',
    args: [],
    capabilities: {
      linuxUnshare: false,
      linuxBubblewrap: false,
      macosSandboxExec: true,
      windowsSbieDriver: false,
      activeEngine: 'x',
    },
  });
  assert.equal(plan.backend, 'seatbelt');
  assert.equal(plan.bin, '/usr/bin/sandbox-exec');
  assert.ok(plan.enforced.some((e) => e.startsWith('ClosedFilePath: ')));
  assert.ok(plan.notEnforced.some((e) => e.includes('relative/thing')));
  assert.ok(plan.notEnforced.some((e) => e.includes('OpenIpcPath')));
  assert.ok(plan.notEnforced.some((e) => e.includes('OpenFilePath')));
});

test('selectBackend prefers a backend that can actually confine a child', () => {
  assert.equal(
    selectBackend({
      linuxUnshare: true,
      linuxBubblewrap: false,
      macosSandboxExec: false,
      windowsSbieDriver: false,
    }),
    'none'
  );
  assert.equal(
    selectBackend({
      linuxUnshare: true,
      linuxBubblewrap: true,
      macosSandboxExec: false,
      windowsSbieDriver: false,
    }),
    'bubblewrap'
  );
  assert.equal(
    selectBackend({
      linuxUnshare: false,
      linuxBubblewrap: false,
      macosSandboxExec: true,
      windowsSbieDriver: false,
    }),
    'seatbelt'
  );
});

test('box option patches are validated strictly', () => {
  assert.throws(() => validateBoxOptionsPatch({ nope: true }), /Unknown box option/);
  assert.throws(() => validateBoxOptionsPatch({ processLimit: '3' }), /finite number/);
  assert.throws(() => validateBoxOptionsPatch({ processLimit: -1 }), /between/);
  assert.throws(() => validateBoxOptionsPatch({ group: 'a\nb' }), /line breaks/);
  assert.throws(() => validateBoxOptionsPatch({ rules: [{ id: 'x', kind: 'Nope', path: '/' }] }), /kind/);
  assert.throws(() => validateBoxOptionsPatch({ runCommands: [null] }), /object/);
  assert.throws(() => validateBoxOptionsPatch(['array']), /object/);

  const ok = validateBoxOptionsPatch({
    processLimit: 2.4,
    group: 'Team',
    rules: [{ id: 'r', kind: 'ClosedFilePath', path: '~/.ssh/*', note: 'n' }],
  });
  assert.equal(ok.processLimit, 2);
  assert.equal(ok.group, 'Team');
  assert.equal((ok.rules ?? []).length, 1);
});

test('persisted options are repaired instead of trusted', () => {
  const defaults = buildPresetOptions('standard', 'Ungrouped');
  const repaired = coerceBoxOptions(
    {
      processLimit: 'abc',
      group: 'bad\nvalue',
      runCommands: [null],
      rules: 'not-an-array',
      hidden: 'yes',
      enabled: false,
      unknownKey: 1,
    },
    defaults
  );
  assert.equal(repaired.processLimit, defaults.processLimit);
  assert.equal(repaired.group, defaults.group);
  assert.deepEqual(repaired.runCommands, defaults.runCommands);
  assert.deepEqual(repaired.rules, defaults.rules);
  assert.equal(repaired.hidden, defaults.hidden);
  assert.equal(repaired.enabled, false);
  assert.equal((repaired as unknown as Record<string, unknown>).unknownKey, undefined);
});
