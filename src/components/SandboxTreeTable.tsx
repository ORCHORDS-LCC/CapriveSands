import { Fragment, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderUp,
  MoreHorizontal,
  Pause,
  Play,
  Square,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  formatBytes,
  formatTime,
  PRESET_LABELS,
  type SandboxFileEntry,
  type SandboxProcess,
  type SandboxSummary,
} from '../types';
import { SandboxCubeIcon } from './SandboxCubeIcon';

interface ContextMenuState {
  x: number;
  y: number;
  kind: 'box' | 'process';
  box: SandboxSummary;
  process?: SandboxProcess;
}

interface SandboxTreeTableProps {
  boxes: SandboxSummary[];
  processes: SandboxProcess[];
  files: SandboxFileEntry[];
  treeDisplayMode: 'programs' | 'files';
  showHiddenBoxes: boolean;
  searchQuery?: string;
  selectedBoxId: string;
  selectedPid: number | null;
  expandedBoxes: Record<string, boolean>;
  collapsedGroups: Record<string, boolean>;
  onToggleGroup: (group: string) => void;
  onToggleBoxExpand: (boxId: string) => void;
  onSelectBox: (boxId: string) => void;
  onSelectProcess: (proc: SandboxProcess) => void;
  onRunInBox: (boxId: string) => void;
  onRunCommand: (boxId: string, command: string) => void;
  onRunProbe: (
    boxId: string,
    probe:
      | 'file-artifact'
      | 'blocked-ssh'
      | 'network-check'
      | 'registry-write'
      | 'browser-session'
      | 'email-client'
      | 'shell-session'
  ) => void;
  onTerminateBox: (boxId: string) => void;
  onSuspendProcess: (pid: number) => void;
  onResumeProcess: (pid: number) => void;
  onTerminateProcess: (pid: number) => void;
  onExploreBox: (boxId: string) => void;
  onOpenBoxDir: (box: SandboxSummary) => void;
  onRecoverBox: (boxId: string) => void;
  onRecoverFile: (boxId: string, relativePath: string, deleteOriginal: boolean) => void;
  onDeleteFile: (boxId: string, relativePath: string) => void;
  onSnapshotsBox: (boxId: string) => void;
  onEmptyBox: (boxId: string) => void;
  onRenameBox: (boxId: string) => void;
  onDuplicateBox: (boxId: string) => void;
  onCreateShortcut: (boxId: string) => void;
  onExportBox: (boxId: string) => void;
  onToggleBoxEnabled: (box: SandboxSummary) => void;
  onToggleBoxHidden: (box: SandboxSummary) => void;
  showLauncherEntries: boolean;
  onToggleDisableForceRules: (box: SandboxSummary) => void;
  onOpenBoxOptions: (boxId: string) => void;
  onDeleteBox: (boxId: string) => void;
  onInspectProcessOutput: (proc: SandboxProcess) => void;
  onFilterLogsToPid: (proc: SandboxProcess) => void;
}

