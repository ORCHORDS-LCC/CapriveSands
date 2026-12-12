import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  CornerUpRight,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Info,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import { desktopBridge, revealInFileManager } from '../desktop';
import {
  formatBytes,
  formatTime,
  type ApiLogEntry,
  type DockTab,
  type IsolationRuleKind,
  type RecoveryRecord,
  type SandboxFileEntry,
  type SandboxSummary,
  type SbieMessage,
  type TraceEvent,
} from '../types';

interface BottomDockProps {
  activeTab: DockTab;
  heightPx: number;
  onChangeTab: (tab: DockTab) => void;
  selectedBox: SandboxSummary | null;
  allFiles: SandboxFileEntry[];
  traces: TraceEvent[];
  sbieMessages: SbieMessage[];
  recoveryHistory: RecoveryRecord[];
  apiLogs: ApiLogEntry[];
  pidFilter: number | null;
  onClearPidFilter: () => void;
  onRefresh: () => void;
  onClearLogs: (kind: 'trace' | 'messages' | 'api') => Promise<void>;
  onRecoverFile: (boxId: string, relativePath: string, deleteOriginal: boolean) => Promise<void>;
  onDeleteFile: (boxId: string, relativePath: string) => Promise<void>;
  onAddRuleFromMonitor: (boxId: string, kind: IsolationRuleKind, targetPath: string) => Promise<void>;
  onRunProbe: (boxId: string, probe: 'file-artifact' | 'blocked-ssh' | 'network-check' | 'registry-write') => Promise<void>;
}

const TABS: Array<{ id: DockTab; label: string }> = [
  { id: 'messages', label: 'Sbie Messages' },
  { id: 'resource', label: 'Resource Monitor' },
  { id: 'recovery', label: 'Recovery Log' },
  { id: 'trace', label: 'Trace Log' },
  { id: 'api', label: 'API Log' },
  { id: 'explorer', label: 'Box Explorer' },
];

