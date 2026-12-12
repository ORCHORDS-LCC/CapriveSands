import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  BoxOptions,
  GlobalSettings,
  HostPlatformInfo,
  IsolationRule,
  NetworkAccessRule,
} from './types.ts';

/**
 * Kernel-backed process isolation.
 *
 * The engine used to *detect* bubblewrap / unshare / sandbox-exec / SbieDrv and then
 * report them as the active isolation engine while spawning every child process
 * unwrapped. Detection is now wired to execution: `planIsolation()` returns the
 * command line that actually confines the child, and every directive the chosen
 * backend cannot enforce is reported instead of being implied.
 *
 * References:
 * - macOS Seatbelt (SBPL) is last-match-wins; `(allow default)` plus explicit denies
 *   is the documented way to take capabilities away without a full allow list:
 *   https://www.brig.sh/docs/brig-vs-seatbelt/ and
 *   https://importstatic.com/ai/sandbox-coding-agent-macos
 * - bubblewrap option semantics: https://manpages.debian.org/unstable/bubblewrap/bwrap.1.en.html
 */

const SBIE_START_EXE = 'C:\\Program Files\\Sandboxie-Plus\\Start.exe';
const MACOS_SANDBOX_EXEC = '/usr/bin/sandbox-exec';

export type IsolationBackendId = 'seatbelt' | 'bubblewrap' | 'sandboxie' | 'none';

export interface IsolationPlan {
  bin: string;
  args: string[];
  backend: IsolationBackendId;
  backendLabel: string;
  /** Directives this launch actually enforces. */
  enforced: string[];
  /** Directives that are stored in the box policy but not enforced by this launch. */
  notEnforced: string[];
}

export interface IsolationPlanInput {
  boxName: string;
  /** Absolute, canonical path of the box root. */
  boxRoot: string;
  sandboxHome: string;
  options: BoxOptions;
  /** The switches that are global rather than per box. */
  globalSettings?: GlobalSettings;
  bin: string;
  args: string[];
  capabilities: HostPlatformInfo['isolationCapabilities'];
}

interface ClosedTarget {
  path: string;
  isDir: boolean;
  rule: IsolationRule;
}

interface BlockedPort {
  port: number;
  protocol: 'tcp' | 'udp';
  rule: NetworkAccessRule;
}

