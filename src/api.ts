import type {
  ApiLogEntry,
  BoxOptions,
  BoxPreset,
  CompatibilityTemplateInfo,
  DiagnosticBundle,
  ExportedBoxBundle,
  GlobalSettings,
  HostPlatformInfo,
  RecoveryRecord,
  SandboxFileEntry,
  SandboxProcess,
  SandboxSummary,
  SbieMessage,
  SnapshotInfo,
  TraceCategory,
  TraceDecision,
  TraceEvent,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getSystem: () =>
    request<{
      platform: HostPlatformInfo;
      globalSettings: GlobalSettings;
      compatibilityTemplates: CompatibilityTemplateInfo[];
    }>('/api/system'),

  updateGlobalSettings: (patch: Partial<GlobalSettings>) =>
    request<GlobalSettings>('/api/system/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  applyCompatibilityTemplates: (templateIds: string[], boxId?: string) =>
    request<{ appliedCount: number; rulesAdded: number; boxesAffected: number }>(
      '/api/system/compatibility/apply',
      {
        method: 'POST',
        body: JSON.stringify({ templateIds, boxId }),
      }
    ),

  getBoxLauncher: (boxId: string, osTarget: 'linux' | 'darwin' | 'win32') =>
    request<{ fileName: string; content: string }>(
      `/api/boxes/${encodeURIComponent(boxId)}/launcher?os=${encodeURIComponent(osTarget)}`
    ),

  verifyService: () =>
    request<{
      serviceName: string;
      connected: boolean;
      activeEngine: string;
      capabilities: HostPlatformInfo['isolationCapabilities'];
    }>('/api/system/service', { method: 'POST' }),

  resetConfig: () =>
    request<{ reset: boolean }>('/api/system/reset-config', { method: 'POST' }),

  reloadIni: () =>
    request<{ boxesUpdated: number; iniContent: string }>('/api/system/reload-ini', {
      method: 'POST',
    }),

  getDiagnosticBundle: () => request<DiagnosticBundle>('/api/system/diagnostic-bundle'),

  listBoxes: () => request<{ boxes: SandboxSummary[] }>('/api/boxes'),

  createBox: (payload: {
    name: string;
    preset: BoxPreset;
    group: string;
    copyFromBoxId?: string;
  }) =>
    request<{ box: SandboxSummary }>('/api/boxes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  duplicateBox: (boxId: string, newName: string) =>
    request<{ box: SandboxSummary }>(`/api/boxes/${encodeURIComponent(boxId)}/duplicate`, {
      method: 'POST',
      body: JSON.stringify({ newName }),
    }),

  renameBox: (boxId: string, newName: string) =>
    request<{ box: SandboxSummary }>(`/api/boxes/${encodeURIComponent(boxId)}/rename`, {
      method: 'PATCH',
      body: JSON.stringify({ newName }),
    }),

  updateBoxOptions: (boxId: string, patch: Partial<BoxOptions>) =>
    request<{ box: SandboxSummary }>(`/api/boxes/${encodeURIComponent(boxId)}/options`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteBox: (boxId: string) =>
    request<{ deleted: boolean }>(`/api/boxes/${encodeURIComponent(boxId)}`, {
      method: 'DELETE',
    }),

  emptyBox: (boxId: string) =>
    request<{ emptied: boolean }>(`/api/boxes/${encodeURIComponent(boxId)}/empty`, {
      method: 'POST',
    }),

  emptyAllIdleBoxes: () =>
    request<{ emptiedCount: number }>('/api/boxes/empty-idle', {
      method: 'POST',
    }),

  exportBox: (boxId: string) =>
    request<ExportedBoxBundle>(`/api/boxes/${encodeURIComponent(boxId)}/export`),

  importBox: (bundle: ExportedBoxBundle, targetName?: string) =>
    request<{ box: SandboxSummary }>('/api/boxes/import', {
      method: 'POST',
      body: JSON.stringify({ bundle, targetName }),
    }),

  listProcesses: (boxId?: string) =>
    request<{ processes: SandboxProcess[] }>(
      boxId ? `/api/processes?boxId=${encodeURIComponent(boxId)}` : '/api/processes'
    ),

  runInBox: (boxId: string, command: string, args: string[] = []) =>
    request<{ process: SandboxProcess }>(`/api/boxes/${encodeURIComponent(boxId)}/run`, {
      method: 'POST',
      body: JSON.stringify({ command, args }),
    }),

  runProbe: (
    boxId: string,
    probe:
      | 'file-artifact'
      | 'blocked-ssh'
      | 'network-check'
      | 'registry-write'
      | 'browser-session'
      | 'email-client'
      | 'shell-session'
  ) =>
    request<{ process: SandboxProcess }>(`/api/boxes/${encodeURIComponent(boxId)}/probe`, {
      method: 'POST',
      body: JSON.stringify({ probe }),
    }),

  suspendProcess: (pid: number) =>
    request<{ suspended: boolean }>(`/api/processes/${pid}/suspend`, {
      method: 'POST',
    }),

  resumeProcess: (pid: number) =>
    request<{ resumed: boolean }>(`/api/processes/${pid}/resume`, {
      method: 'POST',
    }),

  terminateProcess: (pid: number) =>
    request<{ terminated: boolean }>(`/api/processes/${pid}/terminate`, {
      method: 'POST',
    }),

  terminateBox: (boxId: string) =>
    request<{ terminatedCount: number }>(`/api/boxes/${encodeURIComponent(boxId)}/terminate`, {
      method: 'POST',
    }),

  terminateAll: () =>
    request<{ terminatedCount: number }>('/api/processes/terminate-all', {
      method: 'POST',
    }),

  listAllFiles: () => request<{ files: SandboxFileEntry[] }>('/api/files'),

  listFiles: (boxId: string) =>
    request<{ files: SandboxFileEntry[] }>(`/api/boxes/${encodeURIComponent(boxId)}/files`),

  previewFile: (boxId: string, relativePath: string) =>
    request<{ absolutePath: string; preview: string }>(
      `/api/boxes/${encodeURIComponent(boxId)}/files/preview?path=${encodeURIComponent(relativePath)}`
    ),

  recoverFile: (boxId: string, relativePath: string, deleteOriginal: boolean) =>
    request<{ recoveredTo: string }>(`/api/boxes/${encodeURIComponent(boxId)}/recover`, {
      method: 'POST',
      body: JSON.stringify({ relativePath, deleteOriginal }),
    }),

  deleteFile: (boxId: string, relativePath: string) =>
    request<{ deleted: boolean }>(
      `/api/boxes/${encodeURIComponent(boxId)}/files?path=${encodeURIComponent(relativePath)}`,
      { method: 'DELETE' }
    ),

  listSnapshots: (boxId: string) =>
    request<{ snapshots: SnapshotInfo[] }>(`/api/boxes/${encodeURIComponent(boxId)}/snapshots`),

  createSnapshot: (boxId: string, name: string, description: string) =>
    request<{ snapshot: SnapshotInfo }>(`/api/boxes/${encodeURIComponent(boxId)}/snapshots`, {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),

  renameSnapshot: (boxId: string, snapshotId: string, name: string) =>
    request<{ snapshot: SnapshotInfo }>(
      `/api/boxes/${encodeURIComponent(boxId)}/snapshots/${encodeURIComponent(snapshotId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      }
    ),

  restoreSnapshot: (boxId: string, snapshotId: string) =>
    request<{ snapshot: SnapshotInfo }>(
      `/api/boxes/${encodeURIComponent(boxId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
      { method: 'POST' }
    ),

  deleteSnapshot: (boxId: string, snapshotId: string) =>
    request<{ deleted: boolean }>(
      `/api/boxes/${encodeURIComponent(boxId)}/snapshots/${encodeURIComponent(snapshotId)}`,
      { method: 'DELETE' }
    ),

  getLogsBundle: (filters?: {
    boxId?: string;
    decision?: TraceDecision;
    category?: TraceCategory;
  }) => {
    const params = new URLSearchParams();
    if (filters?.boxId) params.set('boxId', filters.boxId);
    if (filters?.decision) params.set('decision', filters.decision);
    if (filters?.category) params.set('category', filters.category);
    const qs = params.toString();
    return request<{
      traces: TraceEvent[];
      sbieMessages: SbieMessage[];
      recoveryHistory: RecoveryRecord[];
      apiLogs: ApiLogEntry[];
    }>(`/api/logs/bundle${qs ? `?${qs}` : ''}`);
  },

  clearLogs: (kind: 'trace' | 'messages' | 'api' | 'all', boxId?: string) => {
    const params = new URLSearchParams({ kind });
    if (boxId) params.set('boxId', boxId);
    return request<{ cleared: boolean }>(`/api/logs?${params.toString()}`, {
      method: 'DELETE',
    });
  },

  getIni: () => request<{ content: string }>('/api/ini'),

  saveIni: (content: string) =>
    request<{ boxesUpdated: number; iniContent: string }>('/api/ini', {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
};
