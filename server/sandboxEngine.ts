import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildLauncherScript,
  detectIsolationCapabilities,
  planIsolation,
  selectBackend,
  BACKEND_LABELS,
} from './isolation.ts';
import { coerceBoxOptions, validateBoxOptionsPatch } from './validation.ts';
import type {
  ApiLogEntry,
  BoxOptions,
  BoxPreset,
  CompatibilityTemplateInfo,
  CopyMigrationMode,
  CustomRunCommand,
  DiagnosticBundle,
  ExportedBoxBundle,
  GlobalSettings,
  HostPlatformInfo,
  IsolationRule,
  IsolationRuleKind,
  NetworkAccessRule,
  RecoveryRecord,
  SandboxConfig,
  SandboxFileEntry,
  SandboxProcess,
  SbieMessage,
  SnapshotInfo,
  StartRunMode,
  TraceCategory,
  TraceDecision,
  TraceEvent,
} from './types.ts';

interface PersistedState {
  seqCounter: number;
  boxes: SandboxConfig[];
  snapshots: SnapshotInfo[];
  traces: TraceEvent[];
  sbieMessages: SbieMessage[];
  recoveryHistory: RecoveryRecord[];
  apiLogs: ApiLogEntry[];
  globalSettings: GlobalSettings;
}

interface LiveProcessRecord {
  meta: SandboxProcess;
  child: ChildProcess | null;
  /** True once the child has actually exited; `child.killed` only means a signal was sent. */
  exited: boolean;
}

/**
 * THE DATA ROOT.
 *
 * The boxes, the snapshots, the recovered files, the state and the INI live
 * here. It is the working directory by default, and the desktop app names it
 * instead: a packaged app is launched from wherever the person started it
 * (Finder starts an app in `/`), so a path built from the working directory
 * puts the data in the wrong place - or in a place the app cannot write to.
 * The desktop app sets `CAPRIVESANDS_DATA_DIR` before it loads the server.
 */
const DATA_ROOT = path.resolve(
  process.env.CAPRIVESANDS_DATA_DIR ?? path.join(process.cwd(), '.sandboxman')
);
const BOXES_DIR = path.join(DATA_ROOT, 'boxes');
const SNAPSHOTS_DIR = path.join(DATA_ROOT, 'snapshots');
const RECOVERED_DIR = path.join(DATA_ROOT, 'recovered');
const STATE_FILE = path.join(DATA_ROOT, 'state.json');
const INI_FILE = path.join(DATA_ROOT, 'Sandboxie.ini');

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * IS THIS PATH ON A REMOVABLE VOLUME?
 *
 * macOS mounts every other volume under /Volumes; the boot volume is not one
 * of them, and the hidden ones are not drives. Linux mounts removable media
 * under /media, /run/media and /mnt.
 */
function isRemovableVolumePath(targetPath: string): boolean {
  const resolved = path.resolve(targetPath);
  if (process.platform === 'darwin') {
    return resolved.startsWith('/Volumes/') && !resolved.startsWith('/Volumes/.');
  }
  return /^\/(media|run\/media|mnt)\//.test(resolved);
}

/**
 * DOES THIS FILE CARRY THE MARK OF A DOWNLOAD?
 *
 * macOS writes the quarantine attribute on a file that came from the network;
 * Windows writes a Zone.Identifier stream, which is not read here. The
 * attribute is the only place that mark is kept on this platform.
 */
function hasQuarantineAttribute(targetPath: string): boolean {
  if (process.platform !== 'darwin') return false;
  try {
    const value = execFileSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', targetPath], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return value.toString().trim().length > 0;
  } catch {
    return false;
  }
}
const ALLOWED_EXECUTABLES = new Set([
  'node',
  'python3',
  'ls',
  'pwd',
  'cat',
  'echo',
  'env',
  'id',
  'uname',
  'whoami',
  'date',
  'sleep',
  'sh',
]);

const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  theme: 'dark',
  viewMode: 'advanced',
  alertProcessStart: true,
  blockUnboxedChildren: false,
  enableTraceLogging: true,
  traceBufferLimit: 500,
  defaultRecoveryFolder: RECOVERED_DIR,
  hotkeyTerminateAll: 'Ctrl+Shift+X',
  minimizeToTray: true,
  confirmTerminateAll: false,
  explorerContextMenu: true,
  editAdminOnly: false,
  forceMarkOfTheWeb: false,
  markOfTheWebBox: 'DefaultBox',
  forceUsbDrives: false,
  usbSandbox: 'DefaultBox',
  disableForcedPrograms: false,
  hideMessages: [],
  compatibilityTemplates: ['browser-isolation'],
};

const GLOBAL_BOOLEAN_KEYS = [
  'alertProcessStart',
  'blockUnboxedChildren',
  'enableTraceLogging',
  'minimizeToTray',
  'confirmTerminateAll',
  'explorerContextMenu',
  'editAdminOnly',
  'forceMarkOfTheWeb',
  'forceUsbDrives',
  'disableForcedPrograms',
] as const;

const GLOBAL_STRING_KEYS = [
  'defaultRecoveryFolder',
  'hotkeyTerminateAll',
  'markOfTheWebBox',
  'usbSandbox',
] as const;

const isIniSafeString = (value: unknown): value is string =>
  typeof value === 'string' && !/[\r\n\0]/.test(value);

/** Keep only known, well-typed global settings; anything else falls back to the default. */
function coerceGlobalSettings(raw: unknown): Partial<GlobalSettings> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of GLOBAL_BOOLEAN_KEYS) {
    if (typeof src[key] === 'boolean') out[key] = src[key];
  }
  if (src.theme === 'dark' || src.theme === 'light') out.theme = src.theme;
  if (src.viewMode === 'advanced' || src.viewMode === 'simple') out.viewMode = src.viewMode;
  if (typeof src.traceBufferLimit === 'number' && Number.isFinite(src.traceBufferLimit)) {
    out.traceBufferLimit = Math.max(50, Math.min(5000, Math.round(src.traceBufferLimit)));
  }
  for (const key of GLOBAL_STRING_KEYS) {
    if (isIniSafeString(src[key])) out[key] = src[key];
  }
  if (Array.isArray(src.hideMessages)) {
    out.hideMessages = src.hideMessages.filter(isIniSafeString).slice(0, 256);
  }
  if (Array.isArray(src.compatibilityTemplates)) {
    out.compatibilityTemplates = src.compatibilityTemplates.filter(isIniSafeString).slice(0, 64);
  }
  return out as Partial<GlobalSettings>;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function assertSafeId(value: string, label = 'Identifier'): string {
  if (!SAFE_ID_REGEX.test(value)) {
    throw new Error(`${label} must be 1–64 alphanumeric, hyphen, or underscore characters.`);
  }
  return value;
}

function assertConfinedPath(baseDir: string, relativePath: string): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, relativePath);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Path traversal outside sandbox boundary denied.');
  }
  return resolved;
}

/**
 * Lexical containment is not enough: a sandboxed process can plant a symbolic link
 * inside its box that points at a host file, and every later `fs.statSync` /
 * `readFileSync` / `copyFileSync` would follow it out of the box (CWE-59). This
 * resolves the path with the kernel's view of links (`realpathSync.native`, which
 * matches `readlink -f`; the JavaScript implementation normalises `..` lexically
 * and can hide an escape) and re-checks containment.
 */
function assertConfinedRealPath(baseDir: string, relativePath: string): string {
  const lexical = assertConfinedPath(baseDir, relativePath);
  let real: string;
  try {
    real = fs.realpathSync.native(lexical);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new Error('File not found in sandbox.');
    }
    throw err;
  }
  const realBase = fs.realpathSync.native(baseDir);
  if (real !== realBase && !real.startsWith(realBase + path.sep)) {
    throw new Error('Symbolic link resolves outside the sandbox boundary; access denied.');
  }
  return real;
}

function lstatOrNull(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target);
  } catch {
    return null;
  }
}

/**
 * Crash-safe whole-file replacement: write a uniquely named temp file in the same
 * directory, flush it, then rename it over the target. A plain `writeFileSync`
 * truncates first, so a crash mid-write leaves an unparseable state file that the
 * next start would silently replace with seed data.
 */
