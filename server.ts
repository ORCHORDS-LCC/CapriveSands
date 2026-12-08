import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { SandboxEngine } from './server/sandboxEngine.ts';
import type { BoxPreset, ExportedBoxBundle, TraceCategory, TraceDecision } from './server/types.ts';

export async function createSandmanServer(options?: {
  port?: number;
  host?: string;
  runtimeMode?: 'web' | 'electron';
}) {
  const app = express();
  const port = options?.port ?? Number(process.env.PORT ?? 3000);
  const host = options?.host ?? '0.0.0.0';
  const runtimeMode = options?.runtimeMode ?? (process.env.ELECTRON_RUN ? 'electron' : 'web');
  const engine = new SandboxEngine();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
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
    try {
      const { templateIds, boxId } = req.body as { templateIds?: unknown; boxId?: unknown };
      const ids = Array.isArray(templateIds)
        ? templateIds.filter((x): x is string => typeof x === 'string')
        : [];
      const targetBoxId = typeof boxId === 'string' && boxId.trim() ? boxId.trim() : undefined;
      const result = engine.applyCompatibilityTemplates(ids, targetBoxId);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/system/service', (_req, res) => {
    res.json(engine.verifyServiceAndDriver());
  });

  app.post('/api/system/reset-config', (_req, res) => {
    engine.resetConfigToDefaults();
    res.json({ reset: true });
  });

  app.post('/api/system/reload-ini', (_req, res) => {
    try {
      res.json(engine.reloadIniFromDisk());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/system/diagnostic-bundle', (_req, res) => {
    res.json(engine.getDiagnosticBundle(runtimeMode));
  });

  app.get('/api/boxes', (_req, res) => {
    res.json({ boxes: engine.listBoxes() });
  });

  app.post('/api/boxes', (req, res) => {
    try {
      const { name, preset, group, copyFromBoxId } = req.body as {
        name?: string;
        preset?: BoxPreset;
        group?: string;
        copyFromBoxId?: string;
      };
      if (!name || typeof name !== 'string') {
        res.status(400).json({ error: 'Sandbox name is required.' });
        return;
      }
      const created = engine.createBox({
        name,
        preset: preset ?? 'standard',
        group: typeof group === 'string' ? group : 'Ungrouped',
        copyFromBoxId: typeof copyFromBoxId === 'string' ? copyFromBoxId : undefined,
      });
      res.status(201).json({ box: created });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/boxes/:id/duplicate', (req, res) => {
    try {
      const { newName } = req.body as { newName?: string };
      if (!newName || typeof newName !== 'string') {
        res.status(400).json({ error: 'newName is required.' });
        return;
      }
      const created = engine.duplicateBox(req.params.id, newName);
      res.status(201).json({ box: created });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/boxes/:id/options', (req, res) => {
    try {
      const updated = engine.updateBoxOptions(req.params.id, req.body ?? {});
      res.json({ box: updated });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/boxes/:id/rename', (req, res) => {
    try {
      const { newName } = req.body as { newName?: string };
      if (!newName || typeof newName !== 'string') {
        res.status(400).json({ error: 'newName is required.' });
        return;
      }
      const renamed = engine.renameBox(req.params.id, newName);
      res.json({ box: renamed });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/boxes/:id', (req, res) => {
    try {
      engine.deleteBox(req.params.id);
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/boxes/:id/empty', (req, res) => {
    try {
      engine.emptyBox(req.params.id);
      res.json({ emptied: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/boxes/empty-idle', (_req, res) => {
    const emptiedCount = engine.emptyAllIdleBoxes();
    res.json({ emptiedCount });
  });

  app.get('/api/boxes/:id/export', (req, res) => {
    try {
      const bundle = engine.exportBoxBundle(req.params.id);
      res.json(bundle);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/boxes/import', (req, res) => {
    try {
      const { bundle, targetName } = req.body as {
        bundle?: ExportedBoxBundle;
        targetName?: string;
      };
      if (!bundle) {
        res.status(400).json({ error: 'Box bundle payload is required.' });
        return;
      }
      const created = engine.importBoxBundle(
        bundle,
        typeof targetName === 'string' ? targetName : undefined
      );
      res.status(201).json({ box: created });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/boxes/:id/launcher', (req, res) => {
    try {
      const osParam = String(req.query.os ?? process.platform);
      const targetOs =
        osParam === 'win32' || osParam === 'darwin' || osParam === 'linux' ? osParam : 'linux';
      const script = engine.getBoxLauncherScript(req.params.id, targetOs);
      res.json(script);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/processes', (req, res) => {
    try {
      const boxId = typeof req.query.boxId === 'string' ? req.query.boxId : undefined;
      res.json({ processes: engine.listProcesses(boxId) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/boxes/:id/run', (req, res) => {
    try {
      const { command, args } = req.body as { command?: string; args?: string[] };
      if (!command || typeof command !== 'string' || !command.trim()) {
        res.status(400).json({ error: 'Command is required.' });
        return;
      }
      const cleanArgs = Array.isArray(args) ? args.filter((a): a is string => typeof a === 'string') : [];
      const proc = engine.spawnProcess(req.params.id, command.trim(), cleanArgs);
      res.status(201).json({ process: proc });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/boxes/:id/probe', (req, res) => {
    try {
      const { probe } = req.body as {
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
        res.status(400).json({ error: 'Probe type is required.' });
        return;
      }
      const proc = engine.runIsolationProbe(req.params.id, probe);
      res.status(201).json({ process: proc });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/processes/:pid/suspend', (req, res) => {
    const pid = Number(req.params.pid);
    if (!Number.isInteger(pid) || pid <= 0) {
      res.status(400).json({ error: 'Invalid PID.' });
      return;
    }
    const ok = engine.suspendProcess(pid);
    if (!ok) {
      res.status(400).json({ error: 'Process is not running or cannot be suspended.' });
      return;
    }
    res.json({ suspended: true });
  });

  app.post('/api/processes/:pid/resume', (req, res) => {
    const pid = Number(req.params.pid);
    if (!Number.isInteger(pid) || pid <= 0) {
      res.status(400).json({ error: 'Invalid PID.' });
      return;
    }
    const ok = engine.resumeProcess(pid);
    if (!ok) {
      res.status(400).json({ error: 'Process is not suspended or cannot be resumed.' });
      return;
    }
    res.json({ resumed: true });
  });

  app.post('/api/processes/:pid/terminate', (req, res) => {
    const pid = Number(req.params.pid);
    if (!Number.isInteger(pid) || pid <= 0) {
      res.status(400).json({ error: 'Invalid PID.' });
      return;
    }
    const ok = engine.terminateProcess(pid);
    if (!ok) {
      res.status(404).json({ error: 'Process not found.' });
      return;
    }
    res.json({ terminated: true });
  });

  app.post('/api/boxes/:id/terminate', (req, res) => {
    try {
      const terminatedCount = engine.terminateBox(req.params.id);
      res.json({ terminatedCount });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/processes/terminate-all', (_req, res) => {
    const terminatedCount = engine.terminateAll();
    res.json({ terminatedCount });
  });

  app.get('/api/files', (_req, res) => {
    res.json({ files: engine.listAllBoxFiles() });
  });

  app.get('/api/boxes/:id/files', (req, res) => {
    try {
      res.json({ files: engine.listBoxFiles(req.params.id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/boxes/:id/files/preview', (req, res) => {
    try {
      const rel = String(req.query.path ?? '');
      const result = engine.readBoxFile(req.params.id, rel);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/boxes/:id/files/download', (req, res) => {
    try {
      const rel = String(req.query.path ?? '');
      const { absolutePath } = engine.readBoxFile(req.params.id, rel);
      res.download(absolutePath);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/boxes/:id/recover', (req, res) => {
    try {
      const { relativePath, deleteOriginal } = req.body as {
        relativePath?: string;
        deleteOriginal?: boolean;
      };
      if (!relativePath || typeof relativePath !== 'string') {
        res.status(400).json({ error: 'relativePath is required.' });
        return;
      }
      const result = engine.recoverFile(req.params.id, relativePath, Boolean(deleteOriginal));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/boxes/:id/files', (req, res) => {
    try {
      const rel = String(req.query.path ?? '');
      engine.deleteBoxFile(req.params.id, rel);
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/boxes/:id/snapshots', (req, res) => {
    try {
      res.json({ snapshots: engine.listSnapshots(req.params.id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/boxes/:id/snapshots', (req, res) => {
    try {
      const { name, description } = req.body as { name?: string; description?: string };
      const snapshot = engine.createSnapshot(req.params.id, name ?? '', description ?? '');
      res.status(201).json({ snapshot });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/boxes/:id/snapshots/:snapshotId', (req, res) => {
    try {
      const { name } = req.body as { name?: string };
      const snapshot = engine.renameSnapshot(req.params.id, req.params.snapshotId, name ?? '');
      res.json({ snapshot });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/boxes/:id/snapshots/:snapshotId/restore', (req, res) => {
    try {
      const snapshot = engine.restoreSnapshot(req.params.id, req.params.snapshotId);
      res.json({ snapshot });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/boxes/:id/snapshots/:snapshotId', (req, res) => {
    try {
      engine.deleteSnapshot(req.params.id, req.params.snapshotId);
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/logs/bundle', (req, res) => {
    const boxId = typeof req.query.boxId === 'string' ? req.query.boxId : undefined;
    const decision = typeof req.query.decision === 'string' ? (req.query.decision as TraceDecision) : undefined;
    const category = typeof req.query.category === 'string' ? (req.query.category as TraceCategory) : undefined;
    res.json({
      traces: engine.listTraces({ boxId, decision, category }),
      sbieMessages: engine.listSbieMessages(boxId),
      recoveryHistory: engine.listRecoveryHistory(boxId),
      apiLogs: engine.listApiLogs(boxId),
    });
  });

  app.delete('/api/logs', (req, res) => {
    const kind = (typeof req.query.kind === 'string' ? req.query.kind : 'all') as
      | 'trace'
      | 'messages'
      | 'api'
      | 'all';
    const boxId = typeof req.query.boxId === 'string' ? req.query.boxId : undefined;
    engine.clearLogs(kind, boxId);
    res.json({ cleared: true });
  });

  app.get('/api/ini', (_req, res) => {
    res.json({ content: engine.getIniContent() });
  });

  app.put('/api/ini', (req, res) => {
    try {
      const { content } = req.body as { content?: string };
      if (typeof content !== 'string') {
        res.status(400).json({ error: 'INI content string is required.' });
        return;
      }
      const result = engine.applyIniContent(content);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return new Promise<{ server: ReturnType<typeof app.listen>; port: number; engine: SandboxEngine }>((resolve) => {
    const server = app.listen(port, host, () => {
      console.log(`CapriveSands server listening on http://${host}:${port}`);
      resolve({ server, port, engine });
    });
  });
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith('server.ts');

if (isDirectExecution && !process.env.ELECTRON_IMPORTED) {
  createSandmanServer().catch((err) => {
    console.error('Failed to start CapriveSands server:', err);
    process.exit(1);
  });
}
