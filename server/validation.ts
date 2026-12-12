import type {
  BoxOptions,
  CopyMigrationMode,
  CustomRunCommand,
  IsolationRule,
  IsolationRuleKind,
  NetworkAccessRule,
  StartRunMode,
} from './types.ts';

/**
 * Runtime validation for box option payloads.
 *
 * The HTTP layer and the persisted state file are both untrusted input: a single
 * malformed value used to be merged straight into engine state and then written
 * into Sandboxie.ini, which could corrupt the INI (embedded newlines) or leave the
 * engine unable to start (non-object entries in `runCommands`). Every value that
 * reaches `BoxOptions` now passes through the same field specifications.
 */

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

const RULE_KINDS: readonly IsolationRuleKind[] = [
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
];

const PRESETS = ['standard', 'security-hardened', 'privacy-enhanced', 'app-compartment'] as const;
const COPY_MODES: readonly CopyMigrationMode[] = ['limit', 'always', 'never', 'empty'];
const START_RUN_MODES: readonly StartRunMode[] = ['allow-all', 'allow-only', 'block-listed'];
const NETWORK_ACTIONS = ['Allow', 'Block'] as const;
const NETWORK_PROTOCOLS = ['Any', 'TCP', 'UDP'] as const;

type FieldSpec =
  | { kind: 'boolean' }
  | { kind: 'number'; min: number; max: number; integer: boolean }
  | { kind: 'string'; max: number }
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'stringArray'; itemMax: number; maxItems: number }
  | { kind: 'rules' }
  | { kind: 'networkRules' }
  | { kind: 'runCommands' };

const BOX_OPTION_SPECS = {
  enabled: { kind: 'boolean' },
  hidden: { kind: 'boolean' },
  preset: { kind: 'enum', values: PRESETS },
  group: { kind: 'string', max: 128 },
  autoDelete: { kind: 'boolean' },
  neverDelete: { kind: 'boolean' },
  excludeFromTerminateAll: { kind: 'boolean' },
  noSecurityIsolation: { kind: 'boolean' },
  usePrivacyMode: { kind: 'boolean' },
  separateUserFolders: { kind: 'boolean' },
  dropAdminRights: { kind: 'boolean' },
  fakeAdminRights: { kind: 'boolean' },
  blockNetworkFiles: { kind: 'boolean' },
  allowNetworkAccess: { kind: 'boolean' },
  promptForInternetAccess: { kind: 'boolean' },
  proxyEnabled: { kind: 'boolean' },
  proxyAddress: { kind: 'string', max: 255 },
  dnsFilterEnabled: { kind: 'boolean' },
  dnsServer: { kind: 'string', max: 255 },
  sysCallLockDown: { kind: 'boolean' },
  useSecurityMode: { kind: 'boolean' },
  blockScreenCapture: { kind: 'boolean' },
  openCredentials: { kind: 'boolean' },
  allowRawDiskRead: { kind: 'boolean' },
  closePrintSpooler: { kind: 'boolean' },
  immediateRecovery: { kind: 'boolean' },
  recoveryFolders: { kind: 'stringArray', itemMax: 1024, maxItems: 256 },
  copyLimitKb: { kind: 'number', min: 0, max: 1_000_000_000, integer: true },
  copyMode: { kind: 'enum', values: COPY_MODES },
  copyLimitSilent: { kind: 'boolean' },
  promptForFileMigration: { kind: 'boolean' },
  disableForceRules: { kind: 'boolean' },
  forcedPrograms: { kind: 'stringArray', itemMax: 512, maxItems: 512 },
  forcedFolders: { kind: 'stringArray', itemMax: 1024, maxItems: 512 },
  forceChildren: { kind: 'stringArray', itemMax: 512, maxItems: 512 },
  lingerPrograms: { kind: 'stringArray', itemMax: 512, maxItems: 512 },
  leaderPrograms: { kind: 'stringArray', itemMax: 512, maxItems: 512 },
  startRunMode: { kind: 'enum', values: START_RUN_MODES },
  allowedPrograms: { kind: 'stringArray', itemMax: 512, maxItems: 512 },
  blockedPrograms: { kind: 'stringArray', itemMax: 512, maxItems: 512 },
  notifyStartRunDenied: { kind: 'boolean' },
  processLimit: { kind: 'number', min: 0, max: 10_000, integer: true },
  autoExecCommands: { kind: 'stringArray', itemMax: 4096, maxItems: 64 },
  onBoxTerminateCommands: { kind: 'stringArray', itemMax: 4096, maxItems: 64 },
  onBoxDeleteCommands: { kind: 'stringArray', itemMax: 4096, maxItems: 64 },
  hideMessages: { kind: 'stringArray', itemMax: 32, maxItems: 256 },
  fileTrace: { kind: 'boolean' },
  regTrace: { kind: 'boolean' },
  ipcTrace: { kind: 'boolean' },
  apiTrace: { kind: 'boolean' },
  boxEncryption: { kind: 'boolean' },
  useRamDisk: { kind: 'boolean' },
  boxNameTitle: { kind: 'boolean' },
  borderColor: { kind: 'string', max: 32 },
  runCommands: { kind: 'runCommands' },
  networkRules: { kind: 'networkRules' },
  rules: { kind: 'rules' },
} satisfies Record<keyof BoxOptions, FieldSpec>;

