import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Mail,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api';
import {
  formatBytes,
  formatTime,
  PRESET_LABELS,
  type BoxPreset,
  type DiagnosticBundle,
  type ExportedBoxBundle,
  type HostPlatformInfo,
  type SandboxProcess,
  type SandboxSummary,
  type SnapshotInfo,
} from '../types';
import { SandmanLogo } from './SandmanLogo';
import { useEscapeToClose } from '../useEscapeToClose';

export function NewBoxModal({
  open,
  boxes,
  onClose,
  onCreate,
}: {
  open: boolean;
  boxes: SandboxSummary[];
  onClose: () => void;
  onCreate: (payload: {
    name: string;
    preset: BoxPreset;
    group: string;
    copyFromBoxId?: string;
  }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [group, setGroup] = useState('Workspaces');
  const [preset, setPreset] = useState<BoxPreset>('standard');
  const [copyFromBoxId, setCopyFromBoxId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEscapeToClose(onClose);
  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        name,
        preset,
        group,
        copyFromBoxId: copyFromBoxId || undefined,
      });
      setName('');
      setCopyFromBoxId('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-lg rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Create New Sandbox
          </h2>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2.5 rounded border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Sandbox Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. FinanceBrowser"
                className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Box Grouping
              </label>
              <input
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="e.g. Browsers"
                className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Box Type Preset
            </label>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as BoxPreset)}
              disabled={Boolean(copyFromBoxId)}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A] disabled:opacity-50"
            >
              {(Object.keys(PRESET_LABELS) as BoxPreset[]).map((k) => (
                <option key={k} value={k}>
                  {PRESET_LABELS[k]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Copy Settings From Existing Box (Optional)
            </label>
            <select
              value={copyFromBoxId}
              onChange={(e) => setCopyFromBoxId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
            >
              <option value="">None — Use Preset Defaults</option>
              {boxes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({PRESET_LABELS[b.options.preset]})
                </option>
              ))}
            </select>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#2A2E38]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              {submitting ? 'Creating...' : 'Create Box'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function DuplicateBoxModal({
  open,
  sourceBox,
  onClose,
  onDuplicate,
}: {
  open: boolean;
  sourceBox: SandboxSummary | null;
  onClose: () => void;
  onDuplicate: (sourceId: string, newName: string) => Promise<void>;
}) {
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open || !sourceBox) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onDuplicate(sourceBox.id, newName);
      setNewName('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-md rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <h2 className="text-sm font-semibold">Duplicate Sandbox — {sourceBox.name}</h2>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2 rounded border border-red-400 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300">
              {error}
            </div>
          )}
          <div>
            <label className="block font-medium mb-1">New Sandbox Name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={`${sourceBox.name}_Clone`}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-3 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#2A2E38]">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium"
            >
              <Copy className="w-3.5 h-3.5" />
              {busy ? 'Cloning...' : 'Duplicate'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SnapshotModal({
  open,
  box,
  snapshots,
  onClose,
  onCreate,
  onRename,
  onRestore,
  onDelete,
}: {
  open: boolean;
  box: SandboxSummary | null;
  snapshots: SnapshotInfo[];
  onClose: () => void;
  onCreate: (boxId: string, name: string, desc: string) => Promise<void>;
  onRename: (boxId: string, snapshotId: string, newName: string) => Promise<void>;
  onRestore: (boxId: string, snapshotId: string) => Promise<void>;
  onDelete: (boxId: string, snapshotId: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  if (!open || !box) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onCreate(box.id, name, desc);
      setName('');
      setDesc('');
    } finally {
      setBusy(false);
    }
  };

  const commitRename = async (snapshotId: string) => {
    const clean = editingName.trim();
    if (!clean) return;
    await onRename(box.id, snapshotId, clean);
    setEditingId(null);
    setEditingName('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-3xl rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <h2 className="text-sm font-semibold">Snapshot Manager — {box.name}</h2>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          <form onSubmit={submit} className="flex flex-wrap gap-2 items-end">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Snapshot Name (e.g. Clean State)"
              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
            />
            <input
              type="text"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Description"
              className="flex-[1.5] min-w-[200px] px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium"
            >
              <Camera className="w-3.5 h-3.5" />
              Take Snapshot
            </button>
          </form>

          <div className="border border-slate-200 dark:border-[#2C303A] rounded max-h-72 overflow-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-[#181A20] border-b border-slate-200 dark:border-[#2C303A] text-[11px] text-slate-500">
                <tr>
                  <th className="py-2 px-3">Checkpoint</th>
                  <th className="py-2 px-3">State</th>
                  <th className="py-2 px-3 text-right">Files</th>
                  <th className="py-2 px-3 text-right">Size</th>
                  <th className="py-2 px-3">Created</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272B35]">
                {snapshots.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500">
                      No snapshots created for {box.name}.
                    </td>
                  </tr>
                ) : (
                  snapshots.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2 px-3">
                        {editingId === s.id ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitRename(s.id);
                                }
                                if (e.key === 'Escape') {
                                  setEditingId(null);
                                }
                              }}
                              className="px-2 py-1 rounded border border-zinc-500 bg-white dark:bg-[#14161A] text-xs"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => commitRename(s.id)}
                              className="p-1 text-emerald-500 hover:bg-emerald-500/10 rounded"
                              title="Save Name"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="p-1 text-slate-400 hover:text-white rounded"
                              title="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="font-medium">{s.name}</div>
                            <div className="text-[11px] text-slate-500">{s.description}</div>
                          </>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        {s.isActive ? (
                          <span className="inline-flex items-center gap-1 text-emerald-500 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Active
                          </span>
                        ) : (
                          'Saved'
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{s.fileCount}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatBytes(s.totalBytes)}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-slate-500">{formatTime(s.createdAt)}</td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onRestore(box.id, s.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-[#2E333E] font-medium"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(s.id);
                            setEditingName(s.name);
                          }}
                          className="ml-1 p-1 text-slate-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                          title="Rename Snapshot"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(box.id, s.id)}
                          className="ml-1 p-1 text-slate-400 hover:text-red-500"
                          title="Delete Snapshot"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RunProgramModal({
  open,
  boxes,
  selectedBoxId,
  onClose,
  onRun,
  onProbe,
}: {
  open: boolean;
  boxes: SandboxSummary[];
  selectedBoxId: string;
  onClose: () => void;
  onRun: (boxId: string, command: string) => Promise<void>;
  onProbe: (
    boxId: string,
    probe:
      | 'file-artifact'
      | 'blocked-ssh'
      | 'network-check'
      | 'registry-write'
      | 'browser-session'
      | 'email-client'
      | 'shell-session'
  ) => Promise<void>;
}) {
  const [boxId, setBoxId] = useState(selectedBoxId);
  const [command, setCommand] = useState(
    'node -e "console.log(\'Running isolated in\', process.env.SANDBOXIE_BOX); setTimeout(()=>console.log(\'Done\'), 4000);"'
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const targetBoxId = boxes.some((b) => b.id === boxId) ? boxId : boxes[0]?.id ?? '';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onRun(targetBoxId, command);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-lg rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <h2 className="text-sm font-semibold">Run Sandboxed Program</h2>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={submit} className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2 rounded border border-red-400 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="block font-medium mb-1">Target Sandbox</label>
            <select
              value={targetBoxId}
              onChange={(e) => setBoxId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
            >
              {boxes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({PRESET_LABELS[b.options.preset]})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium mb-1">Executable & Arguments</label>
            <input
              type="text"
              required
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Runs with sanitized zero-secret environment (`shell: false`) inside the box root.
            </p>
          </div>

          <div className="pt-1 border-t border-slate-200 dark:border-[#2C303A]">
            {(() => {
              const targetBox = boxes.find((b) => b.id === targetBoxId);
              if (!targetBox || targetBox.options.runCommands.length === 0) return null;
              return (
                <div className="mb-3">
                  <div className="font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Box Custom RunCommands ({targetBox.name}):
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {targetBox.options.runCommands.map((rc) => (
                      <button
                        key={rc.id}
                        type="button"
                        onClick={async () => {
                          await onRun(targetBoxId, rc.command);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38] text-left truncate"
                        title={rc.command}
                      >
                        <Play className="w-3 h-3 text-zinc-500 shrink-0" />
                        <span className="truncate">{rc.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div className="font-medium text-slate-600 dark:text-slate-300 mb-2">
              SandMan Quick-Run Shortcuts:
            </div>
            <div className="grid grid-cols-3 gap-2 mb-3">
              <button
                type="button"
                onClick={async () => { await onProbe(targetBoxId, 'browser-session'); onClose(); }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38] text-left"
              >
                <Globe className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <span>Run Web Browser</span>
              </button>
              <button
                type="button"
                onClick={async () => { await onProbe(targetBoxId, 'email-client'); onClose(); }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38] text-left"
              >
                <Mail className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <span>Run Email Reader</span>
              </button>
              <button
                type="button"
                onClick={async () => { await onProbe(targetBoxId, 'shell-session'); onClose(); }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38] text-left"
              >
                <Terminal className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <span>Run Shell</span>
              </button>
            </div>

            <div className="font-medium text-slate-600 dark:text-slate-300 mb-2">
              Quick Isolation Verification Probes:
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={async () => { await onProbe(targetBoxId, 'file-artifact'); onClose(); }}
                className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38] text-left"
              >
                Write Download Artifact
              </button>
              <button
                type="button"
                onClick={async () => { await onProbe(targetBoxId, 'blocked-ssh'); onClose(); }}
                className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38] text-left"
              >
                Probe Blocked ~/.ssh Read
              </button>
              <button
                type="button"
                onClick={async () => { await onProbe(targetBoxId, 'network-check'); onClose(); }}
                className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38] text-left"
              >
                Probe Network Firewall
              </button>
              <button
                type="button"
                onClick={async () => { await onProbe(targetBoxId, 'registry-write'); onClose(); }}
                className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38] text-left"
              >
                Probe Virtual Registry Write
              </button>
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-3.5 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#2A2E38]">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium"
            >
              <Play className="w-3.5 h-3.5" />
              {busy ? 'Starting...' : 'Run Program'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ProcessOutputModal({
  proc,
  onClose,
}: {
  proc: SandboxProcess | null;
  onClose: () => void;
}) {
  if (!proc) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-2xl rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Terminal className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
            <span>Process Inspector — {proc.imageName} (PID {proc.pid})</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-3 text-xs">
          <div className="font-mono text-slate-500 break-all">{proc.command}</div>
          <div className="text-[11px] text-slate-500">Backend: {proc.isolationBackend}</div>
          <div className="grid md:grid-cols-2 gap-3">
            <IsolationList
              title="Enforced"
              tone="enforced"
              items={proc.isolationEnforced ?? []}
            />
            <IsolationList
              title="Not enforced"
              tone="gap"
              items={proc.isolationNotEnforced ?? []}
            />
          </div>
          <pre className="p-3 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A] font-mono text-xs overflow-auto max-h-72 leading-relaxed">
            {proc.outputTail.length > 0 ? proc.outputTail.join('\n') : '(No stdout/stderr lines captured)'}
          </pre>
        </div>
      </div>
    </div>
  );
}

/** WHAT THE ENGINE ENFORCED, AND WHAT IT KEPT BUT DID NOT ENFORCE. */
function IsolationList({
  title,
  tone,
  items,
}: {
  title: string;
  tone: 'enforced' | 'gap';
  items: string[];
}) {
  return (
    <div className="rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A] p-2">
      <div
        className={`text-[11px] font-semibold mb-1 ${
          tone === 'enforced'
            ? 'text-emerald-700 dark:text-emerald-400'
            : 'text-amber-700 dark:text-amber-400'
        }`}
      >
        {title}
      </div>
      {items.length === 0 ? (
        <div className="text-[11px] text-slate-500">Nothing reported.</div>
      ) : (
        <ul className="space-y-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-300">
          {items.map((item) => (
            <li key={item} className="break-all">
              • {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AboutModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-md rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <SandmanLogo className="w-7 h-7" />
            <div>
              <h2 className="text-sm font-semibold">CapriveSands</h2>
              <p className="text-[11px] text-slate-500">Cross-Platform Sandboxie-Plus Console</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
          Built in the authentic SandMan desktop model with expandable sandbox/process trees, incremental snapshots, Quick & Immediate Recovery, WFP/proxy network isolation, Resource Monitor, Sbie Messages, API & Trace logging, and live Sandboxie.ini synchronization across Electron (macOS, Windows, Linux) and web preview.
        </p>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  useEscapeToClose(onCancel);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-md rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl p-5 space-y-4 text-xs">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{message}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#2A2E38]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onCancel();
              } finally {
                setBusy(false);
              }
            }}
            className="px-4 py-1.5 rounded bg-red-600 hover:bg-red-500 text-white font-medium disabled:opacity-50"
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function RenameBoxModal({
  open,
  box,
  onClose,
  onRename,
}: {
  open: boolean;
  box: SandboxSummary | null;
  onClose: () => void;
  onRename: (boxId: string, newName: string) => Promise<void>;
}) {
  const [newName, setNewName] = useState(box?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && box) {
      setNewName(box.name);
      setError(null);
    }
  }, [open, box]);

  if (!open || !box) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onRename(box.id, newName.trim());
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-md rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <h2 className="text-sm font-semibold">Rename Sandbox — {box.name}</h2>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2 rounded border border-red-400 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300">
              {error}
            </div>
          )}
          <div>
            <label className="block font-medium mb-1">New Sandbox Name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Letters, numbers, dashes or underscores"
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
              autoFocus
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Renames the sandbox folder, snapshots, trace logs, and updates Sandboxie.ini.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-3 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#2A2E38]">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !newName.trim() || newName.trim() === box.name}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium disabled:opacity-40"
            >
              <Pencil className="w-3.5 h-3.5" />
              {busy ? 'Renaming...' : 'Rename Box'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CreateShortcutModal({
  open,
  box,
  defaultOs,
  onClose,
  onNotify,
}: {
  open: boolean;
  box: SandboxSummary | null;
  defaultOs: 'linux' | 'darwin' | 'win32';
  onClose: () => void;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}) {
  const [osTarget, setOsTarget] = useState<'linux' | 'darwin' | 'win32'>(defaultOs);
  const [fileName, setFileName] = useState('');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setOsTarget(defaultOs);
  }, [defaultOs]);

  useEffect(() => {
    if (!open || !box) return;
    setLoading(true);
    api
      .getBoxLauncher(box.id, osTarget)
      .then((res) => {
        setFileName(res.fileName);
        setContent(res.content);
      })
      .catch((err) => onNotify((err as Error).message, 'err'))
      .finally(() => setLoading(false));
  }, [open, box, osTarget, onNotify]);

  if (!open || !box) return null;

  const copyScript = async () => {
    try {
      await navigator.clipboard.writeText(content);
      onNotify(`Copied ${fileName} shortcut script to clipboard.`);
    } catch {
      onNotify('Clipboard copy failed.', 'err');
    }
  };

  const downloadScript = () => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || `${box.name}-shortcut.txt`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Downloaded launcher shortcut "${fileName}".`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-xl rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ExternalLink className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
            <span>Create Desktop Shortcut — {box.name}</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-slate-800 dark:text-slate-200">Target OS Launcher Format</div>
              <div className="text-[11px] text-slate-500">Generates an isolated desktop shortcut for [{box.name}]</div>
            </div>
            <select
              value={osTarget}
              onChange={(e) => setOsTarget(e.target.value as 'linux' | 'darwin' | 'win32')}
              className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
            >
              <option value="win32">Windows (.bat / Start.exe)</option>
              <option value="darwin">macOS (.command / sandbox-exec)</option>
              <option value="linux">Linux (.desktop / bwrap / unshare)</option>
            </select>
          </div>

          <div>
            <div className="text-[11px] font-mono text-slate-500 mb-1">
              Launcher file: {fileName || '...'}
            </div>
            <pre className="p-3 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A] font-mono text-[11px] overflow-auto max-h-56 leading-relaxed">
              {loading ? 'Generating launcher script...' : content}
            </pre>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={copyScript}
              disabled={!content}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38]"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Snippet
            </button>
            <button
              type="button"
              onClick={downloadScript}
              disabled={!content}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              Download Shortcut
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ServiceStatusModal({
  open,
  platform,
  onClose,
  onVerified,
}: {
  open: boolean;
  platform: HostPlatformInfo | null;
  onClose: () => void;
  onVerified: (msg: string) => void;
}) {
  const [checking, setChecking] = useState(false);
  const [statusInfo, setStatusInfo] = useState<{
    serviceName: string;
    connected: boolean;
    activeEngine: string;
    capabilities: HostPlatformInfo['isolationCapabilities'];
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setChecking(true);
    api
      .verifyService()
      .then((res) => setStatusInfo(res))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [open]);

  if (!open) return null;

  const caps = statusInfo?.capabilities ?? platform?.isolationCapabilities;

  const recheck = async () => {
    setChecking(true);
    try {
      const res = await api.verifyService();
      setStatusInfo(res);
      onVerified(`${res.serviceName} verified: ${res.activeEngine}`);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-lg rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Activity className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
            <span>SbieSvc Service & Driver Maintenance</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="p-3 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-medium">Service Connection</span>
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {statusInfo?.connected ?? true ? 'Connected' : 'Disconnected'}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              Service: {statusInfo?.serviceName ?? 'SbieSvc (CapriveSands)'}
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              Active Engine: {caps?.activeEngine ?? 'Detecting...'}
            </div>
          </div>

          <div className="border border-slate-200 dark:border-[#2C303A] rounded divide-y divide-slate-100 dark:divide-[#272B35]">
            <CapRow label="Linux Bubblewrap (bwrap)" active={Boolean(caps?.linuxBubblewrap)} />
            <CapRow label="Linux User Namespaces (unshare)" active={Boolean(caps?.linuxUnshare)} />
            <CapRow label="macOS Seatbelt (sandbox-exec)" active={Boolean(caps?.macosSandboxExec)} />
            <CapRow label="Windows SbieDrv Kernel Driver" active={Boolean(caps?.windowsSbieDriver)} />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={recheck}
              disabled={checking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              {checking ? 'Verifying...' : 'Re-verify Service & Driver'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CapRow({ label, active }: { label: string; active: boolean }) {
  return (
    <div className="px-3 py-2 flex items-center justify-between">
      <span className="text-slate-700 dark:text-slate-300">{label}</span>
      <span className={`font-mono text-[11px] ${active ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-400'}`}>
        {active ? 'Available' : 'Unavailable on host'}
      </span>
    </div>
  );
}

export function DiagnosticBundleModal({
  open,
  onClose,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}) {
  const [bundle, setBundle] = useState<DiagnosticBundle | null>(null);
  const [loading, setLoading] = useState(false);

  const loadBundle = () => {
    setLoading(true);
    api
      .getDiagnosticBundle()
      .then((res) => setBundle(res))
      .catch((err) => onNotify((err as Error).message, 'err'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (open) loadBundle();
  }, [open]);

  if (!open) return null;

  const jsonText = bundle ? JSON.stringify(bundle, null, 2) : '';

  const copyJson = async () => {
    if (!jsonText) return;
    try {
      await navigator.clipboard.writeText(jsonText);
      onNotify('Copied REA/MCP diagnostic JSON bundle to clipboard.');
    } catch {
      onNotify('Failed to copy diagnostic bundle.', 'err');
    }
  };

  const downloadJson = () => {
    if (!jsonText) return;
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `caprivesands-diagnostic-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Downloaded diagnostic bundle JSON.');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-3xl rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Activity className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
            <span>Diagnostic Evidence Bundle (REA / MCP JSON)</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="p-2 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A]">
              <div className="text-[10px] text-slate-500">Sandboxes</div>
              <div className="font-mono font-semibold text-sm">{bundle?.boxes.length ?? 0}</div>
            </div>
            <div className="p-2 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A]">
              <div className="text-[10px] text-slate-500">Processes</div>
              <div className="font-mono font-semibold text-sm">{bundle?.processes.length ?? 0}</div>
            </div>
            <div className="p-2 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A]">
              <div className="text-[10px] text-slate-500">Trace Events</div>
              <div className="font-mono font-semibold text-sm">{bundle?.traces.length ?? 0}</div>
            </div>
            <div className="p-2 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A]">
              <div className="text-[10px] text-slate-500">SBIE Messages</div>
              <div className="font-mono font-semibold text-sm">{bundle?.sbieMessages.length ?? 0}</div>
            </div>
          </div>

          <pre className="p-3 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A] font-mono text-[11px] overflow-auto max-h-72 leading-relaxed">
            {loading ? 'Collecting live sandbox telemetry and Sandboxie.ini...' : jsonText}
          </pre>

          <div className="flex justify-between items-center gap-2">
            <button
              type="button"
              onClick={loadBundle}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh Snapshot
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={copyJson}
                disabled={!jsonText}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38]"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy JSON
              </button>
              <button
                type="button"
                onClick={downloadJson}
                disabled={!jsonText}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSON Bundle
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ImportBoxModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (box: SandboxSummary) => Promise<void>;
}) {
  const [targetName, setTargetName] = useState('');
  const [rawJson, setRawJson] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  if (!open) return null;

  const handleFilePick = async (file: File | null) => {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      setRawJson(text);
    } catch {
      setError('Failed to read selected archive file.');
    }
  };

  const handleImport = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    let parsed: ExportedBoxBundle;
    try {
      parsed = JSON.parse(rawJson) as ExportedBoxBundle;
    } catch {
      setError('Invalid JSON archive payload.');
      return;
    }

    setImporting(true);
    try {
      const res = await api.importBox(parsed, targetName.trim() || undefined);
      await onImported(res.box);
      setTargetName('');
      setRawJson('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-xl rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Upload className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
            <span>Import Sandbox Archive (.caprivesands-box.json)</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white" aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleImport} className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2.5 rounded border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Target Sandbox Name (Optional Override)
              </label>
              <input
                type="text"
                value={targetName}
                onChange={(e) => setTargetName(e.target.value)}
                placeholder="Uses bundle boxName if blank"
                className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Load Exported Box File
              </label>
              <input
                type="file"
                accept=".json,.caprivesands-box.json"
                onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
                className="block w-full text-[11px] text-slate-500 file:mr-2 file:py-1 file:px-2.5 file:rounded file:border file:border-slate-300 dark:file:border-[#3A3F4B] file:bg-slate-100 dark:file:bg-[#2A2E38] file:text-slate-700 dark:file:text-slate-200"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Archive JSON (caprivesands.box.v1)
            </label>
            <textarea
              required
              rows={8}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              placeholder='Paste exported "caprivesands.box.v1" JSON or choose a file above...'
              className="w-full p-2.5 font-mono text-[11px] rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#2A2E38]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={importing || !rawJson.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] font-medium disabled:opacity-45"
            >
              <Upload className="w-3.5 h-3.5" />
              {importing ? 'Importing...' : 'Import Sandbox'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

