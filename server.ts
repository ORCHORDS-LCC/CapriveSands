import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { SandboxEngine } from './server/sandboxEngine.ts';
import { isValidationError } from './server/validation.ts';
import type {
  BoxPreset,
  ExportedBoxBundle,
  TraceCategory,
  TraceDecision,
} from './server/types.ts';

const TRACE_DECISIONS: readonly TraceDecision[] = ['allowed', 'redirected', 'blocked'];
const TRACE_CATEGORIES: readonly TraceCategory[] = [
  'file',
  'process',
  'network',
  'registry',
  'ipc',
];
const LOG_KINDS = ['trace', 'messages', 'api', 'all'] as const;
const MAX_RUN_ARGS = 64;
const MAX_ARG_LENGTH = 4096;

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

function parseEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string
): T | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new HttpError(400, `${label} must be one of: ${allowed.join(', ')}.`);
  }
  return value as T;
}

/**
 * DNS rebinding sends a request to 127.0.0.1 with the attacker's hostname in the
 * `Host` header, which makes the browser treat the local API as same-origin. The
 * service therefore only answers to loopback names, the configured bind address and
 * IP literals (a rebinding attack needs a domain name).
 * Reference: OWASP WSTG "DNS Rebinding" – validate the Host header on every local
 * service and reject names it does not serve.
 *
 * An operator who deliberately binds to a non-loopback address (HOST=0.0.0.0, a
 * container, a LAN address) has opted into network access, so the rebinding guard
 * does not second-guess their Host header; `ALLOWED_HOSTS` can restrict it again.
 */
function stripPort(hostHeader: string): string | null {
  const value = hostHeader.trim();
  if (!value) return null;
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end === -1 ? null : value.slice(1, end);
  }
  const colon = value.indexOf(':');
  return colon === -1 ? value : value.slice(0, colon);
}

function isLoopbackAddress(host: string): boolean {
  const lowered = host.toLowerCase();
  if (lowered === 'localhost' || lowered === '::1') return true;
  return /^127\./.test(lowered);
}

function readAllowedHosts(): string[] | null {
  const raw = process.env.ALLOWED_HOSTS;
  if (!raw) return null;
  const list = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return list.length > 0 ? list : null;
}

function isAllowedHost(
  hostHeader: string | undefined,
  bindHost: string,
  allowedHosts: string[] | null
): boolean {
  if (!hostHeader) return false;
  const hostname = stripPort(hostHeader);
  if (!hostname) return false;
  const lowered = hostname.toLowerCase();
  if (allowedHosts) {
    return allowedHosts.includes(lowered) || allowedHosts.includes(hostHeader.trim().toLowerCase());
  }
  if (!isLoopbackAddress(bindHost)) return true;
  return (
    lowered === 'localhost' ||
    lowered === '127.0.0.1' ||
    lowered === '::1' ||
    net.isIP(hostname) !== 0
  );
}