const KNOWN_OPTION_KEYS = Object.keys(BOX_OPTION_SPECS) as Array<keyof BoxOptions>;

/** Newlines and NUL would break the single-line `Key=Value` Sandboxie.ini format. */
function assertIniSafe(value: string, label: string): void {
  if (/[\r\n\0]/.test(value)) {
    throw new ValidationError(`${label} must not contain line breaks or NUL characters.`);
  }
}

function readString(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') {
    throw new ValidationError(`${label} must be a string.`);
  }
  if (value.length > max) {
    throw new ValidationError(`${label} must be at most ${max} characters.`);
  }
  assertIniSafe(value, label);
  return value;
}

function readBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new ValidationError(`${label} must be a boolean.`);
  }
  return value;
}

function readNumber(
  value: unknown,
  label: string,
  spec: Extract<FieldSpec, { kind: 'number' }>
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(`${label} must be a finite number.`);
  }
  if (value < spec.min || value > spec.max) {
    throw new ValidationError(`${label} must be between ${spec.min} and ${spec.max}.`);
  }
  return spec.integer ? Math.round(value) : value;
}

function readEnum(value: unknown, label: string, values: readonly string[]): string {
  if (typeof value !== 'string' || !values.includes(value)) {
    throw new ValidationError(`${label} must be one of: ${values.join(', ')}.`);
  }
  return value;
}

function readStringArray(
  value: unknown,
  label: string,
  spec: Extract<FieldSpec, { kind: 'stringArray' }>
): string[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(`${label} must be an array of strings.`);
  }
  if (value.length > spec.maxItems) {
    throw new ValidationError(`${label} must contain at most ${spec.maxItems} entries.`);
  }
  return value.map((item, index) => readString(item, `${label}[${index}]`, spec.itemMax));
}

function readObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function readRules(value: unknown, label: string): IsolationRule[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(`${label} must be an array of rule objects.`);
  }
  if (value.length > 2000) {
    throw new ValidationError(`${label} must contain at most 2000 rules.`);
  }
  return value.map((item, index) => {
    const itemLabel = `${label}[${index}]`;
    const raw = readObject(item, itemLabel);
    const kind = readEnum(raw.kind, `${itemLabel}.kind`, RULE_KINDS);
    const rule: IsolationRule = {
      id: readString(raw.id, `${itemLabel}.id`, 64),
      kind: kind as IsolationRuleKind,
      path: readString(raw.path, `${itemLabel}.path`, 4096),
    };
    if (raw.program !== undefined) {
      rule.program = readString(raw.program, `${itemLabel}.program`, 512);
    }
    if (raw.note !== undefined) {
      rule.note = readString(raw.note, `${itemLabel}.note`, 1024);
    }
    return rule;
  });
}