function writeFileAtomic(target: string, content: string): void {
  const dir = path.dirname(target);
  const tempPath = path.join(
    dir,
    `.${path.basename(target)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  );
  let fd: number | null = null;
  try {
    fd = fs.openSync(tempPath, 'wx');
    fs.writeFileSync(fd, content, 'utf-8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tempPath, target);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // ignore
    }
    throw err;
  }
}

function removeStaleTempFiles(dir: string): void {
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.startsWith('.') && entry.endsWith('.tmp')) {
      try {
        fs.rmSync(path.join(dir, entry), { force: true });
      } catch {
        // ignore
      }
    }
  }
}

function tokenizeCommand(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escapeNext = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (escapeNext) {
      current += ch;
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escapeNext = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (quote) {
    throw new Error('Unterminated quote in command string.');
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

export function buildPresetOptions(preset: BoxPreset, group: string): BoxOptions {
  const baseRules: IsolationRule[] = [
    {
      id: makeId('rule'),
      kind: 'WriteFilePath',
      path: '%Cookies%',
      note: 'Isolate browser cookies inside sandbox root',
    },
    {
      id: makeId('rule'),
      kind: 'OpenFilePath',
      path: '%Downloads%/SharedExchange/*',
      note: 'Direct pass-through for approved shared folder',
    },
  ];

  const common: Omit<
    BoxOptions,
    | 'preset'
    | 'group'
    | 'autoDelete'
    | 'dropAdminRights'
    | 'fakeAdminRights'
    | 'blockNetworkFiles'
    | 'allowNetworkAccess'
    | 'sysCallLockDown'
    | 'useSecurityMode'
    | 'immediateRecovery'
    | 'boxNameTitle'
    | 'borderColor'
    | 'rules'
    | 'blockScreenCapture'
    | 'forcedPrograms'
  > = {
    enabled: true,
    hidden: false,
    neverDelete: false,
    excludeFromTerminateAll: false,
    noSecurityIsolation: false,
    usePrivacyMode: false,
    separateUserFolders: true,
    promptForInternetAccess: false,
    proxyEnabled: false,
    proxyAddress: '127.0.0.1:1080',
    dnsFilterEnabled: false,
    dnsServer: '1.1.1.1',
    openCredentials: false,
    allowRawDiskRead: false,
    closePrintSpooler: false,
    recoveryFolders: ['%Desktop%', '%Personal%', '%Downloads%'],
    copyLimitKb: 49152,
    copyMode: 'limit',
    copyLimitSilent: false,
    promptForFileMigration: true,
    disableForceRules: false,
    forcedFolders: [],
    forceChildren: [],
    lingerPrograms: [],
    leaderPrograms: [],
    startRunMode: 'allow-all' as StartRunMode,
    allowedPrograms: [] as string[],
    blockedPrograms: [] as string[],
    notifyStartRunDenied: true,
    processLimit: 0,
    autoExecCommands: [] as string[],
    onBoxTerminateCommands: [] as string[],
    onBoxDeleteCommands: [] as string[],
    hideMessages: [] as string[],
    fileTrace: true,
    regTrace: true,
    ipcTrace: false,
    apiTrace: true,
    boxEncryption: false,
    useRamDisk: false,
    runCommands: [] as CustomRunCommand[],
    networkRules: [] as NetworkAccessRule[],
  };

  if (preset === 'security-hardened') {
    return {
      ...common,
      preset,
      group,
      autoDelete: false,
      dropAdminRights: true,
      fakeAdminRights: false,
      blockNetworkFiles: true,
      allowNetworkAccess: false,
      promptForInternetAccess: true,
      sysCallLockDown: true,
      useSecurityMode: true,
      blockScreenCapture: true,
      closePrintSpooler: true,
      immediateRecovery: true,
      boxNameTitle: true,
      borderColor: '#DC2626',
      forcedPrograms: ['sample-probe'],
      networkRules: [
        {
          id: makeId('net'),
          program: '*',
          action: 'Block',
          port: '137-139,445',
          protocol: 'TCP',
          remoteAddress: '*',
          note: 'Block SMB/CIFS file sharing ports',
        },
      ],
      rules: [
        {
          id: makeId('rule'),
          kind: 'ClosedFilePath',
          path: '%Personal%',
          note: 'Block read/write access to personal Documents',
        },
        {
          id: makeId('rule'),
          kind: 'ClosedFilePath',
          path: '~/.ssh/*',
          note: 'Deny access to host SSH credentials',
        },
        {
          id: makeId('rule'),
          kind: 'ClosedKeyPath',
          path: 'HKEY_LOCAL_MACHINE\\SAM',
          note: 'Block registry security hive inspection',
        },
        {
          id: makeId('rule'),
          kind: 'ClosedIpcPath',
          path: '\\RPC Control\\lsass',
          note: 'Isolate local security authority IPC endpoints',
        },
      ],
    };
  }

  if (preset === 'privacy-enhanced') {
    return {
      ...common,
      preset,
      group,
      autoDelete: true,
      usePrivacyMode: true,
      dropAdminRights: true,
      fakeAdminRights: false,
      blockNetworkFiles: true,
      allowNetworkAccess: true,
      sysCallLockDown: false,
      useSecurityMode: true,
      blockScreenCapture: false,
      immediateRecovery: true,
      boxNameTitle: true,
      borderColor: '#52525B',
      forcedPrograms: ['firefox', 'chromium'],
      networkRules: [
        {
          id: makeId('net'),
          program: '*',
          action: 'Block',
          port: '137-139,445',
          protocol: 'TCP',
          remoteAddress: '*',
          note: 'Prevent outbound SMB leak',
        },
      ],
      rules: [
        {
          id: makeId('rule'),
          kind: 'ClosedFilePath',
          path: '%Personal%',
          note: 'Present empty user Documents profile',
        },
        {
          id: makeId('rule'),
          kind: 'ClosedFilePath',
          path: '%AppData%/Mozilla/Firefox/Profiles',
          note: 'Shield host browser profile tokens',
        },
        ...baseRules,
      ],
    };
  }

  if (preset === 'app-compartment') {
    return {
      ...common,
      preset,
      group,
      autoDelete: false,
      noSecurityIsolation: true,
      dropAdminRights: false,
      fakeAdminRights: true,
      blockNetworkFiles: false,
      allowNetworkAccess: true,
      sysCallLockDown: false,
      useSecurityMode: false,
      blockScreenCapture: false,
      immediateRecovery: false,
      boxNameTitle: false,
      borderColor: '#0284C7',
      forcedPrograms: [],
      rules: [
        {
          id: makeId('rule'),
          kind: 'ReadFilePath',
          path: '/usr/share/*',
          note: 'Allow read-only host runtime libraries',
        },
      ],
    };
  }

  return {
    ...common,
    preset: 'standard',
    group,
    autoDelete: false,
    dropAdminRights: true,
    fakeAdminRights: false,
    blockNetworkFiles: true,
    allowNetworkAccess: true,
    sysCallLockDown: false,
    useSecurityMode: true,
    blockScreenCapture: false,
    immediateRecovery: true,
    boxNameTitle: true,
    borderColor: '#71717A',
    forcedPrograms: [],
    runCommands: [
      {
        id: makeId('rcmd'),
        label: 'Tools\\Sandbox Env Probe',
        command: 'node -e "console.log(process.env.SANDBOXIE_BOX, process.env.SANDBOXIE_ROOT)"',
      },
    ],
    rules: baseRules,
  };
}

interface CompatTemplateSpec extends CompatibilityTemplateInfo {
  rules: Array<{ kind: IsolationRuleKind; path: string; note: string }>;
}

const COMPATIBILITY_TEMPLATES: CompatTemplateSpec[] = [
  {
    id: 'browser-isolation',
    name: 'Web Browser Isolation (Chromium / Firefox)',
    category: 'Browsers',
    description:
      'Allows isolated browser IPC/shared-memory endpoints and localized cookie/cache containment.',
    rulesSummary: ['OpenIpcPath=\\BaseNamedObjects\\*Chromium*', 'WriteFilePath=%Cookies%'],
    rules: [
      {
        kind: 'OpenIpcPath',
        path: '\\BaseNamedObjects\\*Chromium*',
        note: 'Template: Browser Isolation IPC',
      },
      {
        kind: 'WriteFilePath',
        path: '%Cookies%',
        note: 'Template: Keep browser cookies sandboxed',
      },
    ],
  },
  {
    id: 'app-compartment-runtime',
    name: 'App Compartment Shared Libraries',
    category: 'Desktop Runtimes',
    description:
      'Grants read-only access to host runtime libraries while redirecting user config writes.',
    rulesSummary: ['ReadFilePath=/usr/share/*', 'OpenWinClass=Shell_TrayWnd'],
    rules: [
      {
        kind: 'ReadFilePath',
        path: '/usr/share/*',
        note: 'Template: Shared system libraries read-only',
      },
      {
        kind: 'OpenWinClass',
        path: 'Shell_TrayWnd',
        note: 'Template: System tray integration',
      },
    ],
  },
  {
    id: 'media-sandbox',
    name: 'Media & Audio Codec Isolation',
    category: 'Multimedia',
    description:
      'Permits read-only access to font caches and audio daemon sockets for isolated media players.',
    rulesSummary: ['OpenIpcPath=/run/user/*/pulse/*', 'ReadFilePath=/usr/share/fonts/*'],
    rules: [
      {
        kind: 'OpenIpcPath',
        path: '/run/user/*/pulse/*',
        note: 'Template: Audio IPC pass-through',
      },
      {
        kind: 'ReadFilePath',
        path: '/usr/share/fonts/*',
        note: 'Template: Read system fonts',
      },
    ],
  },
  {
    id: 'dev-toolchain',
    name: 'Developer Toolchain Containment',
    category: 'SDK & Compilers',
    description:
      'Protects SSH keys and cloud credentials while keeping package caches isolated per box.',
    rulesSummary: ['ClosedFilePath=~/.ssh/*', 'ClosedKeyPath=HKCU\\Software\\OpenSSH'],
    rules: [
      {
        kind: 'ClosedFilePath',
        path: '~/.ssh/*',
        note: 'Template: Protect host SSH keys',
      },
      {
        kind: 'ClosedKeyPath',
        path: 'HKCU\\Software\\OpenSSH',
        note: 'Template: Isolate SSH registry keys',
      },
    ],
  },
];

function matchProgramPattern(imageName: string, pattern: string): boolean {
  const cleanPattern = pattern.trim().toLowerCase();
  if (!cleanPattern) return false;
  const target = imageName.trim().toLowerCase();
  const escaped = cleanPattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(target);
}

function getDirStats(dirPath: string): { fileCount: number; totalBytes: number } {
  let fileCount = 0;
  let totalBytes = 0;
  if (!fs.existsSync(dirPath)) return { fileCount, totalBytes };

  const walk = (current: string) => {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      // `lstat` so symbolic links (including broken ones planted by a sandboxed
      // process) are counted as nothing instead of throwing and breaking listings.
      if (!entry.isFile()) continue;
      const stat = lstatOrNull(full);
      if (!stat) continue;
      fileCount += 1;
      totalBytes += stat.size;
    }
  };

  walk(dirPath);
  return { fileCount, totalBytes };
}

function copyDirRecursive(src: string, dest: string) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export class SandboxEngine {
  private state: PersistedState;
  private liveProcesses = new Map<number, LiveProcessRecord>();
  private initializedBoxes = new Set<string>();
  private capabilities: HostPlatformInfo['isolationCapabilities'];
  private lastMetricsAt = 0;
  private dirStatsCache = new Map<string, { at: number; stats: { fileCount: number; totalBytes: number } }>();
  private fileListCache = new Map<string, { at: number; files: SandboxFileEntry[] }>();
  private stateRecoveryNotice: string | null = null;
  private settingsListeners: Array<(settings: GlobalSettings) => void> = [];

  constructor() {
    this.capabilities = detectIsolationCapabilities();
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    fs.mkdirSync(BOXES_DIR, { recursive: true });
    fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
    fs.mkdirSync(RECOVERED_DIR, { recursive: true });
    removeStaleTempFiles(DATA_ROOT);

    this.state = this.loadOrSeedState();
    for (const box of this.state.boxes) {
      this.ensureBoxSkeleton(box.name);
    }
    this.syncIniToDisk();
    if (this.stateRecoveryNotice) {
      this.appendSbieMessage('SBIE1409', 'error', 'System', this.stateRecoveryNotice);
      this.stateRecoveryNotice = null;
    }
  }

  private invalidateCaches(): void {
    this.dirStatsCache.clear();
    this.fileListCache.clear();
  }

  private getCachedDirStats(dirPath: string): { fileCount: number; totalBytes: number } {
    const now = Date.now();
    const cached = this.dirStatsCache.get(dirPath);
    if (cached && now - cached.at < 500) return cached.stats;
    const stats = getDirStats(dirPath);
    this.dirStatsCache.set(dirPath, { at: now, stats });
    return stats;
  }

  private ensureBoxSkeleton(boxName: string) {
    const root = assertConfinedPath(BOXES_DIR, boxName);
    const folders = [
      path.join(root, 'drive', 'C', 'Users', 'Sandboxed', 'Desktop'),
      path.join(root, 'drive', 'C', 'Users', 'Sandboxed', 'Documents'),
      path.join(root, 'drive', 'C', 'Users', 'Sandboxed', 'Downloads'),
      path.join(root, 'home'),
      path.join(root, 'tmp'),
      path.join(root, 'reg'),
    ];
    for (const dir of folders) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const hivePath = path.join(root, 'reg', 'RegHive.ini');
    if (!fs.existsSync(hivePath)) {
      fs.writeFileSync(
        hivePath,
        `; Virtualized Registry Hive for [${boxName}]\n[HKEY_CURRENT_USER\\Software\\CapriveSands]\n"BoxName"="${boxName}"\n`,
        'utf-8'
      );
    }
  }

  private seedDefaultFiles(boxName: string) {
    const root = assertConfinedPath(BOXES_DIR, boxName);
    if (boxName === 'DefaultBox') {
      fs.writeFileSync(
        path.join(root, 'drive', 'C', 'Users', 'Sandboxed', 'Downloads', 'session_notes.txt'),
        'Sandboxed download artifact ready for Quick Recovery inspection.\n',
        'utf-8'
      );
    } else if (boxName === 'BrowserVault') {
      fs.writeFileSync(
        path.join(root, 'drive', 'C', 'Users', 'Sandboxed', 'Downloads', 'invoice_2026_12.pdf.txt'),
        'Simulated PDF receipt downloaded inside BrowserVault.\n',
        'utf-8'
      );
      fs.writeFileSync(
        path.join(root, 'drive', 'C', 'Users', 'Sandboxed', 'Documents', 'isolated_cookies.json'),
        JSON.stringify({ domain: 'example.org', isolated: true }, null, 2),
        'utf-8'
      );
    } else if (boxName === 'MalwareLab') {
      fs.writeFileSync(
        path.join(root, 'drive', 'C', 'Users', 'Sandboxed', 'Desktop', 'sample_behavior.log'),
        '[Sandbox] Attempted write to HKLM\\SAM -> Blocked by ClosedKeyPath\n[Sandbox] Outbound socket 198.51.100.42:443 -> Blocked by Box Firewall\n',
        'utf-8'
      );
    }
  }

  private migrateBoxOptions(raw: unknown, preset: BoxPreset, group: string): BoxOptions {
    const defaults = buildPresetOptions(preset, group);
    // Repair-mode validation: a hand-edited or partially corrupt state file must
    // never be able to stop the engine from starting.
    const options = coerceBoxOptions(raw, defaults);
    const rawBorder =
      typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).borderColor : undefined;
    if (rawBorder === '#F59E0B' || rawBorder === '#D97706') {
      options.borderColor = defaults.borderColor;
    }
    return options;
  }

  private loadOrSeedState(): PersistedState {
    if (fs.existsSync(STATE_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as Partial<PersistedState>;
        if (parsed && Array.isArray(parsed.boxes)) {
          const migratedBoxes = parsed.boxes.map((b) => ({
            ...b,
            options: this.migrateBoxOptions(
              b.options ?? {},
              b.options?.preset ?? 'standard',
              b.options?.group ?? 'Ungrouped'
            ),
          }));
          return {
            seqCounter: parsed.seqCounter ?? 10,
            boxes: migratedBoxes,
            snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
            traces: Array.isArray(parsed.traces) ? parsed.traces : [],
            sbieMessages: Array.isArray(parsed.sbieMessages) ? parsed.sbieMessages : [],
            recoveryHistory: Array.isArray(parsed.recoveryHistory) ? parsed.recoveryHistory : [],
            apiLogs: Array.isArray(parsed.apiLogs) ? parsed.apiLogs : [],
            globalSettings: {
              ...DEFAULT_GLOBAL_SETTINGS,
              ...coerceGlobalSettings(parsed.globalSettings),
            },
          };
        }
      } catch {
        // Fall through to backup + seed
      }
      // The file exists but is not a usable state document. Keep the original for
      // inspection instead of silently overwriting it with factory seed data.
      const backup = `${STATE_FILE}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      try {
        fs.renameSync(STATE_FILE, backup);
        this.stateRecoveryNotice = `State file was unreadable; the original was kept as ${path.basename(backup)} and factory defaults were loaded.`;
      } catch {
        this.stateRecoveryNotice =
          'State file was unreadable and could not be backed up; factory defaults were loaded.';
      }
    }

    const now = new Date().toISOString();
    const boxes: SandboxConfig[] = [
      {
        id: 'DefaultBox',
        name: 'DefaultBox',
        createdAt: now,
        updatedAt: now,
        options: buildPresetOptions('standard', 'Ungrouped'),
      },
      {
        id: 'BrowserVault',
        name: 'BrowserVault',
        createdAt: now,
        updatedAt: now,
        options: buildPresetOptions('privacy-enhanced', 'Browsers'),
      },
      {
        id: 'MalwareLab',
        name: 'MalwareLab',
        createdAt: now,
        updatedAt: now,
        options: buildPresetOptions('security-hardened', 'Untrusted & Testing'),
      },
      {
        id: 'AppCompatBox',
        name: 'AppCompatBox',
        createdAt: now,
        updatedAt: now,
        options: buildPresetOptions('app-compartment', 'Workspaces'),
      },
    ];

    for (const box of boxes) {
      this.ensureBoxSkeleton(box.name);
      this.seedDefaultFiles(box.name);
    }

    const initialSnapshots: SnapshotInfo[] = [];
    const baselineSnapId = 'snap_baseline_browser';
    const snapTarget = path.join(SNAPSHOTS_DIR, 'BrowserVault', baselineSnapId);
    copyDirRecursive(path.join(BOXES_DIR, 'BrowserVault'), snapTarget);
    const stats = getDirStats(snapTarget);
    initialSnapshots.push({
      id: baselineSnapId,
      boxId: 'BrowserVault',
      name: 'Clean Browser Profile',
      description: 'Baseline state prior to untrusted extension tests',
      createdAt: now,
      fileCount: stats.fileCount,
      totalBytes: stats.totalBytes,
      isActive: true,
    });

    const initialTraces: TraceEvent[] = [
      {
        id: makeId('tr'),
        seq: 1,
        timestamp: now,
        boxId: 'MalwareLab',
        boxName: 'MalwareLab',
        pid: 4102,
        processName: 'sample-probe',
        category: 'file',
        subsystemCode: 'FD',
        operation: 'NtCreateFile',
        target: '~/.ssh/id_ed25519',
        decision: 'blocked',
        ruleApplied: 'ClosedFilePath=~/.ssh/*',
      },
      {
        id: makeId('tr'),
        seq: 2,
        timestamp: now,
        boxId: 'MalwareLab',
        boxName: 'MalwareLab',
        pid: 4102,
        processName: 'sample-probe',
        category: 'network',
        subsystemCode: 'ND',
        operation: 'ConnectSocket',
        target: '198.51.100.42:443',
        decision: 'blocked',
        ruleApplied: 'AllowNetworkAccess=n',
      },
      {
        id: makeId('tr'),
        seq: 3,
        timestamp: now,
        boxId: 'BrowserVault',
        boxName: 'BrowserVault',
        pid: 3890,
        processName: 'chromium-sandbox',
        category: 'file',
        subsystemCode: 'FA',
        operation: 'WriteFile',
        target: '%Cookies%/session.sqlite',
        decision: 'redirected',
        ruleApplied: 'WriteFilePath=%Cookies%',
      },
      {
        id: makeId('tr'),
        seq: 4,
        timestamp: now,
        boxId: 'DefaultBox',
        boxName: 'DefaultBox',
        pid: 3511,
        processName: 'shell-runner',
        category: 'file',
        subsystemCode: 'FA',
        operation: 'CreateFile',
        target: 'C:\\Users\\Sandboxed\\Downloads\\session_notes.txt',
        decision: 'redirected',
        ruleApplied: 'CopyLimitKb=49152',
      },
    ];

    const initialMessages: SbieMessage[] = [
      {
        id: makeId('msg'),
        timestamp: now,
        code: 'SBIE1406',
        severity: 'info',
        boxName: 'System',
        details: `CapriveSands isolation engine initialized (${this.capabilities.activeEngine}).`,
      },
      {
        id: makeId('msg'),
        timestamp: now,
        code: 'SBIE1307',
        severity: 'warning',
        boxName: 'MalwareLab',
        details: 'Program [sample-probe] cannot access internet due to AllowNetworkAccess=n.',
      },
    ];

    const initialApiLogs: ApiLogEntry[] = [
      {
        id: makeId('api'),
        timestamp: now,
        boxId: 'MalwareLab',
        boxName: 'MalwareLab',
        pid: 4102,
        processName: 'sample-probe',
        apiName: 'NtOpenFile',
        arguments: 'ObjectName=~/.ssh/id_ed25519, DesiredAccess=GENERIC_READ',
        returnStatus: 'STATUS_ACCESS_DENIED (0xC0000022)',
      },
      {
        id: makeId('api'),
        timestamp: now,
        boxId: 'BrowserVault',
        boxName: 'BrowserVault',
        pid: 3890,
        processName: 'chromium-sandbox',
        apiName: 'NtCreateFile',
        arguments: 'ObjectName=%Cookies%/session.sqlite, Disposition=FILE_OPEN_IF',
        returnStatus: 'STATUS_SUCCESS (Redirected to Sandbox)',
      },
    ];

    const seeded: PersistedState = {
      seqCounter: 5,
      boxes,
      snapshots: initialSnapshots,
      traces: initialTraces,
      sbieMessages: initialMessages,
      recoveryHistory: [],
      apiLogs: initialApiLogs,
      globalSettings: { ...DEFAULT_GLOBAL_SETTINGS },
    };

    writeFileAtomic(STATE_FILE, JSON.stringify(seeded, null, 2));
    return seeded;
  }

  private saveState() {
    writeFileAtomic(STATE_FILE, JSON.stringify(this.state, null, 2));
  }

  private serializeBoxToIni(box: SandboxConfig): string {
    const o = box.options;
    const lines: string[] = [
      `[${box.name}]`,
      `Enabled=${o.enabled ? 'y' : 'n'}`,
      `BoxHidden=${o.hidden ? 'y' : 'n'}`,
      `BoxGrouping=${o.group}`,
      `BoxPreset=${o.preset}`,
      `AutoDelete=${o.autoDelete ? 'y' : 'n'}`,
      `NeverDelete=${o.neverDelete ? 'y' : 'n'}`,
      `ExcludeFromTerminateAll=${o.excludeFromTerminateAll ? 'y' : 'n'}`,
      `NoSecurityIsolation=${o.noSecurityIsolation ? 'y' : 'n'}`,
      `UsePrivacyMode=${o.usePrivacyMode ? 'y' : 'n'}`,
      `SeparateUserFolders=${o.separateUserFolders ? 'y' : 'n'}`,
      `DropAdminRights=${o.dropAdminRights ? 'y' : 'n'}`,
      `FakeAdminRights=${o.fakeAdminRights ? 'y' : 'n'}`,
      `BlockNetworkFiles=${o.blockNetworkFiles ? 'y' : 'n'}`,
      `AllowNetworkAccess=${o.allowNetworkAccess ? 'y' : 'n'}`,
      `PromptForInternetAccess=${o.promptForInternetAccess ? 'y' : 'n'}`,
      `ProxyEnabled=${o.proxyEnabled ? 'y' : 'n'}`,
      `ProxyAddress=${o.proxyAddress}`,
      `DnsFilterEnabled=${o.dnsFilterEnabled ? 'y' : 'n'}`,
      `DnsServer=${o.dnsServer}`,
      `SysCallLockDown=${o.sysCallLockDown ? 'y' : 'n'}`,
      `UseSecurityMode=${o.useSecurityMode ? 'y' : 'n'}`,
      `BlockScreenCapture=${o.blockScreenCapture ? 'y' : 'n'}`,
      `OpenCredentials=${o.openCredentials ? 'y' : 'n'}`,
      `AllowRawDiskRead=${o.allowRawDiskRead ? 'y' : 'n'}`,
      `ClosePrintSpooler=${o.closePrintSpooler ? 'y' : 'n'}`,
      `ImmediateRecovery=${o.immediateRecovery ? 'y' : 'n'}`,
      `CopyLimitKb=${o.copyLimitKb}`,
      `CopyMode=${o.copyMode}`,
      `CopyLimitSilent=${o.copyLimitSilent ? 'y' : 'n'}`,
      `PromptForFileMigration=${o.promptForFileMigration ? 'y' : 'n'}`,
      `DisableForceRules=${o.disableForceRules ? 'y' : 'n'}`,
      `FileTrace=${o.fileTrace ? '*' : ''}`,
      `RegTrace=${o.regTrace ? '*' : ''}`,
      `IpcTrace=${o.ipcTrace ? '*' : ''}`,
      `ApiTrace=${o.apiTrace ? 'y' : 'n'}`,
      `BoxEncryption=${o.boxEncryption ? 'y' : 'n'}`,
      `UseRamDisk=${o.useRamDisk ? 'y' : 'n'}`,
      `BoxNameTitle=${o.boxNameTitle ? 'y' : 'n'}`,
      `BorderColor=${o.borderColor}`,
    ];

    for (const rf of o.recoveryFolders) lines.push(`RecoverFolder=${rf}`);
    for (const fp of o.forcedPrograms) lines.push(`ForceProcess=${fp}`);
    for (const ff of o.forcedFolders) lines.push(`ForceFolder=${ff}`);
    for (const fc of o.forceChildren) lines.push(`ForceChildren=${fc}`);
    for (const lp of o.lingerPrograms) lines.push(`LingerProcess=${lp}`);
    for (const ld of o.leaderPrograms) lines.push(`LeaderProcess=${ld}`);
    if (o.processLimit > 0) lines.push(`ProcessLimit=${o.processLimit}`);
    lines.push(`NotifyStartRunAccessDenied=${o.notifyStartRunDenied ? 'y' : 'n'}`);
    for (const ae of o.autoExecCommands) lines.push(`AutoExec=${ae}`);
    for (const obt of o.onBoxTerminateCommands) lines.push(`OnBoxTerminate=${obt}`);
    for (const obd of o.onBoxDeleteCommands) lines.push(`OnBoxDelete=${obd}`);
    for (const hm of o.hideMessages) lines.push(`HideMessage=${hm}`);
    if (o.startRunMode !== 'allow-all') lines.push(`StartRunMode=${o.startRunMode}`);
    for (const ap of o.allowedPrograms) lines.push(`AllowStartProcess=${ap}`);
    for (const bp of o.blockedPrograms) lines.push(`BlockStartProcess=${bp}`);
    for (const rc of o.runCommands) lines.push(`RunCommand=${rc.label}|${rc.command}`);
    for (const nr of o.networkRules) {
      lines.push(
        `NetworkAccess=${nr.program || '*'},${nr.action};Port=${nr.port || '*'};Protocol=${nr.protocol};Address=${nr.remoteAddress || '*'}`
      );
    }
    for (const rule of o.rules) {
      const val = rule.program ? `${rule.program},${rule.path}` : rule.path;
      lines.push(`${rule.kind}=${val}`);
    }
    return lines.join('\n');
  }

  private syncIniToDisk() {
    const g = this.state.globalSettings;
    const globalLines = [
      `; CapriveSands Configuration (Sandboxie.ini compatible)`,
      `[GlobalSettings]`,
      `FileRootPath=${BOXES_DIR}/%SANDBOX%`,
      `AlertProcessStart=${g.alertProcessStart ? 'y' : 'n'}`,
      `BlockUnboxedChildren=${g.blockUnboxedChildren ? 'y' : 'n'}`,
      `EnableTraceLogging=${g.enableTraceLogging ? 'y' : 'n'}`,
      `TraceBufferLimit=${g.traceBufferLimit}`,
      `RecoveryFolder=${g.defaultRecoveryFolder}`,
      `HotkeyTerminateAll=${g.hotkeyTerminateAll}`,
      `MinimizeToTray=${g.minimizeToTray ? 'y' : 'n'}`,
      `ConfirmTerminateAll=${g.confirmTerminateAll ? 'y' : 'n'}`,
      `ExplorerContextMenu=${g.explorerContextMenu ? 'y' : 'n'}`,
      `EditAdminOnly=${g.editAdminOnly ? 'y' : 'n'}`,
      `ForceMarkOfTheWeb=${g.forceMarkOfTheWeb ? 'y' : 'n'}`,
      `MarkOfTheWebBox=${g.markOfTheWebBox || 'DefaultBox'}`,
      `ForceUsbDrives=${g.forceUsbDrives ? 'y' : 'n'}`,
      `UsbSandbox=${g.usbSandbox || 'DefaultBox'}`,
      `DisableForcedPrograms=${g.disableForcedPrograms ? 'y' : 'n'}`,
      `CompatibilityTemplates=${g.compatibilityTemplates.join(',')}`,
    ];
    for (const hm of g.hideMessages) {
      globalLines.push(`HideMessage=${hm}`);
    }
    globalLines.push('');
    const globalBlock = globalLines.join('\n');

    const boxBlocks = this.state.boxes.map((b) => this.serializeBoxToIni(b)).join('\n\n');
    writeFileAtomic(INI_FILE, `${globalBlock}\n${boxBlocks}\n`);
  }

  public getIniContent(): string {
    if (!fs.existsSync(INI_FILE)) {
      this.syncIniToDisk();
    }
    return fs.readFileSync(INI_FILE, 'utf-8');
  }

  public applyIniContent(rawIni: string): { boxesUpdated: number; iniContent: string } {
    // "EditAdminOnly=y" is the lock on the raw configuration: the console's
    // own .ini editor is the surface a person edits it through, so with the
    // lock on that surface cannot write. Reading the file is still allowed,
    // and so is the app's own structured settings - they are the admin's path.
    if (this.state.globalSettings.editAdminOnly) {
      throw new Error('EditAdminOnly=y: the configuration is locked and cannot be edited here.');
    }
    return this.applyIni(rawIni);
  }

  private applyIni(rawIni: string): { boxesUpdated: number; iniContent: string } {
    const sections = new Map<string, string[]>();
    let currentSection = '';

    for (const rawLine of rawIni.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith(';') || line.startsWith('#')) continue;
      const match = /^\[([^\]]+)\]$/.exec(line);
      if (match) {
        currentSection = match[1].trim();
        if (!sections.has(currentSection)) {
          sections.set(currentSection, []);
        }
      } else if (currentSection) {
        sections.get(currentSection)!.push(line);
      }
    }

    const globalLines = sections.get('GlobalSettings') ?? [];
    const globalHideMessages: string[] = [];
    for (const line of globalLines) {
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 1).trim();
      if (key === 'AlertProcessStart') this.state.globalSettings.alertProcessStart = val === 'y';
      if (key === 'BlockUnboxedChildren') this.state.globalSettings.blockUnboxedChildren = val === 'y';
      if (key === 'EnableTraceLogging') this.state.globalSettings.enableTraceLogging = val === 'y';
      if (key === 'TraceBufferLimit' && !Number.isNaN(Number(val))) {
        this.state.globalSettings.traceBufferLimit = Math.max(50, Math.min(5000, Number(val)));
      }
      if (key === 'HotkeyTerminateAll') this.state.globalSettings.hotkeyTerminateAll = val;
      if (key === 'MinimizeToTray') this.state.globalSettings.minimizeToTray = val === 'y';
      if (key === 'ConfirmTerminateAll') this.state.globalSettings.confirmTerminateAll = val === 'y';
      if (key === 'ExplorerContextMenu') this.state.globalSettings.explorerContextMenu = val === 'y';
      if (key === 'EditAdminOnly') this.state.globalSettings.editAdminOnly = val === 'y';
      if (key === 'ForceMarkOfTheWeb') this.state.globalSettings.forceMarkOfTheWeb = val === 'y';
      if (key === 'MarkOfTheWebBox' && val) this.state.globalSettings.markOfTheWebBox = val;
      if (key === 'ForceUsbDrives') this.state.globalSettings.forceUsbDrives = val === 'y';
      if (key === 'UsbSandbox' && val) this.state.globalSettings.usbSandbox = val;
      if (key === 'DisableForcedPrograms') this.state.globalSettings.disableForcedPrograms = val === 'y';
      if (key === 'HideMessage' && val) globalHideMessages.push(val);
      if (key === 'RecoveryFolder' && val && path.isAbsolute(val)) {
        this.state.globalSettings.defaultRecoveryFolder = val;
      }
      if (key === 'CompatibilityTemplates') {
        this.state.globalSettings.compatibilityTemplates = val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }
    this.state.globalSettings.hideMessages = globalHideMessages;

    let boxesUpdated = 0;
    const ruleKinds = new Set<string>([
      'OpenFilePath',
      'ClosedFilePath',
      'ReadFilePath',
      'WriteFilePath',
      'NormalFilePath',
      'OpenPipePath',
      'OpenKeyPath',
      'ClosedKeyPath',
      'OpenIpcPath',
      'ClosedIpcPath',
      'OpenClsid',
      'ClosedRT',
      'OpenWinClass',
    ]);

    for (const [sectionName, lines] of sections.entries()) {
      if (sectionName === 'GlobalSettings' || sectionName === 'UserSettings_Default') continue;
      assertSafeId(sectionName, 'Section name');
      let box = this.state.boxes.find((b) => b.name.toLowerCase() === sectionName.toLowerCase());
      if (!box) {
        const now = new Date().toISOString();
        box = {
          id: sectionName,
          name: sectionName,
          createdAt: now,
          updatedAt: now,
          options: buildPresetOptions('standard', 'Ungrouped'),
        };
        this.state.boxes.push(box);
        this.ensureBoxSkeleton(box.name);
      }

      const parsedRules: IsolationRule[] = [];
      const recoveryFolders: string[] = [];
      const forcedPrograms: string[] = [];
      const forcedFolders: string[] = [];
      const forceChildren: string[] = [];
      const lingerPrograms: string[] = [];
      const leaderPrograms: string[] = [];
      const allowedPrograms: string[] = [];
      const blockedPrograms: string[] = [];
      const autoExecCommands: string[] = [];
      const onBoxTerminateCommands: string[] = [];
      const onBoxDeleteCommands: string[] = [];
      const hideMessages: string[] = [];
      const runCommands: CustomRunCommand[] = [];
      const networkRules: NetworkAccessRule[] = [];
      let startRunMode: StartRunMode = 'allow-all';
      let processLimit = 0;
      let notifyStartRunDenied = true;

      for (const line of lines) {
        const eq = line.indexOf('=');
        if (eq === -1) continue;
        const key = line.slice(0, eq).trim();
        const val = line.slice(eq + 1).trim();
        const opts = box.options;

        if (key === 'Enabled') opts.enabled = val === 'y';
        else if (key === 'BoxHidden') opts.hidden = val === 'y';
        else if (key === 'BoxGrouping') opts.group = val || 'Ungrouped';
        else if (
          key === 'BoxPreset' &&
          (val === 'standard' ||
            val === 'security-hardened' ||
            val === 'privacy-enhanced' ||
            val === 'app-compartment')
        ) {
          opts.preset = val;
        } else if (key === 'AutoDelete') opts.autoDelete = val === 'y';
        else if (key === 'NeverDelete') opts.neverDelete = val === 'y';
        else if (key === 'ExcludeFromTerminateAll') opts.excludeFromTerminateAll = val === 'y';
        else if (key === 'NoSecurityIsolation') opts.noSecurityIsolation = val === 'y';
        else if (key === 'UsePrivacyMode') opts.usePrivacyMode = val === 'y';
        else if (key === 'SeparateUserFolders') opts.separateUserFolders = val !== 'n';
        else if (key === 'DropAdminRights') opts.dropAdminRights = val === 'y';
        else if (key === 'FakeAdminRights') opts.fakeAdminRights = val === 'y';
        else if (key === 'BlockNetworkFiles') opts.blockNetworkFiles = val === 'y';
        else if (key === 'AllowNetworkAccess') opts.allowNetworkAccess = val === 'y';
        else if (key === 'PromptForInternetAccess') opts.promptForInternetAccess = val === 'y';
        else if (key === 'ProxyEnabled') opts.proxyEnabled = val === 'y';
        else if (key === 'ProxyAddress') opts.proxyAddress = val;
        else if (key === 'DnsFilterEnabled') opts.dnsFilterEnabled = val === 'y';
        else if (key === 'DnsServer') opts.dnsServer = val;
        else if (key === 'SysCallLockDown') opts.sysCallLockDown = val === 'y';
        else if (key === 'UseSecurityMode') opts.useSecurityMode = val === 'y';
        else if (key === 'BlockScreenCapture') opts.blockScreenCapture = val === 'y';
        else if (key === 'OpenCredentials') opts.openCredentials = val === 'y';
        else if (key === 'AllowRawDiskRead') opts.allowRawDiskRead = val === 'y';
        else if (key === 'ClosePrintSpooler') opts.closePrintSpooler = val === 'y';
        else if (key === 'ImmediateRecovery') opts.immediateRecovery = val === 'y';
        else if (key === 'ProcessLimit' && !Number.isNaN(Number(val))) {
          processLimit = Math.max(0, Math.round(Number(val)));
        } else if (key === 'NotifyStartRunAccessDenied') {
          notifyStartRunDenied = val !== 'n';
        } else if (key === 'AutoExec' && val) {
          autoExecCommands.push(val);
        } else if (key === 'OnBoxTerminate' && val) {
          onBoxTerminateCommands.push(val);
        } else if (key === 'OnBoxDelete' && val) {
          onBoxDeleteCommands.push(val);
        } else if (key === 'HideMessage' && val) {
          hideMessages.push(val);
        } else if (key === 'CopyLimitKb' && !Number.isNaN(Number(val))) {
          opts.copyLimitKb = Math.max(0, Number(val));
        } else if (
          key === 'CopyMode' &&
          (val === 'limit' || val === 'always' || val === 'never' || val === 'empty')
        ) {
          opts.copyMode = val as CopyMigrationMode;
        } else if (key === 'CopyLimitSilent') opts.copyLimitSilent = val === 'y';
        else if (key === 'PromptForFileMigration') opts.promptForFileMigration = val !== 'n';
        else if (key === 'DisableForceRules') opts.disableForceRules = val === 'y';
        else if (key === 'FileTrace') opts.fileTrace = val.length > 0;
        else if (key === 'RegTrace') opts.regTrace = val.length > 0;
        else if (key === 'IpcTrace') opts.ipcTrace = val.length > 0;
        else if (key === 'ApiTrace') opts.apiTrace = val === 'y';
        else if (key === 'BoxEncryption') opts.boxEncryption = val === 'y';
        else if (key === 'UseRamDisk') opts.useRamDisk = val === 'y';
        else if (key === 'BoxNameTitle') opts.boxNameTitle = val === 'y';
        else if (key === 'BorderColor') opts.borderColor = val;
        else if (
          key === 'StartRunMode' &&
          (val === 'allow-all' || val === 'allow-only' || val === 'block-listed')
        ) {
          startRunMode = val;
        } else if (key === 'AllowStartProcess' && val) allowedPrograms.push(val);
        else if (key === 'BlockStartProcess' && val) blockedPrograms.push(val);
        else if (key === 'NetworkAccess' && val) {
          const parts = val.split(';');
          const first = parts[0] ?? '*,Allow';
          const comma = first.indexOf(',');
          const program = (comma !== -1 ? first.slice(0, comma) : '*').trim() || '*';
          const actRaw = (comma !== -1 ? first.slice(comma + 1) : 'Allow').trim();
          const action: 'Allow' | 'Block' = actRaw.toLowerCase() === 'block' ? 'Block' : 'Allow';
          let port = '*';
          let protocol: 'Any' | 'TCP' | 'UDP' = 'Any';
          let remoteAddress = '*';
          for (const seg of parts.slice(1)) {
            const sEq = seg.indexOf('=');
            if (sEq === -1) continue;
            const sKey = seg.slice(0, sEq).trim().toLowerCase();
            const sVal = seg.slice(sEq + 1).trim();
            if (sKey === 'port' && sVal) port = sVal;
            if (sKey === 'protocol' && (sVal === 'TCP' || sVal === 'UDP' || sVal === 'Any')) protocol = sVal;
            if (sKey === 'address' && sVal) remoteAddress = sVal;
          }
          networkRules.push({
            id: makeId('net'),
            program,
            action,
            port,
            protocol,
            remoteAddress,
          });
        } else if (key === 'RunCommand' && val) {
          const sep = val.indexOf('|');
          if (sep !== -1) {
            const label = val.slice(0, sep).trim();
            const cmd = val.slice(sep + 1).trim();
            if (label && cmd) {
              runCommands.push({ id: makeId('rcmd'), label, command: cmd });
            }
          }
        } else if (key === 'RecoverFolder' && val) recoveryFolders.push(val);
        else if (key === 'ForceProcess' && val) forcedPrograms.push(val);
        else if (key === 'ForceFolder' && val) forcedFolders.push(val);
        else if (key === 'ForceChildren' && val) forceChildren.push(val);
        else if (key === 'LingerProcess' && val) lingerPrograms.push(val);
        else if (key === 'LeaderProcess' && val) leaderPrograms.push(val);
        else if (ruleKinds.has(key)) {
          const commaIdx = val.indexOf(',');
          let program: string | undefined;
          let targetPath = val;
          if (commaIdx !== -1 && !val.startsWith('%') && !val.startsWith('/') && !val.startsWith('~')) {
            program = val.slice(0, commaIdx).trim();
            targetPath = val.slice(commaIdx + 1).trim();
          }
          parsedRules.push({
            id: makeId('rule'),
            kind: key as IsolationRuleKind,
            path: targetPath,
            program,
          });
        }
      }

      box.options.recoveryFolders = recoveryFolders.length > 0 ? recoveryFolders : box.options.recoveryFolders;
      box.options.forcedPrograms = forcedPrograms;
      box.options.forcedFolders = forcedFolders;
      box.options.forceChildren = forceChildren;
      box.options.lingerPrograms = lingerPrograms;
      box.options.leaderPrograms = leaderPrograms;
      box.options.processLimit = processLimit;
      box.options.notifyStartRunDenied = notifyStartRunDenied;
      box.options.autoExecCommands = autoExecCommands;
      box.options.onBoxTerminateCommands = onBoxTerminateCommands;
      box.options.onBoxDeleteCommands = onBoxDeleteCommands;
      box.options.hideMessages = hideMessages;
      box.options.startRunMode = startRunMode;
      box.options.allowedPrograms = allowedPrograms;
      box.options.blockedPrograms = blockedPrograms;
      box.options.runCommands = runCommands;
      box.options.networkRules = networkRules;
      box.options.rules = parsedRules;
      box.updatedAt = new Date().toISOString();
      boxesUpdated += 1;
    }

    this.appendSbieMessage('SBIE1401', 'info', 'System', `Reloaded Sandboxie.ini (${boxesUpdated} boxes synchronized).`);
    this.saveState();
    this.syncIniToDisk();
    this.notifySettingsChanged();
    return { boxesUpdated, iniContent: this.getIniContent() };
  }

  public reloadIniFromDisk(): { boxesUpdated: number; iniContent: string } {
    const raw = this.getIniContent();
    return this.applyIni(raw);
  }

  public getDiagnosticBundle(runtimeMode: 'web' | 'electron' = 'web'): DiagnosticBundle {
    return {
      schema: 'caprivesands.rea.diagnostic.v1',
      generatedAt: new Date().toISOString(),
      platform: this.getPlatformInfo(runtimeMode),
      globalSettings: this.getGlobalSettings(),
      boxes: this.listBoxes(),
      processes: this.listProcesses(),
      traces: this.listTraces(),
      sbieMessages: this.listSbieMessages(),
      apiLogs: this.listApiLogs(),
      recoveryHistory: this.listRecoveryHistory(),
      sandboxieIni: this.getIniContent(),
    };
  }

  public getPlatformInfo(runtimeMode: 'web' | 'electron' = 'web'): HostPlatformInfo {
    return {
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      hostname: os.hostname(),
      nodeVersion: process.version,
      runtimeMode,
      isolationCapabilities: this.capabilities,
      workspaceRoot: DATA_ROOT,
      recoveredDir: RECOVERED_DIR,
    };
  }

  public getGlobalSettings(): GlobalSettings {
    return this.state.globalSettings;
  }

  /**
   * THE SETTINGS CHANGED.
   *
   * The desktop shell holds a global shortcut and a close behaviour that the
   * settings decide, and it runs in this process - so it is told when the
   * settings change instead of polling for them.
   */
  public onSettingsChanged(listener: (settings: GlobalSettings) => void): () => void {
    this.settingsListeners.push(listener);
    return () => {
      const at = this.settingsListeners.indexOf(listener);
      if (at !== -1) this.settingsListeners.splice(at, 1);
    };
  }

  private notifySettingsChanged(): void {
    for (const listener of [...this.settingsListeners]) {
      listener(this.state.globalSettings);
    }
  }

  public updateGlobalSettings(patch: Partial<GlobalSettings>): GlobalSettings {
    this.state.globalSettings = {
      ...this.state.globalSettings,
      ...coerceGlobalSettings(patch),
    };
    this.saveState();
    this.syncIniToDisk();
    this.notifySettingsChanged();
    return this.state.globalSettings;
  }

  public listCompatibilityTemplates(): CompatibilityTemplateInfo[] {
    return COMPATIBILITY_TEMPLATES.map(({ id, name, category, description, rulesSummary }) => ({
      id,
      name,
      category,
      description,
      rulesSummary,
    }));
  }

  public applyCompatibilityTemplates(
    templateIds: string[],
    targetBoxId?: string
  ): { appliedCount: number; rulesAdded: number; boxesAffected: number } {
    if (targetBoxId) assertSafeId(targetBoxId, 'Target sandbox');
    const selected = COMPATIBILITY_TEMPLATES.filter((t) => templateIds.includes(t.id));
    this.state.globalSettings.compatibilityTemplates = selected.map((t) => t.id);

    const targets = targetBoxId
      ? this.state.boxes.filter((b) => b.id === targetBoxId)
      : this.state.boxes;
    if (targetBoxId && targets.length === 0) {
      throw new Error(`Sandbox "${targetBoxId}" not found.`);
    }

    let rulesAdded = 0;
    for (const box of targets) {
      for (const tpl of selected) {
        for (const r of tpl.rules) {
          const exists = box.options.rules.some(
            (existing) => existing.kind === r.kind && existing.path === r.path
          );
          if (!exists) {
            box.options.rules.push({
              id: makeId('rule'),
              kind: r.kind,
              path: r.path,
              note: r.note,
            });
            rulesAdded += 1;
          }
        }
      }
      box.updatedAt = new Date().toISOString();
    }

    this.appendSbieMessage(
      'SBIE1405',
      'info',
      targetBoxId || 'System',
      `Applied ${selected.length} compatibility template(s) (${rulesAdded} rule(s) added).`
    );
    this.saveState();
    this.syncIniToDisk();
    return {
      appliedCount: selected.length,
      rulesAdded,
      boxesAffected: targets.length,
    };
  }

  public getBoxLauncherScript(
    boxId: string,
    targetOs: 'linux' | 'darwin' | 'win32'
  ): { fileName: string; content: string } {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    return buildLauncherScript({
      boxName: box.name,
      boxRoot,
      sandboxHome: path.join(boxRoot, 'home'),
      options: box.options,
      targetOs,
    });
  }

  public listBoxes(): Array<
    SandboxConfig & {
      runningCount: number;
      fileCount: number;
      sizeBytes: number;
      snapshotCount: number;
    }
  > {
    this.refreshProcessMetrics();
    return this.state.boxes.map((box) => {
      const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
      const { fileCount, totalBytes } = this.getCachedDirStats(boxRoot);
      const runningCount = Array.from(this.liveProcesses.values()).filter(
        (p) =>
          p.meta.boxId === box.id &&
          (p.meta.status === 'running' || p.meta.status === 'suspended')
      ).length;
      const snapshotCount = this.state.snapshots.filter((s) => s.boxId === box.id).length;

      return {
        ...box,
        runningCount,
        fileCount,
        sizeBytes: totalBytes,
        snapshotCount,
      };
    });
  }

  public createBox(input: {
    name: string;
    preset: BoxPreset;
    group: string;
    copyFromBoxId?: string;
  }): SandboxConfig {
    const cleanName = assertSafeId(input.name.trim(), 'Sandbox name');
    if (this.state.boxes.some((b) => b.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new Error(`Sandbox "${cleanName}" already exists.`);
    }

    const now = new Date().toISOString();
    let options = buildPresetOptions(input.preset, input.group.trim() || 'Ungrouped');

    if (input.copyFromBoxId) {
      const source = this.state.boxes.find((b) => b.id === input.copyFromBoxId);
      if (!source) {
        throw new Error(`Sandbox "${input.copyFromBoxId}" not found.`);
      }
      options = {
        ...JSON.parse(JSON.stringify(source.options)) as BoxOptions,
        group: input.group.trim() || source.options.group,
      };
    }

    const box: SandboxConfig = {
      id: cleanName,
      name: cleanName,
      createdAt: now,
      updatedAt: now,
      options,
    };

    this.ensureBoxSkeleton(box.name);
    this.state.boxes.push(box);
    this.appendSbieMessage('SBIE1402', 'info', box.name, `Created sandbox [${box.name}] using preset "${options.preset}".`);
    this.saveState();
    this.syncIniToDisk();
    return box;
  }

  public renameBox(boxId: string, newName: string): SandboxConfig {
    assertSafeId(boxId, 'Sandbox ID');
    const cleanNew = assertSafeId(newName.trim(), 'New sandbox name');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    if (box.id === 'DefaultBox') {
      throw new Error('DefaultBox cannot be renamed.');
    }
    if (
      cleanNew.toLowerCase() !== box.name.toLowerCase() &&
      this.state.boxes.some((b) => b.name.toLowerCase() === cleanNew.toLowerCase())
    ) {
      throw new Error(`Sandbox "${cleanNew}" already exists.`);
    }

    const oldName = box.name;
    this.terminateBox(boxId);

    const oldBoxDir = assertConfinedPath(BOXES_DIR, oldName);
    const newBoxDir = assertConfinedPath(BOXES_DIR, cleanNew);
    if (oldBoxDir !== newBoxDir && fs.existsSync(oldBoxDir)) {
      fs.renameSync(oldBoxDir, newBoxDir);
    }
    const oldSnapDir = assertConfinedPath(SNAPSHOTS_DIR, oldName);
    const newSnapDir = assertConfinedPath(SNAPSHOTS_DIR, cleanNew);
    if (oldSnapDir !== newSnapDir && fs.existsSync(oldSnapDir)) {
      fs.renameSync(oldSnapDir, newSnapDir);
    }

    box.id = cleanNew;
    box.name = cleanNew;
    box.updatedAt = new Date().toISOString();
    for (const s of this.state.snapshots) {
      if (s.boxId === boxId) s.boxId = cleanNew;
    }
    for (const t of this.state.traces) {
      if (t.boxId === boxId) {
        t.boxId = cleanNew;
        t.boxName = cleanNew;
      }
    }
    for (const r of this.state.recoveryHistory) {
      if (r.boxId === boxId) {
        r.boxId = cleanNew;
        r.boxName = cleanNew;
      }
    }
    for (const a of this.state.apiLogs) {
      if (a.boxId === boxId) {
        a.boxId = cleanNew;
        a.boxName = cleanNew;
      }
    }
    for (const rec of this.liveProcesses.values()) {
      if (rec.meta.boxId === boxId) {
        rec.meta.boxId = cleanNew;
        rec.meta.boxName = cleanNew;
      }
    }

    this.ensureBoxSkeleton(box.name);
    this.appendSbieMessage('SBIE1404', 'info', box.name, `Renamed sandbox [${oldName}] -> [${box.name}].`);
    this.saveState();
    this.syncIniToDisk();
    return box;
  }

  public verifyServiceAndDriver(): {
    serviceName: string;
    connected: boolean;
    activeEngine: string;
    capabilities: HostPlatformInfo['isolationCapabilities'];
  } {
    this.capabilities = detectIsolationCapabilities();
    const backend = selectBackend(this.capabilities);
    const connected = backend !== 'none';
    this.appendSbieMessage(
      'SBIE1406',
      connected ? 'info' : 'warning',
      'System',
      connected
        ? `Isolation backend verified: ${this.capabilities.activeEngine}.`
        : 'No kernel isolation backend is available on this host; processes run with directory and environment containment only.'
    );
    return {
      serviceName: connected ? BACKEND_LABELS[backend] : 'No isolation service available',
      connected,
      activeEngine: this.capabilities.activeEngine,
      capabilities: this.capabilities,
    };
  }

  public resetConfigToDefaults(): void {
    this.terminateAll();
    this.initializedBoxes.clear();
    const now = new Date().toISOString();
    const defaultBoxes: SandboxConfig[] = [
      { id: 'DefaultBox', name: 'DefaultBox', createdAt: now, updatedAt: now, options: buildPresetOptions('standard', 'Ungrouped') },
      { id: 'BrowserVault', name: 'BrowserVault', createdAt: now, updatedAt: now, options: buildPresetOptions('privacy-enhanced', 'Browsers') },
      { id: 'MalwareLab', name: 'MalwareLab', createdAt: now, updatedAt: now, options: buildPresetOptions('security-hardened', 'Untrusted & Testing') },
      { id: 'AppCompatBox', name: 'AppCompatBox', createdAt: now, updatedAt: now, options: buildPresetOptions('app-compartment', 'Workspaces') },
    ];
    this.state.boxes = defaultBoxes;
    for (const b of defaultBoxes) {
      this.ensureBoxSkeleton(b.name);
    }
    // "Reset configuration to factory defaults" has to reset the global section of
    // Sandboxie.ini too, and must not leave the directories and snapshots of removed
    // boxes behind where a later box with the same name would inherit them.
    this.state.globalSettings = { ...DEFAULT_GLOBAL_SETTINGS };
    const keep = new Set(defaultBoxes.map((b) => b.name));
    this.state.snapshots = this.state.snapshots.filter((s) => keep.has(s.boxId));
    for (const [dir, label] of [
      [BOXES_DIR, 'box'],
      [SNAPSHOTS_DIR, 'snapshot'],
    ] as const) {
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || keep.has(entry.name)) continue;
        fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
        this.appendSbieMessage(
          'SBIE1408',
          'info',
          'System',
          `Removed orphaned ${label} directory "${entry.name}" during configuration reset.`
        );
      }
    }
    this.invalidateCaches();
    this.appendSbieMessage('SBIE1408', 'info', 'System', 'Reset Sandboxie.ini configuration to factory defaults.');
    this.saveState();
    this.syncIniToDisk();
  }

  public duplicateBox(sourceId: string, newName: string): SandboxConfig {
    assertSafeId(sourceId, 'Source sandbox');
    const source = this.state.boxes.find((b) => b.id === sourceId);
    if (!source) throw new Error(`Sandbox "${sourceId}" not found.`);
    return this.createBox({
      name: newName,
      preset: source.options.preset,
      group: source.options.group,
      copyFromBoxId: source.id,
    });
  }

  public updateBoxOptions(boxId: string, patch: Partial<BoxOptions>): SandboxConfig {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);

    // Strict validation: an unchecked merge used to let wrong-typed values into
    // engine state and Sandboxie.ini, which could corrupt the INI or stop the
    // engine from starting on the next launch.
    const sanitized = validateBoxOptionsPatch(patch);

    box.options = {
      ...box.options,
      ...sanitized,
    };
    box.updatedAt = new Date().toISOString();
    this.saveState();
    this.syncIniToDisk();
    return box;
  }

  /**
   * THE BOX A PROGRAM IS FORCED INTO.
   *
   * The two global switches that move a program into another box: one for a
   * program that lives on a removable volume, and one for a program that
   * carries the mark of a download.
   */
  private forcedTargetBox(
    box: SandboxConfig,
    binPath: string | null
  ): { box: SandboxConfig; reason: string } | null {
    if (!binPath) return null;
    const g = this.state.globalSettings;
    if (g.forceUsbDrives && isRemovableVolumePath(binPath)) {
      const target = this.state.boxes.find((b) => b.name === g.usbSandbox);
      if (target) return { box: target, reason: 'ForceUsbDrives' };
    }
    if (g.forceMarkOfTheWeb && hasQuarantineAttribute(binPath)) {
      const target = this.state.boxes.find((b) => b.name === g.markOfTheWebBox);
      if (target) return { box: target, reason: 'ForceMarkOfTheWeb' };
    }
    return null;
  }

  /**
   * THE HOOK COMMANDS OF A BOX.
   *
   * They are the children the box spawns, and with "BlockUnboxedChildren"
   * they are not spawned unboxed: they run inside the box's own confinement,
   * with the box's home as their working directory and no host secrets in
   * their environment.
   */
  private runHookCommands(
    box: SandboxConfig,
    hookType: 'OnBoxTerminate' | 'OnBoxDelete',
    commands: string[]
  ): void {
    if (!commands || commands.length === 0) return;
    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    const sbieCode = hookType === 'OnBoxTerminate' ? 'SBIE1418' : 'SBIE1419';

    for (const rawCmd of commands) {
      const tokens = tokenizeCommand(rawCmd.trim());
      if (tokens.length === 0) continue;
      const baseBin = path.basename(tokens[0]);
      const args = tokens.slice(1);
      if (!ALLOWED_EXECUTABLES.has(baseBin)) {
        this.appendSbieMessage(
          sbieCode,
          'warning',
          box.name,
          `Skipped ${hookType} trigger "${baseBin}" in [${box.name}]: not in permitted runtime allowlist.`
        );
        continue;
      }

      try {
        const confined = this.state.globalSettings.blockUnboxedChildren;
        const hookEnv: NodeJS.ProcessEnv = {
          PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
          USER: confined ? 'sandboxed' : (process.env.USER ?? 'sandboxed'),
          LANG: 'C.UTF-8',
          SANDBOXIE_BOX: box.name,
          SANDBOXIE_ROOT: boxRoot,
          SANDBOXIE_TRIGGER: hookType,
        };
        const sandboxHome = path.join(boxRoot, 'home');
        const plan = confined
          ? planIsolation({
              boxName: box.name,
              boxRoot,
              sandboxHome,
              options: box.options,
              globalSettings: this.state.globalSettings,
              bin: baseBin,
              args,
              capabilities: this.capabilities,
            })
          : null;
        const child = spawn(plan ? plan.bin : baseBin, plan ? plan.args : args, {
          cwd: confined ? sandboxHome : DATA_ROOT,
          env: hookEnv,
          shell: false,
          stdio: 'ignore',
        });
        child.unref();
        this.appendTrace({
          boxId: box.id,
          boxName: box.name,
          pid: child.pid ?? 0,
          processName: baseBin,
          category: 'process',
          subsystemCode: 'TR',
          operation: hookType,
          target: rawCmd,
          decision: 'allowed',
          ruleApplied: confined ? `${hookType} confined trigger` : `${hookType} host trigger`,
        });
        this.appendSbieMessage(
          sbieCode,
          'info',
          box.name,
          confined
            ? `Triggered ${hookType} for [${box.name}] (${baseBin}), confined in the box.`
            : `Triggered ${hookType} for [${box.name}] (${baseBin}).`
        );
      } catch (err) {
        this.appendSbieMessage(
          sbieCode,
          'warning',
          box.name,
          `Failed ${hookType} in [${box.name}]: ${(err as Error).message}`
        );
      }
    }
  }

  public deleteBox(boxId: string): void {
    assertSafeId(boxId, 'Sandbox ID');
    const idx = this.state.boxes.findIndex((b) => b.id === boxId);
    if (idx === -1) throw new Error(`Sandbox "${boxId}" not found.`);
    const targetBox = this.state.boxes[idx];
    if (targetBox.options.neverDelete) {
      throw new Error(`Sandbox "${boxId}" is protected by NeverDelete=y.`);
    }
    this.terminateBox(boxId);
    this.initializedBoxes.delete(boxId);
    this.runHookCommands(targetBox, 'OnBoxDelete', targetBox.options.onBoxDeleteCommands);

    const boxName = targetBox.name;
    this.state.boxes.splice(idx, 1);
    this.state.snapshots = this.state.snapshots.filter((s) => s.boxId !== boxId);
    this.appendSbieMessage('SBIE1403', 'info', boxName, `Removed sandbox [${boxName}].`);
    this.saveState();
    this.syncIniToDisk();

    const boxRoot = assertConfinedPath(BOXES_DIR, boxName);
    if (fs.existsSync(boxRoot)) {
      fs.rmSync(boxRoot, { recursive: true, force: true });
    }
    const snapRoot = assertConfinedPath(SNAPSHOTS_DIR, boxName);
    if (fs.existsSync(snapRoot)) {
      fs.rmSync(snapRoot, { recursive: true, force: true });
    }
    this.invalidateCaches();
  }

  public emptyBox(boxId: string): void {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    if (box.options.neverDelete) {
      throw new Error(`Sandbox "${boxId}" is protected by NeverDelete=y.`);
    }
    this.terminateBox(boxId);
    this.initializedBoxes.delete(box.id);
    this.runHookCommands(box, 'OnBoxDelete', box.options.onBoxDeleteCommands);

    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    if (fs.existsSync(boxRoot)) {
      fs.rmSync(boxRoot, { recursive: true, force: true });
    }
    this.ensureBoxSkeleton(box.name);
    this.invalidateCaches();

    this.appendTrace({
      boxId: box.id,
      boxName: box.name,
      pid: 0,
      processName: 'SandMan',
      category: 'file',
      subsystemCode: 'FA',
      operation: 'DeleteSandboxContents',
      target: boxRoot,
      decision: 'allowed',
      ruleApplied: 'Manual Box Purge',
    });
    this.appendSbieMessage('SBIE1302', 'info', box.name, `Emptied all sandboxed files in [${box.name}].`);
  }

  public exportBoxBundle(boxId: string): ExportedBoxBundle {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    // Exports must never be served from the short-lived listing cache.
    const entries = this.collectFilesForBox(box, true);
    const files: ExportedBoxBundle['files'] = [];
    let accumulated = 0;
    let skippedFiles = 0;

    for (const entry of entries) {
      if (entry.sizeBytes > 262144 || accumulated + entry.sizeBytes > 1048576) {
        skippedFiles += 1;
        continue;
      }
      let target: string;
      try {
        target = assertConfinedRealPath(boxRoot, entry.relativePath);
      } catch {
        // A link that resolves outside the box is never exported.
        skippedFiles += 1;
        continue;
      }
      const stat = lstatOrNull(target);
      if (!stat || !stat.isFile()) {
        skippedFiles += 1;
        continue;
      }
      const buf = fs.readFileSync(target);
      files.push({
        relativePath: entry.relativePath,
        contentBase64: buf.toString('base64'),
        sizeBytes: buf.byteLength,
      });
      accumulated += buf.byteLength;
    }

    this.appendSbieMessage(
      'SBIE1416',
      skippedFiles > 0 ? 'warning' : 'info',
      box.name,
      `Exported box bundle for [${box.name}] (${files.length} file(s), ${skippedFiles} skipped by size or link policy).`
    );

    return {
      schema: 'caprivesands.box.v1',
      exportedAt: new Date().toISOString(),
      boxName: box.name,
      options: JSON.parse(JSON.stringify(box.options)) as BoxOptions,
      files,
      skippedFiles,
    };
  }

  public importBoxBundle(bundle: ExportedBoxBundle, overrideName?: string): SandboxConfig {
    if (!bundle || bundle.schema !== 'caprivesands.box.v1' || !bundle.options) {
      throw new Error('Invalid box archive format. Expected schema "caprivesands.box.v1".');
    }
    const desiredName = (overrideName?.trim() || bundle.boxName || 'ImportedBox').trim();
    const cleanName = assertSafeId(desiredName, 'Imported sandbox name');
    if (this.state.boxes.some((b) => b.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new Error(`Sandbox "${cleanName}" already exists.`);
    }

    const migratedOptions = this.migrateBoxOptions(
      bundle.options,
      bundle.options.preset ?? 'standard',
      bundle.options.group ?? 'Ungrouped'
    );

    const now = new Date().toISOString();
    const box: SandboxConfig = {
      id: cleanName,
      name: cleanName,
      createdAt: now,
      updatedAt: now,
      options: migratedOptions,
    };

    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    this.ensureBoxSkeleton(box.name);

    let importedCount = 0;
    if (Array.isArray(bundle.files)) {
      for (const fileItem of bundle.files.slice(0, 200)) {
        if (!fileItem || typeof fileItem.relativePath !== 'string' || typeof fileItem.contentBase64 !== 'string') {
          continue;
        }
        const dest = assertConfinedPath(boxRoot, fileItem.relativePath);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const rawBuf = Buffer.from(fileItem.contentBase64, 'base64');
        if (rawBuf.byteLength <= 524288) {
          fs.writeFileSync(dest, rawBuf);
          importedCount += 1;
        }
      }
    }

    this.state.boxes.push(box);
    this.invalidateCaches();
    this.appendSbieMessage(
      'SBIE1417',
      'info',
      box.name,
      `Imported sandbox [${box.name}] (${importedCount} file(s) restored).`
    );
    this.saveState();
    this.syncIniToDisk();
    return box;
  }

  public emptyAllIdleBoxes(): number {
    let emptied = 0;
    const runningSet = new Set(
      Array.from(this.liveProcesses.values())
        .filter((p) => p.meta.status === 'running' || p.meta.status === 'suspended')
        .map((p) => p.meta.boxId)
    );
    for (const box of this.state.boxes) {
      if (!runningSet.has(box.id) && !box.options.neverDelete) {
        this.emptyBox(box.id);
        emptied += 1;
      }
    }
    return emptied;
  }

  public listBoxFiles(boxId: string): SandboxFileEntry[] {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    return this.collectFilesForBox(box);
  }

  public listAllBoxFiles(): SandboxFileEntry[] {
    const all: SandboxFileEntry[] = [];
    for (const box of this.state.boxes) {
      all.push(...this.collectFilesForBox(box));
    }
    return all.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  private collectFilesForBox(box: SandboxConfig, forceRefresh = false): SandboxFileEntry[] {
    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    const cached = this.fileListCache.get(box.id);
    if (!forceRefresh && cached && Date.now() - cached.at < 500) return cached.files;
    const results: SandboxFileEntry[] = [];

    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        const rel = path.relative(boxRoot, full).replace(/\\/g, '/');
        if (rel === 'reg/RegHive.ini') continue;
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        // Only regular files are listable: symbolic links (which may point outside
        // the box) and FIFOs/sockets are skipped, and `lstat` keeps a broken link
        // from throwing and breaking the whole listing.
        if (!entry.isFile()) continue;
        const stat = lstatOrNull(full);
        if (!stat) continue;
        const isUserArea =
          rel.includes('/Downloads/') ||
          rel.includes('/Documents/') ||
          rel.includes('/Desktop/') ||
          rel.startsWith('home/');
        results.push({
          boxId: box.id,
          boxName: box.name,
          relativePath: rel,
          name: entry.name,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          isDirectory: false,
          recoveryEligible: isUserArea,
        });
      }
    };

    walk(boxRoot);
    const sorted = results.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    this.fileListCache.set(box.id, { at: Date.now(), files: sorted });
    return sorted;
  }

  public readBoxFile(boxId: string, relativePath: string): { absolutePath: string; preview: string } {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    const target = assertConfinedRealPath(boxRoot, relativePath);
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      throw new Error('File not found in sandbox.');
    }
    // Only regular files: reading a FIFO would block the whole server process.
    if (!stat.isFile()) {
      throw new Error('Only regular files can be previewed.');
    }

    // Read at most the preview window instead of loading the entire file.
    const previewBytes = 8192;
    const fd = fs.openSync(target, 'r');
    try {
      const buffer = Buffer.alloc(Math.min(previewBytes, stat.size));
      const bytesRead = buffer.length > 0 ? fs.readSync(fd, buffer, 0, buffer.length, 0) : 0;
      return { absolutePath: target, preview: buffer.subarray(0, bytesRead).toString('utf-8') };
    } finally {
      fs.closeSync(fd);
    }
  }

  public recoverFile(boxId: string, relativePath: string, deleteOriginal: boolean): { recoveredTo: string } {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    const src = assertConfinedRealPath(boxRoot, relativePath);
    const srcStat = fs.statSync(src);
    if (srcStat.isDirectory() || !srcStat.isFile()) {
      throw new Error('Invalid or missing sandbox file.');
    }

    const sizeBytes = srcStat.size;
    const baseName = path.basename(src);
    const configuredRoot = this.state.globalSettings.defaultRecoveryFolder;
    const recoveryRoot =
      typeof configuredRoot === 'string' && path.isAbsolute(configuredRoot)
        ? configuredRoot
        : RECOVERED_DIR;
    const destDir = path.join(recoveryRoot, box.name);
    fs.mkdirSync(destDir, { recursive: true });
    let dest = path.join(destDir, baseName);
    // `lstat` rather than `existsSync`: a dangling symbolic link at the destination
    // would otherwise be followed and the recovered bytes written outside the
    // recovery folder.
    if (lstatOrNull(dest)) {
      const ext = path.extname(baseName);
      const stem = path.basename(baseName, ext);
      dest = path.join(destDir, `${stem}_${Date.now()}${ext}`);
    }

    if (deleteOriginal) {
      fs.renameSync(src, dest);
    } else {
      fs.copyFileSync(src, dest);
    }
    this.invalidateCaches();

    const rec: RecoveryRecord = {
      id: makeId('rec'),
      timestamp: new Date().toISOString(),
      boxId: box.id,
      boxName: box.name,
      fileName: baseName,
      sourcePath: relativePath,
      destinationPath: dest,
      sizeBytes,
      mode: deleteOriginal ? 'move' : 'copy',
    };
    this.state.recoveryHistory.unshift(rec);
    if (this.state.recoveryHistory.length > 200) {
      this.state.recoveryHistory.length = 200;
    }

    this.appendTrace({
      boxId: box.id,
      boxName: box.name,
      pid: 0,
      processName: 'SandManRecovery',
      category: 'file',
      subsystemCode: 'FA',
      operation: deleteOriginal ? 'RecoverAndMove' : 'RecoverCopy',
      target: `${relativePath} -> ${dest}`,
      decision: 'allowed',
      ruleApplied: 'User Approved File Recovery',
    });
    this.appendSbieMessage(
      'SBIE2101',
      'info',
      box.name,
      `Recovered "${baseName}" (${sizeBytes} bytes) to host path.`
    );

    return { recoveredTo: dest };
  }

  public deleteBoxFile(boxId: string, relativePath: string): void {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    const target = assertConfinedPath(boxRoot, relativePath);
    const stat = lstatOrNull(target);
    if (!stat || !stat.isFile()) {
      throw new Error('Invalid or missing sandbox file.');
    }
    fs.rmSync(target, { force: true });
    this.invalidateCaches();
  }

  public listSnapshots(boxId: string): SnapshotInfo[] {
    assertSafeId(boxId, 'Sandbox ID');
    return this.state.snapshots
      .filter((s) => s.boxId === boxId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public createSnapshot(boxId: string, name: string, description: string): SnapshotInfo {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);

    const snapId = makeId('snap');
    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    const snapDir = assertConfinedPath(SNAPSHOTS_DIR, path.join(box.name, snapId));
    copyDirRecursive(boxRoot, snapDir);
    const { fileCount, totalBytes } = getDirStats(snapDir);

    for (const s of this.state.snapshots) {
      if (s.boxId === boxId) s.isActive = false;
    }

    const snap: SnapshotInfo = {
      id: snapId,
      boxId,
      name: name.trim() || `Snapshot ${new Date().toLocaleTimeString()}`,
      description: description.trim() || 'Incremental filesystem and registry checkpoint',
      createdAt: new Date().toISOString(),
      fileCount,
      totalBytes,
      isActive: true,
    };

    this.state.snapshots.push(snap);
    this.appendTrace({
      boxId: box.id,
      boxName: box.name,
      pid: 0,
      processName: 'SnapshotManager',
      category: 'file',
      subsystemCode: 'FA',
      operation: 'CreateSnapshot',
      target: snap.name,
      decision: 'allowed',
    });
    this.appendSbieMessage('SBIE1410', 'info', box.name, `Captured snapshot "${snap.name}".`);
    this.saveState();
    return snap;
  }

  public renameSnapshot(boxId: string, snapshotId: string, newName: string): SnapshotInfo {
    assertSafeId(boxId, 'Sandbox ID');
    assertSafeId(snapshotId, 'Snapshot ID');
    const snap = this.state.snapshots.find((s) => s.boxId === boxId && s.id === snapshotId);
    if (!snap) throw new Error('Snapshot not found.');
    snap.name = newName.trim() || snap.name;
    this.saveState();
    return snap;
  }

  public restoreSnapshot(boxId: string, snapshotId: string): SnapshotInfo {
    assertSafeId(boxId, 'Sandbox ID');
    assertSafeId(snapshotId, 'Snapshot ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    const snap = this.state.snapshots.find((s) => s.boxId === boxId && s.id === snapshotId);
    if (!snap) throw new Error(`Snapshot "${snapshotId}" not found.`);

    this.terminateBox(boxId);

    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    const snapDir = assertConfinedPath(SNAPSHOTS_DIR, path.join(box.name, snap.id));
    if (!fs.existsSync(snapDir)) {
      throw new Error('Snapshot archive missing from disk.');
    }

    fs.rmSync(boxRoot, { recursive: true, force: true });
    copyDirRecursive(snapDir, boxRoot);
    this.invalidateCaches();

    for (const s of this.state.snapshots) {
      if (s.boxId === boxId) s.isActive = s.id === snapshotId;
    }

    this.appendTrace({
      boxId: box.id,
      boxName: box.name,
      pid: 0,
      processName: 'SnapshotManager',
      category: 'file',
      subsystemCode: 'FA',
      operation: 'RestoreSnapshot',
      target: snap.name,
      decision: 'allowed',
    });
    this.appendSbieMessage('SBIE1411', 'info', box.name, `Restored [${box.name}] to snapshot "${snap.name}".`);
    this.saveState();
    return snap;
  }

  public deleteSnapshot(boxId: string, snapshotId: string): void {
    assertSafeId(boxId, 'Sandbox ID');
    assertSafeId(snapshotId, 'Snapshot ID');
    const idx = this.state.snapshots.findIndex((s) => s.boxId === boxId && s.id === snapshotId);
    if (idx === -1) throw new Error('Snapshot not found.');
    const [removed] = this.state.snapshots.splice(idx, 1);
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (box) {
      const snapDir = assertConfinedPath(SNAPSHOTS_DIR, path.join(box.name, removed.id));
      if (fs.existsSync(snapDir)) {
        fs.rmSync(snapDir, { recursive: true, force: true });
      }
    }
    this.saveState();
  }

  public spawnProcess(
    boxId: string,
    commandInput: string,
    explicitArgs: string[] = [],
    skipAutoExec = false,
    onExit?: (meta: SandboxProcess) => void
  ): SandboxProcess {
    assertSafeId(boxId, 'Sandbox ID');
    let box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);
    if (!box.options.enabled) {
      this.appendSbieMessage('SBIE1301', 'error', box.name, `Blocked launch in disabled sandbox [${box.name}].`);
      throw new Error(`Sandbox "${box.name}" is currently disabled.`);
    }

    let bin = commandInput.trim();
    let args = explicitArgs;
    if (args.length === 0) {
      const tokens = tokenizeCommand(bin);
      if (tokens.length === 0) {
        throw new Error('Command cannot be empty.');
      }
      bin = tokens[0];
      args = tokens.slice(1);
    }

    const baseBin = path.basename(bin);
    // A program that is named by its path is that program. The path was
    // dropped before, so "/Volumes/USB/sleep" ran the "sleep" the PATH found.
    const binPath = path.isAbsolute(bin) && fs.existsSync(bin) ? path.resolve(bin) : null;

    // The global switches that redirect a program into another box.
    const forced = this.forcedTargetBox(box, binPath);
    let forcedReason: string | null = null;
    if (forced && forced.box.id !== box.id) {
      this.appendSbieMessage(
        'SBIE1309',
        'info',
        forced.box.name,
        `Program "${baseBin}" was redirected into [${forced.box.name}] by ${forced.reason}.`
      );
      box = forced.box;
      forcedReason = `${forced.reason} -> ${box.name}`;
      if (!box.options.enabled) {
        this.appendSbieMessage(
          'SBIE1301',
          'error',
          box.name,
          `Blocked launch in disabled sandbox [${box.name}].`
        );
        throw new Error(`Sandbox "${box.name}" is currently disabled.`);
      }
    }

    // Enforce ProcessLimit if configured (> 0)
    const activeInBox = Array.from(this.liveProcesses.values()).filter(
      (r) =>
        r.meta.boxId === box.id &&
        (r.meta.status === 'running' || r.meta.status === 'suspended')
    ).length;
    if (box.options.processLimit > 0 && activeInBox >= box.options.processLimit) {
      this.appendTrace({
        boxId: box.id,
        boxName: box.name,
        pid: 0,
        processName: baseBin,
        category: 'process',
        subsystemCode: 'PD',
        operation: 'StartProcessLimitCheck',
        target: `${baseBin} (${activeInBox}/${box.options.processLimit})`,
        decision: 'blocked',
        ruleApplied: `ProcessLimit=${box.options.processLimit}`,
      });
      this.appendApiLog({
        boxId: box.id,
        boxName: box.name,
        pid: 0,
        processName: baseBin,
        apiName: 'CreateProcessIsolated',
        arguments: `Image=${baseBin}, ProcessLimit=${box.options.processLimit}`,
        returnStatus: 'STATUS_QUOTA_EXCEEDED (ProcessLimit)',
      });
      this.appendSbieMessage(
        'SBIE2214',
        'warning',
        box.name,
        `Blocked "${baseBin}" in [${box.name}]: ProcessLimit=${box.options.processLimit} active process(es) reached.`
      );
      throw new Error(
        `ProcessLimit (${box.options.processLimit}) reached in [${box.name}]. Wait for running processes to exit or increase the limit.`
      );
    }

    // Enforce Start/Run Access policy before checking runtime allowlist
    if (box.options.startRunMode === 'allow-only') {
      const permitted = box.options.allowedPrograms.some((p) => matchProgramPattern(baseBin, p));
      if (!permitted) {
        this.appendTrace({
          boxId: box.id,
          boxName: box.name,
          pid: 0,
          processName: baseBin,
          category: 'process',
          subsystemCode: 'PD',
          operation: 'StartProcessCheck',
          target: baseBin,
          decision: 'blocked',
          ruleApplied: 'Start/Run Allowlist (allow-only)',
        });
        this.appendApiLog({
          boxId: box.id,
          boxName: box.name,
          pid: 0,
          processName: baseBin,
          apiName: 'CreateProcessIsolated',
          arguments: `Image=${baseBin}, Mode=allow-only`,
          returnStatus: 'STATUS_ACCESS_DENIED (Start/Run Policy)',
        });
        if (box.options.notifyStartRunDenied) {
          this.appendSbieMessage(
            'SBIE1308',
            'warning',
            box.name,
            `Program "${baseBin}" cannot start because Start/Run Access is restricted to allowlisted executables.`
          );
        }
        throw new Error(`Program "${baseBin}" is blocked by Start/Run Allowlist policy in [${box.name}].`);
      }
    } else if (box.options.startRunMode === 'block-listed') {
      const denied = box.options.blockedPrograms.some((p) => matchProgramPattern(baseBin, p));
      if (denied) {
        this.appendTrace({
          boxId: box.id,
          boxName: box.name,
          pid: 0,
          processName: baseBin,
          category: 'process',
          subsystemCode: 'PD',
          operation: 'StartProcessCheck',
          target: baseBin,
          decision: 'blocked',
          ruleApplied: `BlockStartProcess=${baseBin}`,
        });
        this.appendApiLog({
          boxId: box.id,
          boxName: box.name,
          pid: 0,
          processName: baseBin,
          apiName: 'CreateProcessIsolated',
          arguments: `Image=${baseBin}, Mode=block-listed`,
          returnStatus: 'STATUS_ACCESS_DENIED (Blocked Program)',
        });
        if (box.options.notifyStartRunDenied) {
          this.appendSbieMessage(
            'SBIE1308',
            'warning',
            box.name,
            `Program "${baseBin}" blocked by Start/Run Access blocklist in [${box.name}].`
          );
        }
        throw new Error(`Program "${baseBin}" is blocked by Start/Run Blocklist in [${box.name}].`);
      }
    }

    if (!ALLOWED_EXECUTABLES.has(baseBin)) {
      if (box.options.notifyStartRunDenied) {
        this.appendSbieMessage(
          'SBIE1308',
          'warning',
          box.name,
          `Program "${baseBin}" blocked by runtime allowlist. Permitted runtimes: ${Array.from(ALLOWED_EXECUTABLES).join(', ')}.`
        );
      }
      throw new Error(
        `Executable "${baseBin}" is not in the permitted runtime allowlist (${Array.from(ALLOWED_EXECUTABLES).join(', ')}).`
      );
    }

    if (!skipAutoExec && !this.initializedBoxes.has(box.id)) {
      this.initializedBoxes.add(box.id);
      if (box.options.autoExecCommands.length > 0) {
        for (const aeCmd of box.options.autoExecCommands) {
          try {
            const aeProc = this.spawnProcess(box.id, aeCmd, [], true);
            this.appendSbieMessage(
              'SBIE1415',
              'info',
              box.name,
              `AutoExec initialized [${box.name}] with PID ${aeProc.pid} (${aeCmd}).`
            );
          } catch (err) {
            this.appendSbieMessage(
              'SBIE1415',
              'warning',
              box.name,
              `AutoExec failed in [${box.name}] for "${aeCmd}": ${(err as Error).message}`
            );
          }
        }
      }
    }

    const boxRoot = assertConfinedPath(BOXES_DIR, box.name);
    const sandboxHome = path.join(boxRoot, 'home');
    const sandboxDownloads = path.join(boxRoot, 'drive', 'C', 'Users', 'Sandboxed', 'Downloads');
    const sandboxDocuments = path.join(boxRoot, 'drive', 'C', 'Users', 'Sandboxed', 'Documents');
    const sandboxTmp = path.join(boxRoot, 'tmp');
    this.ensureBoxSkeleton(box.name);

    // Build minimal, zero-secret environment for sandboxed child
    const isolatedEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: sandboxHome,
      TMPDIR: sandboxTmp,
      TEMP: sandboxTmp,
      // Chromium's temp dir on macOS comes from NSTemporaryDirectory(), which ignores
      // TMPDIR; MAC_CHROMIUM_TMPDIR is the override it reads first, so its singleton
      // socket stays inside the box.
      // https://chromium.googlesource.com/chromium/src/+/main/base/files/file_util_apple.mm (read 2026-12-13)
      ...(process.platform === 'darwin' ? { MAC_CHROMIUM_TMPDIR: sandboxTmp } : {}),
      USER: 'sandboxed',
      LANG: 'C.UTF-8',
      SANDBOXIE_BOX: box.name,
      SANDBOXIE_ROOT: boxRoot,
      SANDBOXIE_DOWNLOADS: sandboxDownloads,
      SANDBOXIE_DOCUMENTS: sandboxDocuments,
      SANDBOXIE_DROP_RIGHTS: box.options.dropAdminRights ? '1' : '0',
      SANDBOXIE_PRIVACY_MODE: box.options.usePrivacyMode ? '1' : '0',
      SANDBOXIE_COPY_LIMIT_KB: String(box.options.copyLimitKb),
      SANDBOXIE_COPY_SILENT: box.options.copyLimitSilent ? '1' : '0',
      SANDBOXIE_RAW_DISK_READ: box.options.allowRawDiskRead ? '1' : '0',
      SANDBOXIE_CLOSE_SPOOLER: box.options.closePrintSpooler ? '1' : '0',
    };

    if (!box.options.allowNetworkAccess) {
      isolatedEnv.HTTP_PROXY = 'http://127.0.0.1:0';
      isolatedEnv.HTTPS_PROXY = 'http://127.0.0.1:0';
      isolatedEnv.NO_PROXY = '';
    } else if (box.options.proxyEnabled && box.options.proxyAddress) {
      isolatedEnv.HTTP_PROXY = `socks5://${box.options.proxyAddress}`;
      isolatedEnv.HTTPS_PROXY = `socks5://${box.options.proxyAddress}`;
    }

    const fullCommand = args.length > 0 ? `${baseBin} ${args.join(' ')}` : baseBin;
    const plan = planIsolation({
      boxName: box.name,
      boxRoot,
      sandboxHome,
      options: box.options,
      globalSettings: this.state.globalSettings,
      bin: binPath ?? baseBin,
      args,
      capabilities: this.capabilities,
    });
    if (forcedReason) {
      plan.enforced.push(`program redirected into [${box.name}] by ${forcedReason}`);
    }
    // Strict shell: false prevents shell command injection
    const child = spawn(plan.bin, plan.args, {
      cwd: sandboxHome,
      env: isolatedEnv,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const pid = child.pid ?? Math.floor(10000 + Math.random() * 50000);
    const meta: SandboxProcess = {
      pid,
      boxId: box.id,
      boxName: box.name,
      imageName: baseBin,
      command: fullCommand,
      status: 'running',
      exitCode: null,
      startedAt: new Date().toISOString(),
      cpuPercent: 0,
      memoryKb: 0,
      isolationBackend: plan.backendLabel,
      isolationEnforced: plan.enforced,
      isolationNotEnforced: plan.notEnforced,
      outputTail: [],
    };

    const record: LiveProcessRecord = { meta, child, exited: false };
    this.liveProcesses.set(pid, record);

    // "Alert Process Start" used to be a stored switch with no effect.
    if (this.state.globalSettings.alertProcessStart) {
      this.appendSbieMessage(
        'SBIE1300',
        'info',
        box.name,
        `Program [${baseBin}] started in [${box.name}] (PID ${pid}).`
      );
    }

    const forcePaused =
      this.state.globalSettings.disableForcedPrograms || box.options.disableForceRules;

    this.appendTrace({
      boxId: box.id,
      boxName: box.name,
      pid,
      processName: baseBin,
      category: 'process',
      subsystemCode: 'PA',
      operation: 'StartSandboxedProcess',
      target: fullCommand,
      decision: 'allowed',
      ruleApplied: `${box.options.usePrivacyMode ? 'UsePrivacyMode=y' : box.options.dropAdminRights ? 'DropAdminRights=y' : 'StandardToken'}${forcePaused ? ', ForcePaused' : ''}`,
    });

    if (box.options.apiTrace) {
      this.appendApiLog({
        boxId: box.id,
        boxName: box.name,
        pid,
        processName: baseBin,
        apiName: 'CreateProcessIsolated',
        arguments: `Image=${baseBin}, DropRights=${box.options.dropAdminRights}, Privacy=${box.options.usePrivacyMode}, RawDisk=${box.options.allowRawDiskRead}, CloseSpooler=${box.options.closePrintSpooler}, CopyLimit=${box.options.copyLimitKb}KB`,
        returnStatus: `STATUS_SUCCESS (PID ${pid})`,
      });
    }

    if (!box.options.allowNetworkAccess) {
      this.appendTrace({
        boxId: box.id,
        boxName: box.name,
        pid,
        processName: baseBin,
        category: 'network',
        subsystemCode: 'ND',
        operation: 'WFP_PolicyApply',
        target: '0.0.0.0/0:*',
        decision: 'blocked',
        ruleApplied: 'AllowNetworkAccess=n',
      });
      this.appendSbieMessage(
        'SBIE1307',
        'warning',
        box.name,
        `Process [${baseBin}] (${pid}) internet access blocked by box firewall.`
      );
    }

    // Chromium reports why it could not start on stderr, and the 40-line tail scrolls
    // past it, so the signature is matched as the chunks arrive.
    let chromiumStartFailure: 'own-sandbox' | 'socket-dir' | 'profile-dir' | null = null;
    const pushLine = (chunk: Buffer, prefix = '') => {
      const text = chunk.toString('utf-8');
      if (text.includes('aperitif: Failed to initialize sandbox')) chromiumStartFailure = 'own-sandbox';
      else if (text.includes('Failed to create socket directory')) chromiumStartFailure = 'socket-dir';
      else if (text.includes('Could not open singleton lock')) chromiumStartFailure = 'profile-dir';
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (const line of lines) {
        meta.outputTail.push(`${prefix}${line}`);
        if (meta.outputTail.length > 40) meta.outputTail.shift();
      }
    };

    child.stdout?.on('data', (d: Buffer) => pushLine(d));
    child.stderr?.on('data', (d: Buffer) => pushLine(d, '[stderr] '));

    child.on('exit', (code) => {
      if (meta.status === 'running' || meta.status === 'suspended') {
        meta.status = 'exited';
      }
      meta.exitCode = code;
      meta.cpuPercent = 0;
      record.child = null;
      record.exited = true;
      // The child may have created or removed files while it ran.
      this.invalidateCaches();

      // A Chromium-based program dies here in three ways the box can explain.
      if (chromiumStartFailure === 'own-sandbox') {
        this.appendSbieMessage(
          'SBIE1310',
          'warning',
          box.name,
          `Program [${baseBin}] could not start inside the box: its own sandbox cannot initialise inside a box. Start it with its sandbox disabled (--no-sandbox).`
        );
      } else if (chromiumStartFailure === 'socket-dir') {
        this.appendSbieMessage(
          'SBIE1310',
          'warning',
          box.name,
          `Program [${baseBin}] could not start inside the box: its singleton socket directory is outside the box.`
        );
      } else if (chromiumStartFailure === 'profile-dir') {
        this.appendSbieMessage(
          'SBIE1310',
          'warning',
          box.name,
          `Program [${baseBin}] could not start inside the box: its profile directory is the host's ~/Library, which the box denies. Start it with a profile directory inside the box (--user-data-dir).`
        );
      }

      this.appendTrace({
        boxId: box.id,
        boxName: box.name,
        pid,
        processName: baseBin,
        category: 'process',
        subsystemCode: 'PA',
        operation: 'ExitSandboxedProcess',
        target: `Exit code ${code ?? 0}`,
        decision: 'allowed',
      });

      onExit?.(meta);

      // Enforce LeaderProcess: if exiting binary is a leader and no other active leader remains, stop remaining processes in box
      const exitedIsLeader = box.options.leaderPrograms.some((pat) =>
        matchProgramPattern(baseBin, pat)
      );
      if (exitedIsLeader) {
        const otherLeaderRunning = Array.from(this.liveProcesses.values()).some(
          (r) =>
            r.meta.boxId === box.id &&
            (r.meta.status === 'running' || r.meta.status === 'suspended') &&
            box.options.leaderPrograms.some((pat) => matchProgramPattern(r.meta.imageName, pat))
        );
        if (!otherLeaderRunning) {
          const killed = this.terminateBox(box.id);
          if (killed > 0) {
            this.appendSbieMessage(
              'SBIE1304',
              'info',
              box.name,
              `Leader process [${baseBin}] exited; terminated ${killed} remaining process(es).`
            );
          }
        }
      }

      // Enforce LingerProcess: if only lingering processes remain active, terminate them automatically
      const remaining = Array.from(this.liveProcesses.values()).filter(
        (r) =>
          r.meta.boxId === box.id &&
          (r.meta.status === 'running' || r.meta.status === 'suspended')
      );
      if (
        remaining.length > 0 &&
        box.options.lingerPrograms.length > 0 &&
        remaining.every((r) =>
          box.options.lingerPrograms.some((pat) => matchProgramPattern(r.meta.imageName, pat))
        )
      ) {
        const cleaned = this.terminateBox(box.id);
        if (cleaned > 0) {
          this.appendSbieMessage(
            'SBIE1305',
            'info',
            box.name,
            `All primary programs exited; cleaned up ${cleaned} lingering helper process(es).`
          );
        }
      }

      // Handle OnBoxTerminate and AutoDelete=y when all processes in box finish
      const anyStillRunning = Array.from(this.liveProcesses.values()).some(
        (r) =>
          r.meta.boxId === box.id &&
          (r.meta.status === 'running' || r.meta.status === 'suspended')
      );
      if (!anyStillRunning && !skipAutoExec) {
        this.runHookCommands(box, 'OnBoxTerminate', box.options.onBoxTerminateCommands);
      }
      if (!anyStillRunning && box.options.autoDelete && !box.options.neverDelete) {
        try {
          const rDir = assertConfinedPath(BOXES_DIR, box.name);
          fs.rmSync(rDir, { recursive: true, force: true });
          this.ensureBoxSkeleton(box.name);
          this.invalidateCaches();
          this.appendSbieMessage('SBIE1303', 'info', box.name, `Auto-deleted contents of [${box.name}] on exit.`);
        } catch {
          // ignore
        }
      }
    });

    child.on('error', (err) => {
      meta.status = 'exited';
      meta.exitCode = 1;
      meta.outputTail.push(`[error] ${err.message}`);
      record.child = null;
      record.exited = true;
      onExit?.(meta);
    });

    return meta;
  }

  public runIsolationProbe(
    boxId: string,
    probe:
      | 'file-artifact'
      | 'blocked-ssh'
      | 'network-check'
      | 'registry-write'
      | 'browser-session'
      | 'email-client'
      | 'shell-session'
  ): SandboxProcess {
    assertSafeId(boxId, 'Sandbox ID');
    const box = this.state.boxes.find((b) => b.id === boxId);
    if (!box) throw new Error(`Sandbox "${boxId}" not found.`);

    if (probe === 'browser-session') {
      const proc = this.spawnProcess(boxId, 'node', [
        '-e',
        "const fs=require('fs'),p=require('path');const f=p.join(process.env.SANDBOXIE_DOWNLOADS,'browser_tab_cache.json');fs.writeFileSync(f,JSON.stringify({box:process.env.SANDBOXIE_BOX,isolatedCookies:true,ts:new Date().toISOString()},null,2));console.log('Sandboxed browser session isolated cookies & cache ->',f);setTimeout(()=>console.log('Browser session closed cleanly'), 1800);",
      ]);
      this.appendTrace({
        boxId: box.id,
        boxName: box.name,
        pid: proc.pid,
        processName: 'node',
        category: 'ipc',
        subsystemCode: 'IA',
        operation: 'OpenIpcEndpoint',
        target: '\\BaseNamedObjects\\BrowserIsolation',
        decision: 'redirected',
        ruleApplied: 'Browser Isolation Policy',
      });
      return proc;
    }

    if (probe === 'email-client') {
      const proc = this.spawnProcess(boxId, 'node', [
        '-e',
        "const fs=require('fs'),p=require('path');const f=p.join(process.env.SANDBOXIE_DOCUMENTS,'mail_spool_lock.txt');fs.writeFileSync(f,'Isolated mail client profile active in '+process.env.SANDBOXIE_BOX+'\\n');console.log('Sandboxed mail profile initialized ->',f);setTimeout(()=>console.log('Mail reader closed cleanly'), 1500);",
      ]);
      return proc;
    }

    if (probe === 'shell-session') {
      return this.spawnProcess(boxId, 'sh', [
        '-c',
        'echo "Box=$SANDBOXIE_BOX Root=$SANDBOXIE_ROOT DropRights=$SANDBOXIE_DROP_RIGHTS"; ls -la "$SANDBOXIE_DOWNLOADS"; sleep 1',
      ]);
    }

    if (probe === 'file-artifact') {
      return this.spawnProcess(boxId, 'node', [
        '-e',
        "const fs=require('fs'),p=require('path');const f=p.join(process.env.SANDBOXIE_DOWNLOADS,'artifact_'+Date.now()+'.txt');fs.writeFileSync(f,'Isolated write inside '+process.env.SANDBOXIE_BOX+' at '+new Date().toISOString());console.log('Created sandboxed artifact:',f);",
      ]);
    }

    if (probe === 'blocked-ssh') {
      // The probe really attempts the host read and the recorded verdict comes from
      // the observed result; the previous version printed a canned "access denied"
      // line and logged a denial that never happened.
      const target = path.join(os.homedir(), '.ssh', 'id_ed25519');
      const script = `const fs=require('fs');const target=${JSON.stringify(target)};console.log('Probing host '+target+' under sandbox policy...');try{const data=fs.readFileSync(target);console.log('RESULT=readable bytes='+data.length);}catch(e){console.log('RESULT=denied code='+(e.code||'UNKNOWN'));}`;
      const proc = this.spawnProcess(boxId, 'node', ['-e', script], false, (meta) => {
        const verdict = meta.outputTail.find((line) => line.startsWith('RESULT=')) ?? '';
        const denied = verdict.startsWith('RESULT=denied');
        const code = /code=([A-Z_]+)/.exec(verdict)?.[1] ?? 'UNKNOWN';
        this.appendTrace({
          boxId: box.id,
          boxName: box.name,
          pid: meta.pid,
          processName: 'node',
          category: 'file',
          subsystemCode: 'FD',
          operation: 'NtOpenFile',
          target: '~/.ssh/id_ed25519',
          decision: denied ? 'blocked' : 'allowed',
          ruleApplied: denied ? `observed denial (${code})` : 'observed read success',
        });
        this.appendApiLog({
          boxId: box.id,
          boxName: box.name,
          pid: meta.pid,
          processName: 'node',
          apiName: 'NtOpenFile',
          arguments: 'ObjectName=~/.ssh/id_ed25519',
          returnStatus: denied
            ? `STATUS_ACCESS_DENIED (${code})`
            : `STATUS_SUCCESS (${verdict.replace('RESULT=readable ', '')})`,
        });
        this.appendSbieMessage(
          denied ? 'SBIE2219' : 'SBIE2220',
          denied ? 'warning' : 'error',
          box.name,
          denied
            ? `Denied read attempt to ~/.ssh/id_ed25519 by PID ${meta.pid} (${code}).`
            : `Read of ~/.ssh/id_ed25519 by PID ${meta.pid} SUCCEEDED: the box policy does not deny this path on this host.`
        );
      });
      return proc;
    }

    if (probe === 'network-check') {
      const script =
        "const net=require('net');const s=net.connect({host:'example.com',port:443,timeout:4000});s.on('connect',()=>{console.log('RESULT=connected');s.destroy();});s.on('timeout',()=>{console.log('RESULT=timeout');s.destroy();});s.on('error',(e)=>{console.log('RESULT=failed code='+(e.code||'UNKNOWN'));});";
      const proc = this.spawnProcess(boxId, 'node', ['-e', script], false, (meta) => {
        const verdict = meta.outputTail.find((line) => line.startsWith('RESULT=')) ?? '';
        const connected = verdict.startsWith('RESULT=connected');
        const policyAllows = box.options.allowNetworkAccess;
        this.appendTrace({
          boxId: box.id,
          boxName: box.name,
          pid: meta.pid,
          processName: 'node',
          category: 'network',
          subsystemCode: connected ? 'NA' : 'ND',
          operation: 'ConnectSocket',
          target: 'example.com:443',
          decision: connected ? 'allowed' : 'blocked',
          ruleApplied: `observed ${verdict || 'no result'} (policy AllowNetworkAccess=${policyAllows ? 'y' : 'n'})`,
        });
        if (!policyAllows && connected) {
          this.appendSbieMessage(
            'SBIE1307',
            'error',
            box.name,
            'Outbound connection SUCCEEDED although AllowNetworkAccess=n: the policy is not enforced on this host.'
          );
        } else if (policyAllows && !connected) {
          this.appendSbieMessage(
            'SBIE1306',
            'info',
            box.name,
            `Outbound connection did not succeed (${verdict || 'no result'}); the host network or the destination may be unreachable.`
          );
        } else {
          this.appendSbieMessage(
            'SBIE1307',
            policyAllows ? 'info' : 'warning',
            box.name,
            policyAllows
              ? 'Outbound connection succeeded with AllowNetworkAccess=y.'
              : `Outbound connection blocked with AllowNetworkAccess=n (${verdict}).`
          );
        }
      });
      return proc;
    }

    // registry-write
    const proc = this.spawnProcess(boxId, 'node', [
      '-e',
      "const fs=require('fs'),p=require('path');const hive=p.join(process.env.SANDBOXIE_ROOT,'reg','RegHive.ini');fs.appendFileSync(hive,'\"LastProbe\"=\"'+new Date().toISOString()+'\"\\n');console.log('Virtualized registry write ->',hive);",
    ]);
    this.appendTrace({
      boxId: box.id,
      boxName: box.name,
      pid: proc.pid,
      processName: 'node',
      category: 'registry',
      subsystemCode: 'RA',
      operation: 'RegSetValueEx',
      target: 'HKCU\\Software\\CapriveSands\\LastProbe',
      decision: 'redirected',
      ruleApplied: 'Virtualized RegHive.ini',
    });
    return proc;
  }

  private refreshProcessMetrics() {
    const runningPids: number[] = [];
    for (const [pid, rec] of this.liveProcesses.entries()) {
      if (rec.meta.status === 'running') {
        runningPids.push(pid);
      }
    }
    if (runningPids.length === 0 || process.platform === 'win32') return;
    // The console polls boxes and processes together, which used to spawn two
    // blocking `ps` invocations per poll; sample at most once per second.
    const now = Date.now();
    if (now - this.lastMetricsAt < 1000) return;
    this.lastMetricsAt = now;

    try {
      const out = execFileSync(
        'ps',
        ['-p', runningPids.join(','), '-o', 'pid=,%cpu=,rss='],
        { encoding: 'utf-8' }
      );
      for (const line of out.split(/\r?\n/)) {
        const parts = line.trim().split(/\s+/);
        if (parts.length >= 3) {
          const pid = Number(parts[0]);
          const cpu = Number(parts[1]);
          const rss = Number(parts[2]);
          const rec = this.liveProcesses.get(pid);
          if (rec) {
            rec.meta.cpuPercent = Number.isNaN(cpu) ? 0 : cpu;
            rec.meta.memoryKb = Number.isNaN(rss) ? 0 : rss;
          }
        }
      }
    } catch {
      // Processes may have just exited
    }
  }

  public listProcesses(boxId?: string): SandboxProcess[] {
    if (boxId) assertSafeId(boxId, 'Sandbox ID');
    this.refreshProcessMetrics();
    const list = Array.from(this.liveProcesses.values()).map((r) => r.meta);
    const filtered = boxId ? list.filter((p) => p.boxId === boxId) : list;
    return filtered.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  public suspendProcess(pid: number): boolean {
    const rec = this.liveProcesses.get(pid);
    if (!rec || rec.meta.status !== 'running') return false;
    // Windows has no SIGSTOP; reporting "suspended" while the process keeps
    // running would be a lie, so the operation is refused instead.
    if (process.platform === 'win32' || !rec.child || rec.exited) return false;
    try {
      rec.child.kill('SIGSTOP');
    } catch {
      return false;
    }
    rec.meta.status = 'suspended';
    rec.meta.cpuPercent = 0;

    this.appendTrace({
      boxId: rec.meta.boxId,
      boxName: rec.meta.boxName,
      pid,
      processName: rec.meta.imageName,
      category: 'process',
      subsystemCode: 'PA',
      operation: 'SuspendProcess',
      target: rec.meta.command,
      decision: 'allowed',
      ruleApplied: 'User Suspend (SIGSTOP)',
    });
    this.appendApiLog({
      boxId: rec.meta.boxId,
      boxName: rec.meta.boxName,
      pid,
      processName: rec.meta.imageName,
      apiName: 'NtSuspendProcess',
      arguments: `PID=${pid}`,
      returnStatus: 'STATUS_SUCCESS (Suspended)',
    });
    return true;
  }

  public resumeProcess(pid: number): boolean {
    const rec = this.liveProcesses.get(pid);
    if (!rec || rec.meta.status !== 'suspended') return false;
    if (process.platform === 'win32' || !rec.child || rec.exited) return false;
    try {
      rec.child.kill('SIGCONT');
    } catch {
      return false;
    }
    rec.meta.status = 'running';

    this.appendTrace({
      boxId: rec.meta.boxId,
      boxName: rec.meta.boxName,
      pid,
      processName: rec.meta.imageName,
      category: 'process',
      subsystemCode: 'PA',
      operation: 'ResumeProcess',
      target: rec.meta.command,
      decision: 'allowed',
      ruleApplied: 'User Resume (SIGCONT)',
    });
    this.appendApiLog({
      boxId: rec.meta.boxId,
      boxName: rec.meta.boxName,
      pid,
      processName: rec.meta.imageName,
      apiName: 'NtResumeProcess',
      arguments: `PID=${pid}`,
      returnStatus: 'STATUS_SUCCESS (Running)',
    });
    return true;
  }

  public terminateProcess(pid: number): boolean {
    const rec = this.liveProcesses.get(pid);
    if (!rec) return false;
    if (rec.child && !rec.exited) {
      if (rec.meta.status === 'suspended' && process.platform !== 'win32') {
        try {
          rec.child.kill('SIGCONT');
        } catch {
          // ignore
        }
      }
      try {
        rec.child.kill('SIGTERM');
      } catch {
        // already gone
      }
      // `child.killed` only means a signal was delivered, so it is always true
      // here; a process that ignores SIGTERM was therefore never force-killed.
      // Escalate on the real exit state instead.
      setTimeout(() => {
        if (rec.child && !rec.exited) {
          try {
            rec.child.kill('SIGKILL');
          } catch {
            // already gone
          }
        }
      }, 600);
    }
    rec.meta.status = 'terminated';
    rec.meta.cpuPercent = 0;

    this.appendTrace({
      boxId: rec.meta.boxId,
      boxName: rec.meta.boxName,
      pid,
      processName: rec.meta.imageName,
      category: 'process',
      subsystemCode: 'PA',
      operation: 'TerminateProcess',
      target: rec.meta.command,
      decision: 'allowed',
      ruleApplied: 'User Terminate',
    });
    return true;
  }

  public terminateBox(boxId: string): number {
    assertSafeId(boxId, 'Sandbox ID');
    let count = 0;
    for (const [pid, rec] of this.liveProcesses.entries()) {
      if (
        rec.meta.boxId === boxId &&
        (rec.meta.status === 'running' || rec.meta.status === 'suspended')
      ) {
        if (this.terminateProcess(pid)) count += 1;
      }
    }
    return count;
  }

  public terminateAll(): number {
    let count = 0;
    const skippedBoxes = new Set<string>();
    for (const [pid, rec] of this.liveProcesses.entries()) {
      if (rec.meta.status === 'running' || rec.meta.status === 'suspended') {
        const ownerBox = this.state.boxes.find((b) => b.id === rec.meta.boxId);
        if (ownerBox?.options.excludeFromTerminateAll) {
          skippedBoxes.add(ownerBox.name);
          continue;
        }
        if (this.terminateProcess(pid)) count += 1;
      }
    }
    for (const skippedName of skippedBoxes) {
      this.appendSbieMessage(
        'SBIE1420',
        'info',
        skippedName,
        `Skipped [${skippedName}] during Terminate All due to ExcludeFromTerminateAll=y.`
      );
    }
    return count;
  }

  public appendTrace(input: {
    boxId: string;
    boxName: string;
    pid: number;
    processName: string;
    category: TraceCategory;
    subsystemCode: string;
    operation: string;
    target: string;
    decision: TraceDecision;
    ruleApplied?: string;
  }): TraceEvent {
    const seq = this.state.seqCounter++;
    const ev: TraceEvent = {
      id: makeId('tr'),
      seq,
      timestamp: new Date().toISOString(),
      ...input,
    };
    // The "Enable Trace Logging" switch used to be stored and shown but never read.
    if (!this.state.globalSettings.enableTraceLogging) {
      return ev;
    }
    this.state.traces.unshift(ev);
    const limit = this.state.globalSettings.traceBufferLimit || 500;
    if (this.state.traces.length > limit) {
      this.state.traces.length = limit;
    }
    this.saveState();
    return ev;
  }

  public appendSbieMessage(
    code: string,
    severity: 'info' | 'warning' | 'error',
    boxName: string,
    details: string
  ): SbieMessage {
    const normCode = code.trim().toUpperCase();
    const numericOnly = normCode.replace(/^SBIE/, '');
    const isCodeSuppressed = (list: string[] | undefined) =>
      (list ?? []).some((item) => {
        const clean = item.trim().toUpperCase();
        return clean === normCode || clean === numericOnly || `SBIE${clean}` === normCode;
      });
    const box = this.state.boxes.find((b) => b.name === boxName);
    const msg: SbieMessage = {
      id: makeId('msg'),
      timestamp: new Date().toISOString(),
      code,
      severity,
      boxName,
      details,
    };
    if (
      isCodeSuppressed(this.state.globalSettings.hideMessages) ||
      isCodeSuppressed(box?.options.hideMessages)
    ) {
      return msg;
    }
    this.state.sbieMessages.unshift(msg);
    if (this.state.sbieMessages.length > 300) {
      this.state.sbieMessages.length = 300;
    }
    this.saveState();
    return msg;
  }

  public appendApiLog(input: {
    boxId: string;
    boxName: string;
    pid: number;
    processName: string;
    apiName: string;
    arguments: string;
    returnStatus: string;
  }): ApiLogEntry {
    const entry: ApiLogEntry = {
      id: makeId('api'),
      timestamp: new Date().toISOString(),
      ...input,
    };
    this.state.apiLogs.unshift(entry);
    if (this.state.apiLogs.length > 300) {
      this.state.apiLogs.length = 300;
    }
    this.saveState();
    return entry;
  }

  public listTraces(filters?: {
    boxId?: string;
    decision?: TraceDecision;
    category?: TraceCategory;
  }): TraceEvent[] {
    let list = this.state.traces;
    if (filters?.boxId) list = list.filter((t) => t.boxId === filters.boxId);
    if (filters?.decision) list = list.filter((t) => t.decision === filters.decision);
    if (filters?.category) list = list.filter((t) => t.category === filters.category);
    return list;
  }

  public listSbieMessages(boxName?: string): SbieMessage[] {
    if (boxName) {
      return this.state.sbieMessages.filter((m) => m.boxName === boxName || m.boxName === 'System');
    }
    return this.state.sbieMessages;
  }

  public listRecoveryHistory(boxId?: string): RecoveryRecord[] {
    if (boxId) return this.state.recoveryHistory.filter((r) => r.boxId === boxId);
    return this.state.recoveryHistory;
  }

  public listApiLogs(boxId?: string): ApiLogEntry[] {
    if (boxId) return this.state.apiLogs.filter((a) => a.boxId === boxId);
    return this.state.apiLogs;
  }

  public clearLogs(kind: 'trace' | 'messages' | 'api' | 'all', boxId?: string): void {
    if (kind === 'trace' || kind === 'all') {
      this.state.traces = boxId ? this.state.traces.filter((t) => t.boxId !== boxId) : [];
    }
    if (kind === 'messages' || kind === 'all') {
      this.state.sbieMessages = boxId
        ? this.state.sbieMessages.filter((m) => m.boxName !== boxId)
        : [];
    }
    if (kind === 'api' || kind === 'all') {
      this.state.apiLogs = boxId ? this.state.apiLogs.filter((a) => a.boxId !== boxId) : [];
    }
    this.saveState();
  }
}
