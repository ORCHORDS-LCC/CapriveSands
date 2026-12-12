export type BoxPreset =
  | 'standard'
  | 'security-hardened'
  | 'privacy-enhanced'
  | 'app-compartment';

export type IsolationRuleKind =
  | 'OpenFilePath'
  | 'ClosedFilePath'
  | 'ReadFilePath'
  | 'WriteFilePath'
  | 'NormalFilePath'
  | 'OpenPipePath'
  | 'OpenKeyPath'
  | 'ClosedKeyPath'
  | 'OpenIpcPath'
  | 'ClosedIpcPath'
  | 'OpenClsid'
  | 'ClosedRT'
  | 'OpenWinClass';

export interface IsolationRule {
  id: string;
  kind: IsolationRuleKind;
  path: string;
  program?: string;
  note?: string;
}

export type CopyMigrationMode = 'limit' | 'always' | 'never' | 'empty';
export type StartRunMode = 'allow-all' | 'allow-only' | 'block-listed';

export interface CustomRunCommand {
  id: string;
  label: string;
  command: string;
}

export interface NetworkAccessRule {
  id: string;
  program: string;
  action: 'Allow' | 'Block';
  port: string;
  protocol: 'Any' | 'TCP' | 'UDP';
  remoteAddress: string;
  note?: string;
}

export interface BoxOptions {
  enabled: boolean;
  hidden: boolean;
  preset: BoxPreset;
  group: string;
  autoDelete: boolean;
  neverDelete: boolean;
  excludeFromTerminateAll: boolean;
  noSecurityIsolation: boolean;
  usePrivacyMode: boolean;
  separateUserFolders: boolean;
  dropAdminRights: boolean;
  fakeAdminRights: boolean;
  blockNetworkFiles: boolean;
  allowNetworkAccess: boolean;
  promptForInternetAccess: boolean;
  proxyEnabled: boolean;
  proxyAddress: string;
  dnsFilterEnabled: boolean;
  dnsServer: string;
  sysCallLockDown: boolean;
  useSecurityMode: boolean;
  blockScreenCapture: boolean;
  openCredentials: boolean;
  allowRawDiskRead: boolean;
  closePrintSpooler: boolean;
  immediateRecovery: boolean;
  recoveryFolders: string[];
  copyLimitKb: number;
  copyMode: CopyMigrationMode;
  copyLimitSilent: boolean;
  promptForFileMigration: boolean;
  disableForceRules: boolean;
  forcedPrograms: string[];
  forcedFolders: string[];
  forceChildren: string[];
  lingerPrograms: string[];
  leaderPrograms: string[];
  startRunMode: StartRunMode;
  allowedPrograms: string[];
  blockedPrograms: string[];
  notifyStartRunDenied: boolean;
  processLimit: number;
  autoExecCommands: string[];
  onBoxTerminateCommands: string[];
  onBoxDeleteCommands: string[];
  hideMessages: string[];
  fileTrace: boolean;
  regTrace: boolean;
  ipcTrace: boolean;
  apiTrace: boolean;
  boxEncryption: boolean;
  useRamDisk: boolean;
  boxNameTitle: boolean;
  borderColor: string;
  runCommands: CustomRunCommand[];
  networkRules: NetworkAccessRule[];
  rules: IsolationRule[];
}

export interface SandboxSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  options: BoxOptions;
  runningCount: number;
  fileCount: number;
  sizeBytes: number;
  snapshotCount: number;
}

export interface SandboxProcess {
  pid: number;
  boxId: string;
  boxName: string;
  imageName: string;
  command: string;
  status: 'running' | 'suspended' | 'exited' | 'terminated';
  exitCode: number | null;
  startedAt: string;
  cpuPercent: number;
  memoryKb: number;
  isolationBackend: string;
  isolationEnforced?: string[];
  isolationNotEnforced?: string[];
  outputTail: string[];
}

export interface SandboxFileEntry {
  boxId: string;
  boxName: string;
  relativePath: string;
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  isDirectory: boolean;
  recoveryEligible: boolean;
}

export interface SnapshotInfo {
  id: string;
  boxId: string;
  name: string;
  description: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
  isActive: boolean;
}

export type TraceDecision = 'allowed' | 'redirected' | 'blocked';
export type TraceCategory = 'file' | 'process' | 'network' | 'registry' | 'ipc';

export interface TraceEvent {
  id: string;
  seq: number;
  timestamp: string;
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
}

export interface SbieMessage {
  id: string;
  timestamp: string;
  code: string;
  severity: 'info' | 'warning' | 'error';
  boxName: string;
  details: string;
}

export interface RecoveryRecord {
  id: string;
  timestamp: string;
  boxId: string;
  boxName: string;
  fileName: string;
  sourcePath: string;
  destinationPath: string;
  sizeBytes: number;
  mode: 'copy' | 'move';
}

export interface ApiLogEntry {
  id: string;
  timestamp: string;
  boxId: string;
  boxName: string;
  pid: number;
  processName: string;
  apiName: string;
  arguments: string;
  returnStatus: string;
}

export interface HostPlatformInfo {
  platform: string;
  arch: string;
  release: string;
  hostname: string;
  nodeVersion: string;
  runtimeMode: 'web' | 'electron';
  isolationCapabilities: {
    linuxUnshare: boolean;
    linuxBubblewrap: boolean;
    macosSandboxExec: boolean;
    windowsSbieDriver: boolean;
    activeEngine: string;
  };
  workspaceRoot: string;
  recoveredDir: string;
}

export interface CompatibilityTemplateInfo {
  id: string;
  name: string;
  category: string;
  description: string;
  rulesSummary: string[];
}

export interface GlobalSettings {
  theme: 'dark' | 'light';
  viewMode: 'advanced' | 'simple';
  alertProcessStart: boolean;
  blockUnboxedChildren: boolean;
  enableTraceLogging: boolean;
  traceBufferLimit: number;
  defaultRecoveryFolder: string;
  hotkeyTerminateAll: string;
  minimizeToTray: boolean;
  confirmTerminateAll: boolean;
  explorerContextMenu: boolean;
  editAdminOnly: boolean;
  forceMarkOfTheWeb: boolean;
  markOfTheWebBox: string;
  forceUsbDrives: boolean;
  usbSandbox: string;
  disableForcedPrograms: boolean;
  hideMessages: string[];
  compatibilityTemplates: string[];
}

export interface ExportedBoxBundle {
  schema: 'caprivesands.box.v1';
  exportedAt: string;
  boxName: string;
  options: BoxOptions;
  files: Array<{
    relativePath: string;
    contentBase64: string;
    sizeBytes: number;
  }>;
  skippedFiles?: number;
}

export interface DiagnosticBundle {
  schema: 'caprivesands.rea.diagnostic.v1';
  generatedAt: string;
  platform: HostPlatformInfo;
  globalSettings: GlobalSettings;
  boxes: SandboxSummary[];
  processes: SandboxProcess[];
  traces: TraceEvent[];
  sbieMessages: SbieMessage[];
  apiLogs: ApiLogEntry[];
  recoveryHistory: RecoveryRecord[];
  sandboxieIni: string;
}

export type DockTab =
  | 'messages'
  | 'resource'
  | 'recovery'
  | 'trace'
  | 'api'
  | 'explorer';

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export const PRESET_LABELS: Record<BoxPreset, string> = {
  standard: 'Standard Box',
  'security-hardened': 'Security-Hardened',
  'privacy-enhanced': 'Privacy-Enhanced',
  'app-compartment': 'App Compartment',
};