function readNetworkRules(value: unknown, label: string): NetworkAccessRule[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(`${label} must be an array of network rule objects.`);
  }
  if (value.length > 512) {
    throw new ValidationError(`${label} must contain at most 512 rules.`);
  }
  return value.map((item, index) => {
    const itemLabel = `${label}[${index}]`;
    const raw = readObject(item, itemLabel);
    const rule: NetworkAccessRule = {
      id: readString(raw.id, `${itemLabel}.id`, 64),
      program: readString(raw.program, `${itemLabel}.program`, 512),
      action: readEnum(raw.action, `${itemLabel}.action`, NETWORK_ACTIONS) as 'Allow' | 'Block',
      port: readString(raw.port, `${itemLabel}.port`, 128),
      protocol: readEnum(raw.protocol, `${itemLabel}.protocol`, NETWORK_PROTOCOLS) as
        | 'Any'
        | 'TCP'
        | 'UDP',
      remoteAddress: readString(raw.remoteAddress, `${itemLabel}.remoteAddress`, 128),
    };
    if (raw.note !== undefined) {
      rule.note = readString(raw.note, `${itemLabel}.note`, 1024);
    }
    return rule;
  });
}

function readRunCommands(value: unknown, label: string): CustomRunCommand[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(`${label} must be an array of run-command objects.`);
  }
  if (value.length > 256) {
    throw new ValidationError(`${label} must contain at most 256 entries.`);
  }
  return value.map((item, index) => {
    const itemLabel = `${label}[${index}]`;
    const raw = readObject(item, itemLabel);
    return {
      id: readString(raw.id, `${itemLabel}.id`, 64),
      label: readString(raw.label, `${itemLabel}.label`, 128),
      command: readString(raw.command, `${itemLabel}.command`, 4096),
    };
  });
}

function validateField(key: keyof BoxOptions, value: unknown): unknown {
  const spec = BOX_OPTION_SPECS[key];
  const label = `options.${key}`;
  switch (spec.kind) {
    case 'boolean':
      return readBoolean(value, label);
    case 'number':
      return readNumber(value, label, spec);
    case 'string':
      return readString(value, label, spec.max);
    case 'enum':
      return readEnum(value, label, spec.values);
    case 'stringArray':
      return readStringArray(value, label, spec);
    case 'rules':
      return readRules(value, label);
    case 'networkRules':
      return readNetworkRules(value, label);
    case 'runCommands':
      return readRunCommands(value, label);
  }
}

/**
 * Strict validation for API payloads: unknown keys and wrong types are rejected
 * instead of being merged into engine state.
 */
export function validateBoxOptionsPatch(patch: unknown): Partial<BoxOptions> {
  const raw = readObject(patch, 'options');
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.prototype.hasOwnProperty.call(BOX_OPTION_SPECS, key)) {
      throw new ValidationError(`Unknown box option "${key}".`);
    }
    sanitized[key] = validateField(key as keyof BoxOptions, value);
  }
  return sanitized as Partial<BoxOptions>;
}

/**
 * Repair-mode validation for values read back from `state.json` or an imported
 * bundle: anything that fails validation falls back to the preset default so a
 * hand-edited or partially corrupt file can never stop the engine from starting.
 */
export function coerceBoxOptions(raw: unknown, defaults: BoxOptions): BoxOptions {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const result: Record<string, unknown> = { ...defaults };
  for (const key of KNOWN_OPTION_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    try {
      result[key] = validateField(key, source[key]);
    } catch {
      result[key] = defaults[key];
    }
  }
  return result as unknown as BoxOptions;
}

export function isValidationError(err: unknown): err is ValidationError {
  return err instanceof ValidationError;
}