function commandExists(bin: string): boolean {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export type IsolationCapabilityFlags = Omit<
  HostPlatformInfo['isolationCapabilities'],
  'activeEngine'
>;

export function selectBackend(capabilities: IsolationCapabilityFlags): IsolationBackendId {
  if (capabilities.windowsSbieDriver) return 'sandboxie';
  if (capabilities.linuxBubblewrap) return 'bubblewrap';
  if (capabilities.macosSandboxExec) return 'seatbelt';
  return 'none';
}

const BACKEND_LABELS: Record<IsolationBackendId, string> = {
  seatbelt: 'macOS Seatbelt (sandbox-exec)',
  bubblewrap: 'Linux Namespaces (bubblewrap)',
  sandboxie: 'Sandboxie-Plus (Start.exe)',
  none: 'Isolated Directory & Env Containment (no kernel backend available)',
};

export { BACKEND_LABELS };

/**
 * Capability probe. `activeEngine` names the backend that new processes will
 * actually be launched with; `linuxUnshare` is still reported as a host capability
 * but is never claimed as an active engine because it is not used to confine
 * children.
 *
 * A backend that is installed but cannot start (for example bubblewrap on a host
 * where unprivileged user namespaces are disabled) is reported as unavailable, so
 * the UI never claims isolation that would fail at launch time.
 */
export function detectIsolationCapabilities(): HostPlatformInfo['isolationCapabilities'] {
  const platform = process.platform;
  const linuxUnshare = platform === 'linux' && commandExists('unshare');
  const linuxBubblewrap =
    platform === 'linux' && commandExists('bwrap') && backendStarts('bwrap', BWRAP_PROBE_ARGS);
  const macosSandboxExec =
    platform === 'darwin' &&
    fs.existsSync(MACOS_SANDBOX_EXEC) &&
    backendStarts(MACOS_SANDBOX_EXEC, ['-p', '(version 1)(allow default)', 'true']);
  const windowsSbieDriver = platform === 'win32' && fs.existsSync(SBIE_START_EXE);

  const capabilities = { linuxUnshare, linuxBubblewrap, macosSandboxExec, windowsSbieDriver };
  return {
    ...capabilities,
    activeEngine: BACKEND_LABELS[selectBackend(capabilities)],
  };
}

const BWRAP_PROBE_ARGS = [
  '--die-with-parent',
  '--unshare-pid',
  '--unshare-ipc',
  '--unshare-uts',
  '--unshare-user-try',
  '--ro-bind',
  '/',
  '/',
  '--dev',
  '/dev',
  '--proc',
  '/proc',
  '--',
  'true',
];

function backendStarts(bin: string, args: string[]): boolean {
  try {
    execFileSync(bin, args, { stdio: 'ignore', timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Canonicalise a path with the kernel's view of symbolic links. Missing leaf
 * segments are appended to the canonical form of the deepest existing ancestor so
 * that `/tmp/...` on macOS (a symlink to `/private/tmp`) still matches a Seatbelt
 * `subpath` filter.
 */
function canonicalizePath(target: string): string {
  const resolved = path.resolve(target);
  const tail: string[] = [];
  let current = resolved;
  for (;;) {
    try {
      const real = fs.realpathSync.native(current);
      return tail.length > 0 ? path.join(real, ...tail.reverse()) : real;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw err;
      const parent = path.dirname(current);
      if (parent === current) return resolved;
      tail.push(path.basename(current));
      current = parent;
    }
  }
}

function expandToken(token: string): string | null {
  const home = os.homedir();
  const darwin = process.platform === 'darwin';
  switch (token.toLowerCase()) {
    case 'personal':
    case 'mydocuments':
      return path.join(home, 'Documents');
    case 'desktop':
      return path.join(home, 'Desktop');
    case 'downloads':
      return path.join(home, 'Downloads');
    case 'cookies':
      return darwin ? path.join(home, 'Library', 'Cookies') : path.join(home, '.cookies');
    case 'appdata':
      return darwin ? path.join(home, 'Library', 'Application Support') : path.join(home, '.config');
    case 'localappdata':
      return darwin ? path.join(home, 'Library', 'Application Support') : path.join(home, '.local', 'share');
    case 'temp':
    case 'tmp':
      return os.tmpdir();
    case 'userprofile':
      return home;
    default:
      return null;
  }
}

/**
 * Translate a Sandboxie path expression into an absolute host path.
 * Returns null when the expression cannot be resolved on this host.
 */
export function resolveRulePath(raw: string): string | null {
  let value = raw.trim();
  if (!value) return null;

  if (value.startsWith('~')) {
    value = path.join(os.homedir(), value.slice(1));
  } else {
    const tokenMatch = /^%([A-Za-z_]+)%(.*)$/.exec(value);
    if (tokenMatch) {
      const base = expandToken(tokenMatch[1]);
      if (!base) return null;
      value = path.join(base, tokenMatch[2]);
    }
  }

  // Only a trailing `/*` wildcard is supported; it is treated as "the whole directory".
  if (value.endsWith('/*') || value.endsWith('\\*')) {
    value = value.slice(0, -2);
  }
  if (/[*?]/.test(value)) return null;
  if (!path.isAbsolute(value)) return null;
  return canonicalizePath(value);
}

function collectClosedTargets(
  rules: IsolationRule[],
  boxRoot: string,
  notEnforced: string[]
): ClosedTarget[] {
  const targets: ClosedTarget[] = [];
  for (const rule of rules) {
    if (rule.kind !== 'ClosedFilePath') continue;
    const resolved = resolveRulePath(rule.path);
    if (!resolved) {
      notEnforced.push(`ClosedFilePath=${rule.path} (path cannot be resolved on this host)`);
      continue;
    }
    if (resolved === boxRoot || resolved.startsWith(boxRoot + path.sep)) {
      notEnforced.push(`ClosedFilePath=${rule.path} (targets the sandbox root itself)`);
      continue;
    }
    if (boxRoot === resolved || boxRoot.startsWith(resolved + path.sep)) {
      notEnforced.push(`ClosedFilePath=${rule.path} (would hide the sandbox root)`);
      continue;
    }
    let isDir = true;
    try {
      isDir = fs.statSync(resolved).isDirectory();
    } catch {
      isDir = true; // Not present yet: deny the whole subtree so it cannot be created or read.
    }
    targets.push({ path: resolved, isDir, rule });
  }
  return targets;
}

const MAX_PORTS_PER_RULE = 64;

function parsePortToken(token: string): number[] | null {
  const clean = token.trim();
  if (!clean) return [];
  if (clean === '*') return null; // "all ports"
  if (/^\d+$/.test(clean)) {
    const port = Number(clean);
    return port >= 1 && port <= 65535 ? [port] : [];
  }
  const range = /^(\d+)-(\d+)$/.exec(clean);
  if (!range) return [];
  const start = Number(range[1]);
  const end = Number(range[2]);
  if (start < 1 || end > 65535 || end < start || end - start + 1 > MAX_PORTS_PER_RULE) return [];
  const ports: number[] = [];
  for (let port = start; port <= end; port += 1) ports.push(port);
  return ports;
}

function collectBlockedPorts(rules: NetworkAccessRule[], notEnforced: string[]): BlockedPort[] {
  const blocked: BlockedPort[] = [];
  for (const rule of rules) {
    if (rule.action !== 'Block') {
      notEnforced.push(
        `NetworkAccess=${rule.program},Allow;Port=${rule.port} (allow rules cannot be scoped per program)`
      );
      continue;
    }
    if (rule.remoteAddress && rule.remoteAddress !== '*') {
      notEnforced.push(
        `NetworkAccess=${rule.program},Block;Port=${rule.port};Address=${rule.remoteAddress} (address filter not enforced)`
      );
    }
    if (rule.program && rule.program !== '*') {
      notEnforced.push(
        `NetworkAccess=${rule.program},Block;Port=${rule.port} (applied to every program in the box)`
      );
    }
    let ports: number[] | null = [];
    for (const token of rule.port.split(',')) {
      const parsed = parsePortToken(token);
      if (parsed === null) {
        ports = null;
        break;
      }
      ports.push(...parsed);
    }
    const protocols: Array<'tcp' | 'udp'> =
      rule.protocol === 'TCP' ? ['tcp'] : rule.protocol === 'UDP' ? ['udp'] : ['tcp', 'udp'];
    if (ports === null) {
      for (const protocol of protocols) blocked.push({ port: 0, protocol, rule });
      continue;
    }
    const unique = Array.from(new Set(ports)).slice(0, MAX_PORTS_PER_RULE);
    for (const port of unique) {
      for (const protocol of protocols) blocked.push({ port, protocol, rule });
    }
  }
  return blocked;
}

function sbplString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function buildSeatbeltProfile(input: {
  boxRoot: string;
  allowNetwork: boolean;
  closedTargets: ClosedTarget[];
  blockedPorts: BlockedPort[];
}): string {
  const lines = [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    `(allow file-write* (subpath ${sbplString(input.boxRoot)}))`,
    '(allow file-write* (literal "/dev/null"))',
  ];
  if (!input.allowNetwork) {
    lines.push('(deny network*)');
    // A socket inside the box is not network access: an offline box still has to
    // run a program that talks to itself over a local socket.
    lines.push(`(allow network-outbound (remote unix-socket (subpath ${sbplString(input.boxRoot)})))`);
    lines.push(`(allow network-bind (local unix-socket (subpath ${sbplString(input.boxRoot)})))`);
  } else {
    for (const blocked of input.blockedPorts) {
      if (blocked.port === 0) {
        lines.push(`(deny network-outbound (remote ${blocked.protocol}))`);
      } else {
        lines.push(
          `(deny network-outbound (remote ${blocked.protocol} ${sbplString(`*:${blocked.port}`)}))`
        );
      }
    }
  }
  // Seatbelt is last-match-wins, so explicit denies are emitted after the allows.
  for (const target of input.closedTargets) {
    const matcher = target.isDir ? 'subpath' : 'literal';
    lines.push(`(deny file-read* file-write* (${matcher} ${sbplString(target.path)}))`);
  }
  return lines.join('\n');
}

export function buildBwrapArgs(input: {
  boxRoot: string;
  sandboxHome: string;
  allowNetwork: boolean;
  closedTargets: ClosedTarget[];
  bin: string;
  args: string[];
}): string[] {
  const argv = [
    '--die-with-parent',
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--unshare-user-try',
    '--ro-bind',
    '/',
    '/',
    '--bind',
    input.boxRoot,
    input.boxRoot,
    '--dev',
    '/dev',
    '--proc',
    '/proc',
  ];
  if (!input.allowNetwork) argv.push('--unshare-net');
  for (const target of input.closedTargets) {
    if (target.isDir) {
      argv.push('--tmpfs', target.path);
    } else {
      argv.push('--ro-bind-try', '/dev/null', target.path);
    }
  }
  argv.push('--chdir', input.sandboxHome, '--', input.bin, ...input.args);
  return argv;
}

/** Box directives that are persisted and shown in the UI but have no enforcement path. */
const DECLARED_ONLY_DIRECTIVES: Array<[keyof BoxOptions, string]> = [
  ['dropAdminRights', 'DropAdminRights'],
  ['fakeAdminRights', 'FakeAdminRights'],
  ['usePrivacyMode', 'UsePrivacyMode'],
  ['blockNetworkFiles', 'BlockNetworkFiles'],
  ['promptForInternetAccess', 'PromptForInternetAccess'],
  ['proxyEnabled', 'ProxyEnabled'],
  ['dnsFilterEnabled', 'DnsFilterEnabled'],
  ['sysCallLockDown', 'SysCallLockDown'],
  ['useSecurityMode', 'UseSecurityMode'],
  ['blockScreenCapture', 'BlockScreenCapture'],
  ['openCredentials', 'OpenCredentials'],
  ['allowRawDiskRead', 'AllowRawDiskRead'],
  ['closePrintSpooler', 'ClosePrintSpooler'],
  ['immediateRecovery', 'ImmediateRecovery'],
  ['copyLimitKb', 'CopyLimitKb'],
  ['copyMode', 'CopyMode'],
  ['boxEncryption', 'BoxEncryption'],
  ['useRamDisk', 'UseRamDisk'],
  ['separateUserFolders', 'SeparateUserFolders'],
  ['forcedPrograms', 'ForceProcess'],
  ['forcedFolders', 'ForceFolder'],
  ['forceChildren', 'ForceChildren'],
  ['lingerPrograms', 'LingerProcess'],
  ['leaderPrograms', 'LeaderProcess'],
];

const WINDOWS_ONLY_RULE_KINDS = new Set([
  'OpenPipePath',
  'OpenKeyPath',
  'ClosedKeyPath',
  'OpenIpcPath',
  'ClosedIpcPath',
  'OpenClsid',
  'ClosedRT',
  'OpenWinClass',
]);

const DIRECT_ACCESS_RULE_KINDS = new Set([
  'OpenFilePath',
  'ReadFilePath',
  'WriteFilePath',
  'NormalFilePath',
]);

function describeRuleGaps(rules: IsolationRule[], enforcedClosed: Set<string>, notEnforced: string[]) {
  const seen = new Set<string>();
  for (const rule of rules) {
    if (rule.kind === 'ClosedFilePath') {
      if (!enforcedClosed.has(rule.path) && !seen.has(`closed:${rule.path}`)) {
        seen.add(`closed:${rule.path}`);
        // Already reported with a reason by collectClosedTargets when unresolvable.
      }
      if (rule.program) {
        const key = `program:${rule.kind}:${rule.program}`;
        if (!seen.has(key)) {
          seen.add(key);
          notEnforced.push(`${rule.kind} program qualifier "${rule.program}" (applied box-wide)`);
        }
      }
      continue;
    }
    const key = `kind:${rule.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (WINDOWS_ONLY_RULE_KINDS.has(rule.kind)) {
      notEnforced.push(`${rule.kind} (Windows-only rule kind)`);
    } else if (DIRECT_ACCESS_RULE_KINDS.has(rule.kind)) {
      notEnforced.push(`${rule.kind} (direct-access rule has no equivalent in this backend)`);
    }
  }
}

function describeDeclaredOnly(options: BoxOptions, notEnforced: string[]) {
  for (const [key, label] of DECLARED_ONLY_DIRECTIVES) {
    const value = options[key];
    const active = Array.isArray(value) ? value.length > 0 : Boolean(value);
    if (active) notEnforced.push(`${label} (declared only)`);
  }
}

/**
 * THE GLOBAL SWITCHES THIS BUILD DOES NOT ENFORCE.
 *
 * The box directives above are stored, shown and reported; the global switches
 * are the same kind of promise, and they were stored and shown and reported
 * nowhere - the console had no way to learn that a switch it offered was a
 * switch the engine keeps.
 */
function describeGlobalGaps(globalSettings: GlobalSettings | undefined, notEnforced: string[]) {
  if (!globalSettings) return;
  if (globalSettings.disableForcedPrograms) {
    notEnforced.push('ForcePaused (ForceProcess/ForceFolder/ForceChildren are declared only)');
  }
}

export function planIsolation(input: IsolationPlanInput): IsolationPlan {
  const { options, capabilities } = input;
  const backend = selectBackend(capabilities);
  const notEnforced: string[] = [];
  const enforced: string[] = [];
  const boxRoot = canonicalizePath(input.boxRoot);

  if (options.noSecurityIsolation || backend === 'none') {
    enforced.push(`working directory: ${input.sandboxHome}`);
    enforced.push('stripped child environment (no host secrets)');
    enforced.push('runtime executable allowlist');
    if (options.noSecurityIsolation) {
      notEnforced.push('NoSecurityIsolation=y (kernel isolation deliberately disabled)');
    } else {
      notEnforced.push('no kernel isolation backend available on this host');
    }
    describeRuleGaps(options.rules, new Set(), notEnforced);
    describeDeclaredOnly(options, notEnforced);
    describeGlobalGaps(input.globalSettings, notEnforced);
    return {
      bin: input.bin,
      args: input.args,
      backend: 'none',
      backendLabel: options.noSecurityIsolation
        ? 'None (NoSecurityIsolation=y)'
        : BACKEND_LABELS.none,
      enforced,
      notEnforced,
    };
  }

  const closedTargets = collectClosedTargets(options.rules, boxRoot, notEnforced);
  const blockedPorts = collectBlockedPorts(options.networkRules, notEnforced);
  const enforcedClosed = new Set(closedTargets.map((t) => t.rule.path));

  if (backend === 'seatbelt') {
    const profile = buildSeatbeltProfile({
      boxRoot,
      allowNetwork: options.allowNetworkAccess,
      closedTargets,
      blockedPorts,
    });
    enforced.push(`file-write confinement: ${boxRoot}`);
    enforced.push(
      options.allowNetworkAccess
        ? 'network: allowed by policy'
        : 'network: denied (Seatbelt), box-local sockets allowed'
    );
    for (const target of closedTargets) enforced.push(`ClosedFilePath: ${target.path}`);
    for (const blocked of blockedPorts) {
      enforced.push(
        `network block: ${blocked.protocol.toUpperCase()} ${blocked.port === 0 ? '*' : blocked.port}`
      );
    }
    describeRuleGaps(options.rules, enforcedClosed, notEnforced);
    describeDeclaredOnly(options, notEnforced);
    describeGlobalGaps(input.globalSettings, notEnforced);
    return {
      bin: MACOS_SANDBOX_EXEC,
      args: ['-p', profile, input.bin, ...input.args],
      backend,
      backendLabel: BACKEND_LABELS.seatbelt,
      enforced,
      notEnforced,
    };
  }

  if (backend === 'bubblewrap') {
    enforced.push(`file-write confinement: ${boxRoot}`);
    enforced.push(
      options.allowNetworkAccess
        ? 'network: allowed by policy'
        : 'network: denied (--unshare-net)'
    );
    for (const target of closedTargets) enforced.push(`ClosedFilePath: ${target.path}`);
    for (const blocked of blockedPorts) {
      notEnforced.push(
        `NetworkAccess Block ${blocked.protocol.toUpperCase()} ${blocked.port === 0 ? '*' : blocked.port} (bubblewrap cannot filter ports)`
      );
    }
    describeRuleGaps(options.rules, enforcedClosed, notEnforced);
    describeDeclaredOnly(options, notEnforced);
    describeGlobalGaps(input.globalSettings, notEnforced);
    return {
      bin: 'bwrap',
      args: buildBwrapArgs({
        boxRoot,
        sandboxHome: input.sandboxHome,
        allowNetwork: options.allowNetworkAccess,
        closedTargets,
        bin: input.bin,
        args: input.args,
      }),
      backend,
      backendLabel: BACKEND_LABELS.bubblewrap,
      enforced,
      notEnforced,
    };
  }

  // Sandboxie-Plus: the driver owns isolation; our own rule set is not visible to it.
  enforced.push(`box: ${input.boxName} (Sandboxie-Plus driver)`);
  notEnforced.push('box rules and network rules (not written to the driver configuration)');
  describeRuleGaps(options.rules, new Set(), notEnforced);
  describeDeclaredOnly(options, notEnforced);
  describeGlobalGaps(input.globalSettings, notEnforced);
  return {
    bin: SBIE_START_EXE,
    args: [`/box:${input.boxName}`, input.bin, ...input.args],
    backend,
    backendLabel: BACKEND_LABELS.sandboxie,
    enforced,
    notEnforced,
  };
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Launcher scripts must use the same confinement the engine uses, otherwise a
 * "Run in box" shortcut silently runs the program unconfined.
 */
export function buildLauncherScript(input: {
  boxName: string;
  boxRoot: string;
  sandboxHome: string;
  options: BoxOptions;
  targetOs: 'linux' | 'darwin' | 'win32';
}): { fileName: string; content: string } {
  const { boxName, options, targetOs } = input;
  const boxRoot = canonicalizePath(input.boxRoot);

  if (targetOs === 'win32') {
    return {
      fileName: `RunIn_${boxName}.bat`,
      content: `@echo off\r\nREM CapriveSands launcher for [${boxName}] (requires Sandboxie-Plus)\r\n"${SBIE_START_EXE}" /box:${boxName} %*\r\n`,
    };
  }

  if (options.noSecurityIsolation) {
    const body =
      targetOs === 'darwin'
        ? `#!/usr/bin/env bash\n# CapriveSands launcher for [${boxName}] (NoSecurityIsolation=y: no kernel sandbox)\nHOME=${shellSingleQuote(input.sandboxHome)} exec "$@"\n`
        : `[Desktop Entry]\nType=Application\nName=Run in ${boxName} (CapriveSands)\nExec=env HOME=${input.sandboxHome} SANDBOXIE_BOX=${boxName} %u\nTerminal=false\nCategories=Utility;Security;\n`;
    return {
      fileName: targetOs === 'darwin' ? `RunIn_${boxName}.command` : `caprivesands-${boxName}.desktop`,
      content: body,
    };
  }

  if (targetOs === 'darwin') {
    const notEnforced: string[] = [];
    const closedTargets = collectClosedTargets(options.rules, boxRoot, notEnforced);
    const blockedPorts = collectBlockedPorts(options.networkRules, notEnforced);
    const profile = buildSeatbeltProfile({
      boxRoot,
      allowNetwork: options.allowNetworkAccess,
      closedTargets,
      blockedPorts,
    });
    return {
      fileName: `RunIn_${boxName}.command`,
      content: `#!/usr/bin/env bash\n# CapriveSands macOS Seatbelt launcher for [${boxName}]\ntest -x ${MACOS_SANDBOX_EXEC} || { echo "sandbox-exec is required" >&2; exit 127; }\nexec ${MACOS_SANDBOX_EXEC} -p ${shellSingleQuote(profile)} "$@"\n`,
    };
  }

  const notEnforced: string[] = [];
  const closedTargets = collectClosedTargets(options.rules, boxRoot, notEnforced);
  const argv = buildBwrapArgs({
    boxRoot,
    sandboxHome: input.sandboxHome,
    allowNetwork: options.allowNetworkAccess,
    closedTargets,
    bin: '',
    args: [],
  });
  // Drop the trailing `--` and empty command; the launcher appends "$@".
  const launcherArgv = argv.slice(0, argv.indexOf('--'));
  return {
    fileName: `RunIn_${boxName}.sh`,
    content: `#!/usr/bin/env bash\n# CapriveSands bubblewrap launcher for [${boxName}]\ncommand -v bwrap >/dev/null || { echo "bubblewrap (bwrap) is required" >&2; exit 127; }\nexec bwrap ${launcherArgv.map(shellSingleQuote).join(' ')} -- "$@"\n`,
  };
}