export function SandboxTreeTable({
  boxes,
  processes,
  files,
  treeDisplayMode,
  showHiddenBoxes,
  searchQuery = '',
  selectedBoxId,
  selectedPid,
  expandedBoxes,
  collapsedGroups,
  onToggleGroup,
  onToggleBoxExpand,
  onSelectBox,
  onSelectProcess,
  onRunInBox,
  onRunCommand,
  onRunProbe,
  onTerminateBox,
  onSuspendProcess,
  onResumeProcess,
  onTerminateProcess,
  onExploreBox,
  onOpenBoxDir,
  onRecoverBox,
  onRecoverFile,
  onDeleteFile,
  onSnapshotsBox,
  onEmptyBox,
  onRenameBox,
  onDuplicateBox,
  onCreateShortcut,
  onExportBox,
  onToggleBoxEnabled,
  onToggleBoxHidden,
  showLauncherEntries,
  onToggleDisableForceRules,
  onOpenBoxOptions,
  onDeleteBox,
  onInspectProcessOutput,
  onFilterLogsToPid,
}: SandboxTreeTableProps) {
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onEsc);
    };
  }, [ctxMenu]);

  const q = searchQuery.trim().toLowerCase();
  const baseBoxes = showHiddenBoxes ? boxes : boxes.filter((b) => !b.options.hidden);
  const visibleBoxes = q
    ? baseBoxes.filter((b) => {
        if (b.name.toLowerCase().includes(q) || (b.options.group || '').toLowerCase().includes(q)) {
          return true;
        }
        return processes.some(
          (p) =>
            p.boxId === b.id &&
            (p.imageName.toLowerCase().includes(q) ||
              p.command.toLowerCase().includes(q) ||
              String(p.pid).includes(q))
        );
      })
    : baseBoxes;

  const grouped = new Map<string, SandboxSummary[]>();
  for (const b of visibleBoxes) {
    const grp = b.options.group || 'Ungrouped';
    const arr = grouped.get(grp) ?? [];
    arr.push(b);
    grouped.set(grp, arr);
  }
  const groupNames = Array.from(grouped.keys()).sort((a, b) => {
    if (a === 'Ungrouped') return -1;
    if (b === 'Ungrouped') return 1;
    return a.localeCompare(b);
  });

  const openBoxMenu = (e: React.MouseEvent, box: SandboxSummary) => {
    e.preventDefault();
    e.stopPropagation();
    onSelectBox(box.id);
    setCtxMenu({
      x: Math.min(e.clientX, Math.max(16, window.innerWidth - 260)),
      y: Math.min(e.clientY, Math.max(16, window.innerHeight - 480)),
      kind: 'box',
      box,
    });
  };

  const openProcessMenu = (e: React.MouseEvent, box: SandboxSummary, proc: SandboxProcess) => {
    e.preventDefault();
    e.stopPropagation();
    onSelectProcess(proc);
    setCtxMenu({
      x: Math.min(e.clientX, window.innerWidth - 230),
      y: Math.min(e.clientY, window.innerHeight - 200),
      kind: 'process',
      box,
      process: proc,
    });
  };

  return (
    <div className="flex-1 min-h-0 overflow-auto bg-white dark:bg-[#14161A] relative">
      <table className="w-full text-left border-collapse">
        {/* Exact 5 SandMan columns: Name, PID, Status, Start Time, Command Line (+ compact action button) */}
        <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-[#1F222A] border-b border-slate-200 dark:border-[#2C303A] text-[11px] font-medium text-slate-600 dark:text-slate-300 select-none">
          <tr>
            <th className="py-1.5 px-3 w-[28%]">Name</th>
            <th className="py-1.5 px-3 w-[14%]">PID / Box Type</th>
            <th className="py-1.5 px-3 w-[18%]">Status</th>
            <th className="py-1.5 px-3 w-[14%]">Start Time / Size</th>
            <th className="py-1.5 px-3">Command Line / Policy</th>
            <th className="py-1.5 px-2 w-10 text-right"></th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100 dark:divide-[#1F232B] text-xs">
          {groupNames.map((group) => {
            const groupBoxes = grouped.get(group) ?? [];
            const isGroupCollapsed = Boolean(collapsedGroups[group]);

            return (
              <Fragment key={group}>
                {/* Group Row */}
                <tr
                  onClick={() => onToggleGroup(group)}
                  className="bg-slate-50/90 dark:bg-[#1A1D24] hover:bg-slate-100 dark:hover:bg-[#222630] cursor-pointer select-none"
                >
                  <td colSpan={6} className="py-1.5 px-3">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {isGroupCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <Folder className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                      <span>{group}</span>
                      <span className="font-mono tabular-nums text-slate-400">({groupBoxes.length})</span>
                    </div>
                  </td>
                </tr>

                {!isGroupCollapsed &&
                  groupBoxes.map((box) => {
                    const boxProcs = processes.filter((p) => p.boxId === box.id);
                    const boxFiles = files.filter((f) => f.boxId === box.id);
                    const childCount = treeDisplayMode === 'files' ? boxFiles.length : boxProcs.length;
                    const isExpanded = expandedBoxes[box.id] !== false;
                    const isSelected = selectedBoxId === box.id && selectedPid === null;

                    return (
                      <Fragment key={box.id}>
                        {/* Box Row with iconic 3D Sandboxie open-box SVG */}
                        <tr
                          onClick={() => onSelectBox(box.id)}
                          onDoubleClick={() => onOpenBoxOptions(box.id)}
                          onContextMenu={(e) => openBoxMenu(e, box)}
                          className={`cursor-pointer transition-colors group ${
                            isSelected
                              ? 'bg-zinc-200/80 dark:bg-[#2E333E] text-slate-900 dark:text-white'
                              : 'hover:bg-slate-50 dark:hover:bg-[#1B1F27]'
                          }`}
                        >
                          <td className="py-1.5 px-3">
                            <div className="flex items-center gap-1.5 pl-3">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleBoxExpand(box.id);
                                }}
                                className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400"
                                aria-label={`Toggle ${box.name} contents`}
                              >
                                {childCount > 0 ? (
                                  isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )
                                ) : (
                                  <span className="inline-block w-3.5" />
                                )}
                              </button>
                              <SandboxCubeIcon
                                color={box.options.borderColor}
                                disabled={!box.options.enabled}
                                className="w-4 h-4 shrink-0"
                              />
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {box.name}
                              </span>
                              {box.options.hidden && (
                                <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                                  (Hidden)
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-1.5 px-3 text-slate-600 dark:text-slate-300">
                            {PRESET_LABELS[box.options.preset]}
                          </td>

                          <td className="py-1.5 px-3">
                            {!box.options.enabled ? (
                              <span className="inline-flex items-center gap-1.5 text-slate-400">
                                <XCircle className="w-3.5 h-3.5" />
                                Disabled
                              </span>
                            ) : box.runningCount > 0 ? (
                              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                                <Play className="w-3 h-3" />
                                Active ({box.runningCount})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                                <CheckCircle2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                                Ready
                              </span>
                            )}
                          </td>

                          <td className="py-1.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {box.fileCount} files · {formatBytes(box.sizeBytes)}
                          </td>

                          <td className="py-1.5 px-3 text-slate-500 dark:text-slate-400">
                            <div className="flex items-center gap-2 truncate max-w-[340px]">
                              {!box.options.allowNetworkAccess ? (
                                <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                                  <Ban className="w-3 h-3 shrink-0" />
                                  Net Blocked
                                </span>
                              ) : (
                                <span>Net Allowed</span>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{box.options.dropAdminRights ? 'DropRights' : 'StdToken'}</span>
                              {box.options.usePrivacyMode && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>PrivacyMode</span>
                                </>
                              )}
                              {box.options.noSecurityIsolation && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>NoSecIso</span>
                                </>
                              )}
                              {box.options.excludeFromTerminateAll && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>ExclTermAll</span>
                                </>
                              )}
                              {box.options.disableForceRules && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>ForceOff</span>
                                </>
                              )}
                              {box.options.processLimit > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>max {box.options.processLimit}</span>
                                </>
                              )}
                              {box.options.networkRules.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{box.options.networkRules.length} net</span>
                                </>
                              )}
                              {box.snapshotCount > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{box.snapshotCount} snap</span>
                                </>
                              )}
                            </div>
                          </td>

                          <td className="py-1.5 px-2 text-right">
                            <button
                              type="button"
                              onClick={(e) => openBoxMenu(e, box)}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
                              title="Box Context Menu"
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>

                        {/* Process or File Rows nested under Box */}
                        {isExpanded &&
                          treeDisplayMode === 'programs' &&
                          boxProcs.map((proc) => {
                            const procSelected = selectedPid === proc.pid;
                            return (
                              <tr
                                key={proc.pid}
                                onClick={() => onSelectProcess(proc)}
                                onDoubleClick={() => onInspectProcessOutput(proc)}
                                onContextMenu={(e) => openProcessMenu(e, box, proc)}
                                className={`cursor-pointer transition-colors ${
                                  procSelected
                                    ? 'bg-zinc-200/80 dark:bg-[#323744] text-slate-900 dark:text-white'
                                    : 'bg-slate-50/40 dark:bg-[#111317] hover:bg-slate-100/70 dark:hover:bg-[#1B1F27]'
                                }`}
                              >
                                <td className="py-1.5 px-3">
                                  <div className="flex items-center gap-2 pl-10">
                                    <Terminal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span className="font-medium text-slate-800 dark:text-slate-200">
                                      {proc.imageName}
                                    </span>
                                  </div>
                                </td>

                                <td className="py-1.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                  {proc.pid}
                                </td>

                                <td className="py-1.5 px-3">
                                  {proc.status === 'running' ? (
                                    <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                                      <Play className="w-3 h-3" />
                                      Running · {proc.cpuPercent.toFixed(1)}%
                                    </span>
                                  ) : proc.status === 'suspended' ? (
                                    <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300 font-medium">
                                      <Pause className="w-3 h-3" />
                                      Suspended
                                    </span>
                                  ) : proc.status === 'terminated' ? (
                                    <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
                                      <Square className="w-3 h-3" />
                                      Terminated
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                                      <CheckCircle2 className="w-3 h-3" />
                                      Exited ({proc.exitCode ?? 0})
                                    </span>
                                  )}
                                </td>

                                <td className="py-1.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  {formatTime(proc.startedAt)}
                                  {proc.memoryKb > 0 ? ` · ${(proc.memoryKb / 1024).toFixed(1)} MB` : ''}
                                </td>

                                <td className="py-1.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[360px]">
                                  {proc.command}
                                </td>

                                <td className="py-1.5 px-2 text-right">
                                  <button
                                    type="button"
                                    onClick={(e) => openProcessMenu(e, box, proc)}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400"
                                    title="Process Context Menu"
                                  >
                                    <MoreHorizontal className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}

                        {isExpanded &&
                          treeDisplayMode === 'files' &&
                          boxFiles.map((file) => (
                            <tr
                              key={`${box.id}:${file.relativePath}`}
                              onClick={() => onSelectBox(box.id)}
                              className="bg-slate-50/40 dark:bg-[#111317] hover:bg-slate-100/70 dark:hover:bg-[#1B1F27] transition-colors"
                            >
                              <td className="py-1.5 px-3">
                                <div className="flex items-center gap-2 pl-10">
                                  <FileText className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                    {file.name}
                                  </span>
                                </div>
                              </td>
                              <td className="py-1.5 px-3 text-slate-500 dark:text-slate-400">
                                {file.recoveryEligible ? 'Recoverable' : 'Box Artifact'}
                              </td>
                              <td className="py-1.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                Redirected
                              </td>
                              <td className="py-1.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {formatBytes(file.sizeBytes)} · {formatTime(file.modifiedAt)}
                              </td>
                              <td className="py-1.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[360px]">
                                {file.relativePath}
                              </td>
                              <td className="py-1.5 px-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onRecoverFile(box.id, file.relativePath, false);
                                  }}
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-zinc-600 dark:text-zinc-300"
                                  title="Recover Copy to Host"
                                >
                                  <FolderUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteFile(box.id, file.relativePath);
                                  }}
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-red-500"
                                  title="Delete Sandboxed File"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                      </Fragment>
                    );
                  })}
              </Fragment>
            );
          })}
        </tbody>
      </table>

      {/* SandMan Context Menu */}
      {ctxMenu && (
        <div
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-64 max-h-[85vh] overflow-y-auto rounded border border-slate-200 dark:border-[#373C49] bg-white dark:bg-[#23262E] shadow-2xl py-1 text-xs"
        >
          {ctxMenu.kind === 'box' ? (
            <>
              <CtxBtn label={`Run Any Program in ${ctxMenu.box.name}...`} onClick={() => { setCtxMenu(null); onRunInBox(ctxMenu.box.id); }} />
              {showLauncherEntries && (
                <>
                  <CtxBtn label="Run Web Browser (Sandboxed)" onClick={() => { setCtxMenu(null); onRunProbe(ctxMenu.box.id, 'browser-session'); }} />
                  <CtxBtn label="Run Email Reader (Sandboxed)" onClick={() => { setCtxMenu(null); onRunProbe(ctxMenu.box.id, 'email-client'); }} />
                  <CtxBtn label="Run Command Shell (Sandboxed)" onClick={() => { setCtxMenu(null); onRunProbe(ctxMenu.box.id, 'shell-session'); }} />
                </>
              )}
              {ctxMenu.box.options.runCommands.map((rc) => (
                <CtxBtn
                  key={rc.id}
                  label={`Run: ${rc.label}`}
                  onClick={() => { setCtxMenu(null); onRunCommand(ctxMenu.box.id, rc.command); }}
                />
              ))}
              <CtxSep />
              <CtxBtn label="Probe: Write Download Artifact" onClick={() => { setCtxMenu(null); onRunProbe(ctxMenu.box.id, 'file-artifact'); }} />
              <CtxBtn label="Probe: Blocked ~/.ssh Read" onClick={() => { setCtxMenu(null); onRunProbe(ctxMenu.box.id, 'blocked-ssh'); }} />
              <CtxBtn label="Probe: Network Firewall Check" onClick={() => { setCtxMenu(null); onRunProbe(ctxMenu.box.id, 'network-check'); }} />
              <CtxBtn label="Probe: Virtual Registry Write" onClick={() => { setCtxMenu(null); onRunProbe(ctxMenu.box.id, 'registry-write'); }} />
              <CtxSep />
              <CtxBtn
                label="Terminate All Programs"
                disabled={ctxMenu.box.runningCount === 0}
                danger
                onClick={() => { setCtxMenu(null); onTerminateBox(ctxMenu.box.id); }}
              />
              <CtxBtn label="Explore Box Contents" onClick={() => { setCtxMenu(null); onExploreBox(ctxMenu.box.id); }} />
              <CtxBtn label="Open Box Directory" onClick={() => { setCtxMenu(null); onOpenBoxDir(ctxMenu.box); }} />
              <CtxBtn label="Quick Recovery..." onClick={() => { setCtxMenu(null); onRecoverBox(ctxMenu.box.id); }} />
              <CtxBtn label="Snapshot Manager..." onClick={() => { setCtxMenu(null); onSnapshotsBox(ctxMenu.box.id); }} />
              <CtxBtn label="Empty Box Contents" onClick={() => { setCtxMenu(null); onEmptyBox(ctxMenu.box.id); }} />
              <CtxSep />
              <CtxBtn
                label="Rename Sandbox..."
                disabled={ctxMenu.box.id === 'DefaultBox'}
                onClick={() => { setCtxMenu(null); onRenameBox(ctxMenu.box.id); }}
              />
              <CtxBtn label="Duplicate Sandbox..." onClick={() => { setCtxMenu(null); onDuplicateBox(ctxMenu.box.id); }} />
              <CtxBtn label="Create Shortcut..." onClick={() => { setCtxMenu(null); onCreateShortcut(ctxMenu.box.id); }} />
              <CtxBtn label="Export Box Archive..." onClick={() => { setCtxMenu(null); onExportBox(ctxMenu.box.id); }} />
              <CtxBtn
                label={ctxMenu.box.options.enabled ? 'Disable Sandbox' : 'Enable Sandbox'}
                onClick={() => { setCtxMenu(null); onToggleBoxEnabled(ctxMenu.box); }}
              />
              <CtxBtn
                label={ctxMenu.box.options.hidden ? 'Reveal Sandbox' : 'Hide Sandbox'}
                onClick={() => { setCtxMenu(null); onToggleBoxHidden(ctxMenu.box); }}
              />
              <CtxBtn
                label={ctxMenu.box.options.disableForceRules ? 'Enable Force Rules' : 'Disable Force Rules'}
                onClick={() => { setCtxMenu(null); onToggleDisableForceRules(ctxMenu.box); }}
              />
              <CtxBtn label="Sandbox Options..." onClick={() => { setCtxMenu(null); onOpenBoxOptions(ctxMenu.box.id); }} />
              {ctxMenu.box.id !== 'DefaultBox' && (
                <>
                  <CtxSep />
                  <CtxBtn label="Remove Sandbox" danger onClick={() => { setCtxMenu(null); onDeleteBox(ctxMenu.box.id); }} />
                </>
              )}
            </>
          ) : (
            ctxMenu.process && (
              <>
                <CtxBtn label="Inspect Output (stdout/stderr)" onClick={() => { setCtxMenu(null); onInspectProcessOutput(ctxMenu.process!); }} />
                <CtxBtn label="Filter Diagnostics to PID" onClick={() => { setCtxMenu(null); onFilterLogsToPid(ctxMenu.process!); }} />
                <CtxSep />
                {ctxMenu.process.status === 'suspended' ? (
                  <CtxBtn
                    label="Resume Process"
                    onClick={() => { setCtxMenu(null); onResumeProcess(ctxMenu.process!.pid); }}
                  />
                ) : (
                  <CtxBtn
                    label="Suspend Process"
                    disabled={ctxMenu.process.status !== 'running'}
                    onClick={() => { setCtxMenu(null); onSuspendProcess(ctxMenu.process!.pid); }}
                  />
                )}
                <CtxBtn
                  label="Terminate Process"
                  disabled={ctxMenu.process.status !== 'running' && ctxMenu.process.status !== 'suspended'}
                  danger
                  onClick={() => { setCtxMenu(null); onTerminateProcess(ctxMenu.process!.pid); }}
                />
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}

function CtxBtn({
  label,
  disabled,
  danger,
  onClick,
}: {
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`w-full px-3 py-1.5 text-left transition-colors disabled:opacity-40 disabled:pointer-events-none ${
        danger
          ? 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2E333E]'
      }`}
    >
      {label}
    </button>
  );
}

function CtxSep() {
  return <div className="my-1 border-t border-slate-200 dark:border-[#323642]" />;
}