export function BottomDock({
  activeTab,
  heightPx,
  onChangeTab,
  selectedBox,
  allFiles,
  traces,
  sbieMessages,
  recoveryHistory,
  apiLogs,
  pidFilter,
  onClearPidFilter,
  onRefresh,
  onClearLogs,
  onRecoverFile,
  onDeleteFile,
  onAddRuleFromMonitor,
  onRunProbe,
}: BottomDockProps) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [scopeSelectedOnly, setScopeSelectedOnly] = useState(false);
  const [recoverySubTab, setRecoverySubTab] = useState<'queue' | 'history'>('queue');
  const [previewTarget, setPreviewTarget] = useState<{ boxId: string; path: string } | null>(null);
  const [previewText, setPreviewText] = useState('');
  // THE DESKTOP SHELL can show a recovered file in the file manager; the web
  // build cannot, and the button is only drawn where it can answer.
  const canReveal = desktopBridge() !== undefined;

  useEffect(() => {
    if (!previewTarget) {
      setPreviewText('');
      return;
    }
    let alive = true;
    api
      .previewFile(previewTarget.boxId, previewTarget.path)
      .then((res) => {
        if (alive) setPreviewText(res.preview);
      })
      .catch(() => {
        if (alive) setPreviewText('(Unable to preview file)');
      });
    return () => {
      alive = false;
    };
  }, [previewTarget]);

  const q = query.trim().toLowerCase();

  const filteredMessages = sbieMessages.filter((m) => {
    if (scopeSelectedOnly && selectedBox && m.boxName !== selectedBox.name && m.boxName !== 'System') {
      return false;
    }
    if (!q) return true;
    return (
      m.code.toLowerCase().includes(q) ||
      m.details.toLowerCase().includes(q) ||
      m.boxName.toLowerCase().includes(q)
    );
  });

  const filteredTraces = traces.filter((t) => {
    if (pidFilter !== null && t.pid !== pidFilter) return false;
    if (scopeSelectedOnly && selectedBox && t.boxId !== selectedBox.id) return false;
    if (!q) return true;
    return (
      t.target.toLowerCase().includes(q) ||
      t.operation.toLowerCase().includes(q) ||
      t.processName.toLowerCase().includes(q) ||
      (t.ruleApplied?.toLowerCase().includes(q) ?? false)
    );
  });

  const filteredApiLogs = apiLogs.filter((a) => {
    if (pidFilter !== null && a.pid !== pidFilter) return false;
    if (scopeSelectedOnly && selectedBox && a.boxId !== selectedBox.id) return false;
    if (!q) return true;
    return (
      a.apiName.toLowerCase().includes(q) ||
      a.arguments.toLowerCase().includes(q) ||
      a.processName.toLowerCase().includes(q)
    );
  });

  const boxFiles = selectedBox ? allFiles.filter((f) => f.boxId === selectedBox.id) : allFiles;
  const recoverableFiles = (scopeSelectedOnly && selectedBox ? boxFiles : allFiles).filter((f) => {
    if (!q) return true;
    return f.name.toLowerCase().includes(q) || f.relativePath.toLowerCase().includes(q);
  });

  return (
    <section
      style={{ height: expanded ? 430 : heightPx }}
      className="border-t border-slate-300 dark:border-[#2C303A] bg-white dark:bg-[#191B20] flex flex-col shrink-0"
    >
      {/* Dock Tab Strip + Controls */}
      <div className="px-3 py-1.5 border-b border-slate-200 dark:border-[#2C303A] bg-slate-100 dark:bg-[#1E2128] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          {TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-[#2A2E38] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {pidFilter !== null && (
            <button
              type="button"
              onClick={onClearPidFilter}
              className="px-2 py-0.5 rounded text-[11px] font-mono bg-zinc-200 dark:bg-[#2E333E] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-300 dark:hover:bg-[#3A404E]"
            >
              PID {pidFilter} ×
            </button>
          )}

          {selectedBox && (
            <button
              type="button"
              onClick={() => setScopeSelectedOnly(!scopeSelectedOnly)}
              className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                scopeSelectedOnly
                  ? 'border-zinc-500 bg-zinc-200/70 dark:bg-[#2E333E] text-zinc-900 dark:text-zinc-100'
                  : 'border-slate-200 dark:border-[#323642] text-slate-600 dark:text-slate-400'
              }`}
            >
              {scopeSelectedOnly ? `Box: ${selectedBox.name}` : 'Scope: All Boxes'}
            </button>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter..."
              className="w-40 pl-7 pr-2 py-1 text-xs rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
            />
          </div>

          <button
            type="button"
            onClick={onRefresh}
            title="Refresh"
            className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          {(activeTab === 'messages' || activeTab === 'trace' || activeTab === 'resource' || activeTab === 'api') && (
            <button
              type="button"
              onClick={() =>
                onClearLogs(
                  activeTab === 'messages' ? 'messages' : activeTab === 'api' ? 'api' : 'trace'
                )
              }
              title="Clear Log"
              className="p-1 rounded text-slate-500 hover:text-red-500 dark:text-slate-400"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            title={expanded ? 'Restore Dock Height' : 'Expand Dock Height'}
            className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Dock Viewport */}
      <div className="flex-1 min-h-0 overflow-auto bg-white dark:bg-[#14161A]">
        {/* 1. Sbie Messages */}
        {activeTab === 'messages' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-[#1A1D24] border-b border-slate-200 dark:border-[#2C303A] text-[11px] text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-1.5 px-3 w-24">Time</th>
                <th className="py-1.5 px-3 w-28">Message ID</th>
                <th className="py-1.5 px-3 w-36">Sandbox</th>
                <th className="py-1.5 px-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#20232B]">
              {filteredMessages.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No SBIE messages recorded.
                  </td>
                </tr>
              ) : (
                filteredMessages.map((msg) => (
                  <tr key={msg.id} className="hover:bg-slate-50 dark:hover:bg-[#1B1F27]">
                    <td className="py-1.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatTime(msg.timestamp)}
                    </td>
                    <td className="py-1.5 px-3 font-mono font-semibold whitespace-nowrap">
                      {msg.severity === 'error' ? (
                        <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                          <XCircle className="w-3.5 h-3.5" />
                          {msg.code}
                        </span>
                      ) : msg.severity === 'warning' ? (
                        <span className="inline-flex items-center gap-1 text-zinc-700 dark:text-zinc-200">
                          <AlertTriangle className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                          {msg.code}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-300">
                          <Info className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                          {msg.code}
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-3 font-medium text-slate-700 dark:text-slate-300">
                      [{msg.boxName}]
                    </td>
                    <td className="py-1.5 px-3 text-slate-700 dark:text-slate-200">{msg.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {/* 2. Resource Monitor */}
        {activeTab === 'resource' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-[#1A1D24] border-b border-slate-200 dark:border-[#2C303A] text-[11px] text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-1.5 px-3 w-24">Time</th>
                <th className="py-1.5 px-3 w-28">Sandbox</th>
                <th className="py-1.5 px-3 w-36">Process</th>
                <th className="py-1.5 px-3 w-24">Resource</th>
                <th className="py-1.5 px-3 w-28">Decision</th>
                <th className="py-1.5 px-3">Target Path / Value</th>
                <th className="py-1.5 px-3 w-32 text-right">Quick Rule</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#20232B]">
              {filteredTraces.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No resource access events captured yet. Run a program or probe from the Sandbox menu.
                  </td>
                </tr>
              ) : (
                filteredTraces.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-[#1B1F27]">
                    <td className="py-1.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatTime(ev.timestamp)}
                    </td>
                    <td className="py-1.5 px-3 text-slate-700 dark:text-slate-300">{ev.boxName}</td>
                    <td className="py-1.5 px-3 font-mono text-slate-800 dark:text-slate-200">
                      {ev.processName} {ev.pid > 0 ? `(${ev.pid})` : ''}
                    </td>
                    <td className="py-1.5 px-3 uppercase text-[11px] text-slate-500 dark:text-slate-400">
                      {ev.category}
                    </td>
                    <td className="py-1.5 px-3">
                      <DecisionBadge decision={ev.decision} />
                    </td>
                    <td className="py-1.5 px-3 font-mono text-slate-800 dark:text-slate-200 truncate max-w-[360px]">
                      {ev.target}
                    </td>
                    <td className="py-1.5 px-3 text-right">
                      {ev.category === 'file' && (
                        <button
                          type="button"
                          onClick={() =>
                            onAddRuleFromMonitor(
                              ev.boxId,
                              ev.decision === 'blocked' ? 'OpenFilePath' : 'ClosedFilePath',
                              ev.target
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-[#2E333E]"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{ev.decision === 'blocked' ? 'Allow' : 'Block'}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {/* 3. Recovery Log */}
        {activeTab === 'recovery' && (
          <div className="flex flex-col h-full">
            <div className="px-3 py-1.5 border-b border-slate-100 dark:border-[#23262E] flex items-center gap-3 text-xs bg-slate-50/50 dark:bg-[#16181D]">
              <button
                type="button"
                onClick={() => setRecoverySubTab('queue')}
                className={`font-medium ${
                  recoverySubTab === 'queue'
                    ? 'text-zinc-900 dark:text-zinc-100 underline underline-offset-4'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Recoverable Box Files ({recoverableFiles.length})
              </button>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">|</span>
              <button
                type="button"
                onClick={() => setRecoverySubTab('history')}
                className={`font-medium ${
                  recoverySubTab === 'history'
                    ? 'text-zinc-900 dark:text-zinc-100 underline underline-offset-4'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Recovery History ({recoveryHistory.length})
              </button>
            </div>

            {recoverySubTab === 'queue' ? (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-[#1A1D24] border-b border-slate-200 dark:border-[#2C303A] text-[11px] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-1.5 px-3">Sandbox</th>
                    <th className="py-1.5 px-3">File Name</th>
                    <th className="py-1.5 px-3">Contained Path</th>
                    <th className="py-1.5 px-3 text-right">Size</th>
                    <th className="py-1.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#20232B]">
                  {recoverableFiles.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        No files waiting in sandboxed folders.
                      </td>
                    </tr>
                  ) : (
                    recoverableFiles.map((f) => (
                      <tr key={`${f.boxId}:${f.relativePath}`} className="hover:bg-slate-50 dark:hover:bg-[#1B1F27]">
                        <td className="py-1.5 px-3 font-medium text-slate-700 dark:text-slate-300">
                          {f.boxName}
                        </td>
                        <td className="py-1.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                          {f.name}
                        </td>
                        <td className="py-1.5 px-3 font-mono text-slate-500 dark:text-slate-400 truncate max-w-[320px]">
                          {f.relativePath}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatBytes(f.sizeBytes)}
                        </td>
                        <td className="py-1.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onRecoverFile(f.boxId, f.relativePath, false)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-[#2E333E] font-medium"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                            Recover Copy
                          </button>
                          <button
                            type="button"
                            onClick={() => onRecoverFile(f.boxId, f.relativePath, true)}
                            className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 font-medium"
                          >
                            Move Out
                          </button>
                          <a
                            href={`/api/boxes/${encodeURIComponent(f.boxId)}/files/download?path=${encodeURIComponent(f.relativePath)}`}
                            className="ml-1 inline-flex p-1 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                            title="Download"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => onDeleteFile(f.boxId, f.relativePath)}
                            className="ml-1 inline-flex p-1 rounded text-slate-500 hover:text-red-500 dark:text-slate-400"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-[#1A1D24] border-b border-slate-200 dark:border-[#2C303A] text-[11px] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-1.5 px-3 w-24">Time</th>
                    <th className="py-1.5 px-3 w-32">Sandbox</th>
                    <th className="py-1.5 px-3">File</th>
                    <th className="py-1.5 px-3">Mode</th>
                    <th className="py-1.5 px-3">Host Destination</th>
                    <th className="py-1.5 px-3 text-right">Reveal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#20232B]">
                  {recoveryHistory.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        No files recovered to the host yet.
                      </td>
                    </tr>
                  ) : (
                    recoveryHistory.map((rec) => (
                      <tr key={rec.id} className="hover:bg-slate-50 dark:hover:bg-[#1B1F27]">
                        <td className="py-1.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatTime(rec.timestamp)}
                        </td>
                        <td className="py-1.5 px-3 text-slate-700 dark:text-slate-300">{rec.boxName}</td>
                        <td className="py-1.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                          {rec.fileName} ({formatBytes(rec.sizeBytes)})
                        </td>
                        <td className="py-1.5 px-3 uppercase text-[11px] text-emerald-600 dark:text-emerald-400">
                          {rec.mode}
                        </td>
                        <td className="py-1.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[340px]">
                          {rec.destinationPath}
                        </td>
                        <td className="py-1.5 px-3 text-right whitespace-nowrap">
                          {canReveal ? (
                            <button
                              type="button"
                              onClick={() => void revealInFileManager(rec.destinationPath)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-[#2E333E] font-medium"
                              title="Show the recovered file in the file manager"
                            >
                              <FolderOpen className="w-3 h-3" />
                              Reveal
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* 4. Trace Log */}
        {activeTab === 'trace' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-[#1A1D24] border-b border-slate-200 dark:border-[#2C303A] text-[11px] text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-1.5 px-3 w-14">Seq</th>
                <th className="py-1.5 px-3 w-24">Time</th>
                <th className="py-1.5 px-3 w-16">Code</th>
                <th className="py-1.5 px-3 w-36">Process / PID</th>
                <th className="py-1.5 px-3 w-40">Operation</th>
                <th className="py-1.5 px-3">Path / Policy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#20232B]">
              {filteredTraces.map((ev) => (
                <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-[#1B1F27]">
                  <td className="py-1.5 px-3 font-mono tabular-nums text-slate-400">#{ev.seq}</td>
                  <td className="py-1.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatTime(ev.timestamp)}
                  </td>
                  <td className="py-1.5 px-3 font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                    {ev.subsystemCode}
                  </td>
                  <td className="py-1.5 px-3 font-mono text-slate-800 dark:text-slate-200">
                    {ev.processName}{ev.pid > 0 ? ` (${ev.pid})` : ''}
                  </td>
                  <td className="py-1.5 px-3 font-mono text-slate-700 dark:text-slate-300">
                    {ev.operation}
                  </td>
                  <td className="py-1.5 px-3 font-mono text-slate-700 dark:text-slate-200">
                    {ev.target}
                    {ev.ruleApplied ? `  [${ev.ruleApplied}]` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* 5. API Log */}
        {activeTab === 'api' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-[#1A1D24] border-b border-slate-200 dark:border-[#2C303A] text-[11px] text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-1.5 px-3 w-24">Time</th>
                <th className="py-1.5 px-3 w-28">Sandbox</th>
                <th className="py-1.5 px-3 w-36">Process / PID</th>
                <th className="py-1.5 px-3 w-40">API Function</th>
                <th className="py-1.5 px-3">Arguments</th>
                <th className="py-1.5 px-3 w-56">Return Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#20232B]">
              {filteredApiLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No API call hooks logged yet.
                  </td>
                </tr>
              ) : (
                filteredApiLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-[#1B1F27]">
                    <td className="py-1.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatTime(entry.timestamp)}
                    </td>
                    <td className="py-1.5 px-3 text-slate-700 dark:text-slate-300">{entry.boxName}</td>
                    <td className="py-1.5 px-3 font-mono text-slate-800 dark:text-slate-200">
                      {entry.processName} ({entry.pid})
                    </td>
                    <td className="py-1.5 px-3 font-mono font-medium text-sky-600 dark:text-sky-400">
                      {entry.apiName}
                    </td>
                    <td className="py-1.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[300px]">
                      {entry.arguments}
                    </td>
                    <td className="py-1.5 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                      {entry.returnStatus}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {/* 6. Box Explorer & Isolation Probes */}
        {activeTab === 'explorer' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 h-full divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-[#2C303A]">
            <div className="lg:col-span-2 overflow-auto">
              <div className="px-3 py-1.5 border-b border-slate-100 dark:border-[#23262E] bg-slate-50/50 dark:bg-[#16181D] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {selectedBox ? `Virtual Root: ${selectedBox.name}` : 'All Boxes'}
                </span>
                {selectedBox && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRunProbe(selectedBox.id, 'file-artifact')}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#23262E] text-[11px]"
                    >
                      + Write Artifact
                    </button>
                    <button
                      type="button"
                      onClick={() => onRunProbe(selectedBox.id, 'blocked-ssh')}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#23262E] text-[11px]"
                    >
                      Probe Blocked SSH
                    </button>
                    <button
                      type="button"
                      onClick={() => onRunProbe(selectedBox.id, 'network-check')}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#23262E] text-[11px]"
                    >
                      Probe Firewall
                    </button>
                    <button
                      type="button"
                      onClick={() => onRunProbe(selectedBox.id, 'registry-write')}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#23262E] text-[11px]"
                    >
                      Probe Virtual Reg
                    </button>
                  </div>
                )}
              </div>

              <table className="w-full text-left border-collapse text-xs">
                <tbody className="divide-y divide-slate-100 dark:divide-[#20232B]">
                  {boxFiles.map((f) => (
                    <tr
                      key={`${f.boxId}:${f.relativePath}`}
                      onClick={() => setPreviewTarget({ boxId: f.boxId, path: f.relativePath })}
                      className={`cursor-pointer ${
                        previewTarget?.path === f.relativePath
                          ? 'bg-sky-500/12 dark:bg-[#1D3557]/60'
                          : 'hover:bg-slate-50 dark:hover:bg-[#1B1F27]'
                      }`}
                    >
                      <td className="py-1.5 px-3">
                        <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                          <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{f.name}</span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[360px]">
                          {f.relativePath}
                        </div>
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatBytes(f.sizeBytes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-3 overflow-auto bg-slate-50/40 dark:bg-[#111317]">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                <Eye className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                <span>File Content Preview</span>
              </div>
              {previewTarget ? (
                <pre className="font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-all leading-relaxed">
                  {previewText || '(Empty file)'}
                </pre>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Select a file on the left to inspect its isolated contents safely.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function DecisionBadge({ decision }: { decision: 'allowed' | 'redirected' | 'blocked' }) {
  if (decision === 'allowed') {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Allowed
      </span>
    );
  }
  if (decision === 'redirected') {
    return (
      <span className="inline-flex items-center gap-1 text-zinc-700 dark:text-zinc-300 font-medium">
        <CornerUpRight className="w-3.5 h-3.5" />
        Redirected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
      <Ban className="w-3.5 h-3.5" />
      Blocked
    </span>
  );
}