function sendError(res: Response, err: unknown): void {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (isValidationError(err)) {
    res.status(400).json({ error: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (typeof code === 'string') {
    // Operating-system failure (permissions, missing path, ...): do not leak details.
    console.error('[caprivesands] request failed:', err);
    res.status(500).json({ error: 'The operation failed on the host filesystem.' });
    return;
  }
  res.status(/not found/i.test(message) ? 404 : 400).json({ error: message });
}

export async function createSandmanServer(options?: {
  port?: number;
  host?: string;
  runtimeMode?: 'web' | 'electron';
}) {
  const app = express();
  const port = options?.port ?? Number(process.env.PORT ?? 3000);
  // Loopback by default: the API can launch processes and read box files, so it must
  // not be reachable from the network unless the operator opts in with HOST.
  const host = options?.host ?? process.env.HOST ?? '127.0.0.1';
  const runtimeMode = options?.runtimeMode ?? (process.env.ELECTRON_RUN ? 'electron' : 'web');
  const allowedHosts = readAllowedHosts();
  const engine = new SandboxEngine();

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });

  // Host / Origin guard (DNS rebinding and cross-site request defence).
  app.use((req, res, next) => {
    if (!isAllowedHost(req.headers.host, host, allowedHosts)) {
      res.status(403).json({ error: 'Forbidden Host header: this API only answers to localhost.' });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const origin = req.headers.origin;
      if (typeof origin === 'string' && origin.length > 0) {
        let originHost: string | undefined;
        try {
          originHost = new URL(origin).host;
        } catch {
          originHost = undefined;
        }
        if (!originHost || !isAllowedHost(originHost, host, allowedHosts)) {
          res.status(403).json({ error: 'Forbidden Origin header: cross-site requests are rejected.' });
          return;
        }
      }
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/system', (_req, res) => {
    res.json({
      platform: engine.getPlatformInfo(runtimeMode),
      globalSettings: engine.getGlobalSettings(),
      compatibilityTemplates: engine.listCompatibilityTemplates(),
    });
  });

  app.patch('/api/system/settings', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (body.theme === 'dark' || body.theme === 'light') patch.theme = body.theme;
    if (body.viewMode === 'advanced' || body.viewMode === 'simple') patch.viewMode = body.viewMode;
    if (typeof body.alertProcessStart === 'boolean') patch.alertProcessStart = body.alertProcessStart;
    if (typeof body.blockUnboxedChildren === 'boolean') patch.blockUnboxedChildren = body.blockUnboxedChildren;
    if (typeof body.enableTraceLogging === 'boolean') patch.enableTraceLogging = body.enableTraceLogging;
    if (typeof body.traceBufferLimit === 'number' && Number.isFinite(body.traceBufferLimit)) {
      patch.traceBufferLimit = Math.max(50, Math.min(5000, Math.round(body.traceBufferLimit)));
    }
    if (typeof body.hotkeyTerminateAll === 'string') {
      patch.hotkeyTerminateAll = body.hotkeyTerminateAll.slice(0, 48);
    }
    if (typeof body.minimizeToTray === 'boolean') patch.minimizeToTray = body.minimizeToTray;
    if (typeof body.confirmTerminateAll === 'boolean') patch.confirmTerminateAll = body.confirmTerminateAll;
    if (typeof body.explorerContextMenu === 'boolean') patch.explorerContextMenu = body.explorerContextMenu;
    if (typeof body.editAdminOnly === 'boolean') patch.editAdminOnly = body.editAdminOnly;
    if (typeof body.forceMarkOfTheWeb === 'boolean') patch.forceMarkOfTheWeb = body.forceMarkOfTheWeb;
    if (typeof body.markOfTheWebBox === 'string' && body.markOfTheWebBox.trim()) {
      patch.markOfTheWebBox = body.markOfTheWebBox.trim().slice(0, 64);
    }
    if (typeof body.forceUsbDrives === 'boolean') patch.forceUsbDrives = body.forceUsbDrives;
    if (typeof body.usbSandbox === 'string' && body.usbSandbox.trim()) {
      patch.usbSandbox = body.usbSandbox.trim().slice(0, 64);
    }
    if (typeof body.disableForcedPrograms === 'boolean') {
      patch.disableForcedPrograms = body.disableForcedPrograms;
    }
    if (Array.isArray(body.hideMessages)) {
      patch.hideMessages = body.hideMessages
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim().slice(0, 24));
    }
    if (Array.isArray(body.compatibilityTemplates)) {
      patch.compatibilityTemplates = body.compatibilityTemplates.filter(
        (x): x is string => typeof x === 'string'
      );
    }
    const updated = engine.updateGlobalSettings(patch);
    res.json(updated);
  });

  app.post('/api/system/compatibility/apply', (req, res) => {
    const { templateIds, boxId } = (req.body ?? {}) as { templateIds?: unknown; boxId?: unknown };
    const ids = Array.isArray(templateIds)
      ? templateIds.filter((x): x is string => typeof x === 'string')
      : [];
    const targetBoxId = typeof boxId === 'string' && boxId.trim() ? boxId.trim() : undefined;
    res.json(engine.applyCompatibilityTemplates(ids, targetBoxId));
  });

  app.post('/api/system/service', (_req, res) => {
    res.json(engine.verifyServiceAndDriver());
  });

  app.post('/api/system/reset-config', (_req, res) => {
    engine.resetConfigToDefaults();
    res.json({ reset: true });
  });

  app.post('/api/system/reload-ini', (_req, res) => {
    res.json(engine.reloadIniFromDisk());
  });

  app.get('/api/system/diagnostic-bundle', (_req, res) => {
    res.json(engine.getDiagnosticBundle(runtimeMode));
  });

  app.get('/api/boxes', (_req, res) => {
    res.json({ boxes: engine.listBoxes() });
  });

  app.post('/api/boxes', (req, res) => {
    const { name, preset, group, copyFromBoxId } = (req.body ?? {}) as {
      name?: string;
      preset?: BoxPreset;
      group?: string;
      copyFromBoxId?: string;
    };
    if (!name || typeof name !== 'string') {
      throw new HttpError(400, 'Sandbox name is required.');
    }
    const created = engine.createBox({
      name,
      preset: preset ?? 'standard',
      group: typeof group === 'string' ? group : 'Ungrouped',
      copyFromBoxId: typeof copyFromBoxId === 'string' ? copyFromBoxId : undefined,
    });
    res.status(201).json({ box: created });
  });

  app.post('/api/boxes/:id/duplicate', (req, res) => {
    const { newName } = (req.body ?? {}) as { newName?: string };
    if (!newName || typeof newName !== 'string') {
      throw new HttpError(400, 'newName is required.');
    }
    const created = engine.duplicateBox(req.params.id, newName);
    res.status(201).json({ box: created });
  });

  app.patch('/api/boxes/:id/options', (req, res) => {
    const updated = engine.updateBoxOptions(req.params.id, req.body ?? {});
    res.json({ box: updated });
  });

  app.patch('/api/boxes/:id/rename', (req, res) => {
    const { newName } = (req.body ?? {}) as { newName?: string };
    if (!newName || typeof newName !== 'string') {
      throw new HttpError(400, 'newName is required.');
    }
    const renamed = engine.renameBox(req.params.id, newName);
    res.json({ box: renamed });
  });

  app.delete('/api/boxes/:id', (req, res) => {
    engine.deleteBox(req.params.id);
    res.json({ deleted: true });
  });

  app.post('/api/boxes/:id/empty', (req, res) => {
    engine.emptyBox(req.params.id);
    res.json({ emptied: true });
  });

  app.post('/api/boxes/empty-idle', (_req, res) => {
    const emptiedCount = engine.emptyAllIdleBoxes();
    res.json({ emptiedCount });
  });

  app.get('/api/boxes/:id/export', (req, res) => {
    const bundle = engine.exportBoxBundle(req.params.id);
    res.json(bundle);
  });

  app.post('/api/boxes/import', (req, res) => {
    const { bundle, targetName } = (req.body ?? {}) as {
      bundle?: ExportedBoxBundle;
      targetName?: string;
    };
    if (!bundle) {
      throw new HttpError(400, 'Box bundle payload is required.');
    }
    const created = engine.importBoxBundle(
      bundle,
      typeof targetName === 'string' ? targetName : undefined
    );
    res.status(201).json({ box: created });
  });

  app.get('/api/boxes/:id/launcher', (req, res) => {
    const osParam = String(req.query.os ?? process.platform);
    const targetOs =
      osParam === 'win32' || osParam === 'darwin' || osParam === 'linux' ? osParam : 'linux';
    res.json(engine.getBoxLauncherScript(req.params.id, targetOs));
  });

  app.get('/api/processes', (req, res) => {
    const boxId = typeof req.query.boxId === 'string' ? req.query.boxId : undefined;
    res.json({ processes: engine.listProcesses(boxId) });
  });

  app.post('/api/boxes/:id/run', (req, res) => {
    const { command, args } = (req.body ?? {}) as { command?: string; args?: string[] };
    if (!command || typeof command !== 'string' || !command.trim()) {
      throw new HttpError(400, 'Command is required.');
    }
    if (command.length > MAX_ARG_LENGTH) {
      throw new HttpError(400, `Command must be at most ${MAX_ARG_LENGTH} characters.`);
    }
    if (args !== undefined && !Array.isArray(args)) {
      throw new HttpError(400, 'args must be an array of strings.');
    }
    const cleanArgs = Array.isArray(args)
      ? args.filter((a): a is string => typeof a === 'string')
      : [];
    if (cleanArgs.length > MAX_RUN_ARGS) {
      throw new HttpError(400, `args must contain at most ${MAX_RUN_ARGS} entries.`);
    }
    if (cleanArgs.some((a) => a.length > MAX_ARG_LENGTH)) {
      throw new HttpError(400, `each argument must be at most ${MAX_ARG_LENGTH} characters.`);
    }
    const proc = engine.spawnProcess(req.params.id, command.trim(), cleanArgs);
    res.status(201).json({ process: proc });
  });

  app.post('/api/boxes/:id/probe', (req, res) => {
    const { probe } = (req.body ?? {}) as {
      probe?:
        | 'file-artifact'
        | 'blocked-ssh'
        | 'network-check'
        | 'registry-write'
        | 'browser-session'
        | 'email-client'
        | 'shell-session';
    };
    if (!probe) {
      throw new HttpError(400, 'Probe type is required.');
    }
    const proc = engine.runIsolationProbe(req.params.id, probe);
    res.status(201).json({ process: proc });
  });

  app.post('/api/processes/:pid/suspend', (req, res) => {
    const pid = Number(req.params.pid);
    if (!Number.isInteger(pid) || pid <= 0) {
      throw new HttpError(400, 'Invalid PID.');
    }
    if (!engine.suspendProcess(pid)) {
      throw new HttpError(400, 'Process is not running or cannot be suspended on this host.');
    }
    res.json({ suspended: true });
  });

  app.post('/api/processes/:pid/resume', (req, res) => {
    const pid = Number(req.params.pid);
    if (!Number.isInteger(pid) || pid <= 0) {
      throw new HttpError(400, 'Invalid PID.');
    }
    if (!engine.resumeProcess(pid)) {
      throw new HttpError(400, 'Process is not suspended or cannot be resumed on this host.');
    }
    res.json({ resumed: true });
  });

  app.post('/api/processes/:pid/terminate', (req, res) => {
    const pid = Number(req.params.pid);
    if (!Number.isInteger(pid) || pid <= 0) {
      throw new HttpError(400, 'Invalid PID.');
    }
    if (!engine.terminateProcess(pid)) {
      throw new HttpError(404, 'Process not found.');
    }
    res.json({ terminated: true });
  });

  app.post('/api/boxes/:id/terminate', (req, res) => {
    const terminatedCount = engine.terminateBox(req.params.id);
    res.json({ terminatedCount });
  });

  app.post('/api/processes/terminate-all', (_req, res) => {
    const terminatedCount = engine.terminateAll();
    res.json({ terminatedCount });
  });

  app.get('/api/files', (_req, res) => {
    res.json({ files: engine.listAllBoxFiles() });
  });

  app.get('/api/boxes/:id/files', (req, res) => {
    res.json({ files: engine.listBoxFiles(req.params.id) });
  });

  app.get('/api/boxes/:id/files/preview', (req, res) => {
    const rel = String(req.query.path ?? '');
    const result = engine.readBoxFile(req.params.id, rel);
    res.json(result);
  });

  app.get('/api/boxes/:id/files/download', (req, res, next) => {
    const rel = String(req.query.path ?? '');
    const { absolutePath } = engine.readBoxFile(req.params.id, rel);
    res.download(absolutePath, (err) => {
      if (err) next(err);
    });
  });

  app.post('/api/boxes/:id/recover', (req, res) => {
    const { relativePath, deleteOriginal } = (req.body ?? {}) as {
      relativePath?: string;
      deleteOriginal?: boolean;
    };
    if (!relativePath || typeof relativePath !== 'string') {
      throw new HttpError(400, 'relativePath is required.');
    }
    const result = engine.recoverFile(req.params.id, relativePath, Boolean(deleteOriginal));
    res.json(result);
  });

  app.delete('/api/boxes/:id/files', (req, res) => {
    const rel = String(req.query.path ?? '');
    engine.deleteBoxFile(req.params.id, rel);
    res.json({ deleted: true });
  });

  app.get('/api/boxes/:id/snapshots', (req, res) => {
    res.json({ snapshots: engine.listSnapshots(req.params.id) });
  });

  app.post('/api/boxes/:id/snapshots', (req, res) => {
    const { name, description } = (req.body ?? {}) as { name?: string; description?: string };
    const snapshot = engine.createSnapshot(
      req.params.id,
      typeof name === 'string' ? name : '',
      typeof description === 'string' ? description : ''
    );
    res.status(201).json({ snapshot });
  });

  app.patch('/api/boxes/:id/snapshots/:snapshotId', (req, res) => {
    const { name } = (req.body ?? {}) as { name?: string };
    const snapshot = engine.renameSnapshot(
      req.params.id,
      req.params.snapshotId,
      typeof name === 'string' ? name : ''
    );
    res.json({ snapshot });
  });

  app.post('/api/boxes/:id/snapshots/:snapshotId/restore', (req, res) => {
    const snapshot = engine.restoreSnapshot(req.params.id, req.params.snapshotId);
    res.json({ snapshot });
  });

  app.delete('/api/boxes/:id/snapshots/:snapshotId', (req, res) => {
    engine.deleteSnapshot(req.params.id, req.params.snapshotId);
    res.json({ deleted: true });
  });

  app.get('/api/logs/bundle', (req, res) => {
    const boxId = typeof req.query.boxId === 'string' ? req.query.boxId : undefined;
    const decision = parseEnum(req.query.decision, TRACE_DECISIONS, 'decision');
    const category = parseEnum(req.query.category, TRACE_CATEGORIES, 'category');
    res.json({
      traces: engine.listTraces({ boxId, decision, category }),
      sbieMessages: engine.listSbieMessages(boxId),
      recoveryHistory: engine.listRecoveryHistory(boxId),
      apiLogs: engine.listApiLogs(boxId),
    });
  });

  app.delete('/api/logs', (req, res) => {
    const kind = parseEnum(req.query.kind, LOG_KINDS, 'kind') ?? 'all';
    const boxId = typeof req.query.boxId === 'string' ? req.query.boxId : undefined;
    engine.clearLogs(kind, boxId);
    res.json({ cleared: true });
  });

  app.get('/api/ini', (_req, res) => {
    res.json({ content: engine.getIniContent() });
  });

  app.put('/api/ini', (req, res) => {
    const { content } = (req.body ?? {}) as { content?: string };
    if (typeof content !== 'string') {
      throw new HttpError(400, 'INI content string is required.');
    }
    res.json(engine.applyIniContent(content));
  });

  // Unknown API paths answer with JSON instead of falling through to the SPA shell.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Unknown API endpoint.' });
  });

  /**
   * THE BUILT RENDERER.
   *
   * It is served from the working directory by default, and the desktop app
   * names it instead: a packaged app is launched from wherever the person
   * started it (Finder starts an app in `/`), so `dist` under the working
   * directory is not there and the window would be blank. The desktop app
   * sets `CAPRIVESANDS_STATIC_DIR` before it loads the server.
   *
   * The desktop app is a production runtime even when NODE_ENV is not set -
   * a packaged app has no NODE_ENV at all - so `ELECTRON_RUN` counts as
   * production here. Without that, the packaged app tried to start a Vite
   * development server instead of serving the bundle.
   */
  const distDir = path.resolve(
    process.env.CAPRIVESANDS_STATIC_DIR ?? path.join(process.cwd(), 'dist')
  );
  const isProd =
    fs.existsSync(distDir) &&
    (process.env.NODE_ENV === 'production' ||
      process.env.ELECTRON_RUN === '1' ||
      // The flag is what "npm start" uses: `NODE_ENV=production node ...` is
      // POSIX shell syntax and does not run on Windows, and the app runs there.
      process.argv.includes('--production'));

  if (isProd) {
    app.use(express.static(distDir));
    // Single-page-app fallback. `app.get('/{*splat}')` is Express 5 / path-to-regexp
    // v8 syntax and never matches on Express 4, which left every deep link at 404.
    // A path-less middleware works on both major versions.
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'), (err) => {
        if (err) next(err);
      });
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    sendError(res, err);
  });

  return new Promise<{ server: ReturnType<typeof app.listen>; port: number; engine: SandboxEngine }>(
    (resolve, reject) => {
      const server = app.listen(port, host);
      server.once('error', reject);
      server.once('listening', () => {
        const address = server.address();
        const boundPort = typeof address === 'object' && address !== null ? address.port : port;
        console.log(`CapriveSands server listening on http://${host}:${boundPort}`);
        resolve({ server, port: boundPort, engine });
      });
    }
  );
}

/**
 * IS THIS THE SERVER BEING STARTED, OR IS IT BEING LOADED?
 *
 * Both names count: the TypeScript source (`server.ts`, the development path)
 * and the bundled JavaScript (`dist-server/server.cjs`, the packaged path).
 */
const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  /(^|[\\/])server\.(ts|cjs|js)$/.test(path.resolve(process.argv[1]));

if (isDirectExecution && !process.env.ELECTRON_IMPORTED) {
  createSandmanServer().catch((err) => {
    console.error('Failed to start CapriveSands server:', err);
    process.exit(1);
  });
}
