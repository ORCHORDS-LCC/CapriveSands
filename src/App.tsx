import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from './api';
import { desktopBridge, quitApp, revealInFileManager } from './desktop';
import { acceleratorMatches, formatAccelerator } from './shortcuts';
import { ActionToolbar } from './components/ActionToolbar';
import { BottomDock } from './components/BottomDock';
import { BoxOptionsModal } from './components/BoxOptionsModal';
import { GlobalSettingsModal, type GlobalSettingsTab } from './components/GlobalSettingsModal';
import {
  AboutModal,
  ConfirmModal,
  CreateShortcutModal,
  DiagnosticBundleModal,
  DuplicateBoxModal,
  ImportBoxModal,
  NewBoxModal,
  ProcessOutputModal,
  RenameBoxModal,
  RunProgramModal,
  ServiceStatusModal,
  SnapshotModal,
} from './components/Modals';
import { MenuBar } from './components/MenuBar';
import { SandboxTreeTable } from './components/SandboxTreeTable';
import {
  formatBytes,
  type ApiLogEntry,
  type BoxOptions,
  type BoxPreset,
  type CompatibilityTemplateInfo,
  type DockTab,
  type GlobalSettings,
  type HostPlatformInfo,
  type IsolationRuleKind,
  type RecoveryRecord,
  type SandboxFileEntry,
  type SandboxProcess,
  type SandboxSummary,
  type SbieMessage,
  type SnapshotInfo,
  type TraceEvent,
} from './types';

export default function App() {
  const [boxes, setBoxes] = useState<SandboxSummary[]>([]);
  const [processes, setProcesses] = useState<SandboxProcess[]>([]);
  const [allFiles, setAllFiles] = useState<SandboxFileEntry[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotInfo[]>([]);
  const [traces, setTraces] = useState<TraceEvent[]>([]);
  const [sbieMessages, setSbieMessages] = useState<SbieMessage[]>([]);
  const [recoveryHistory, setRecoveryHistory] = useState<RecoveryRecord[]>([]);
  const [apiLogs, setApiLogs] = useState<ApiLogEntry[]>([]);

  const [platformInfo, setPlatformInfo] = useState<HostPlatformInfo | null>(null);
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings | null>(null);
  const [compatibilityTemplates, setCompatibilityTemplates] = useState<CompatibilityTemplateInfo[]>([]);

  const [selectedBoxId, setSelectedBoxId] = useState<string>('DefaultBox');
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [expandedBoxes, setExpandedBoxes] = useState<Record<string, boolean>>({});
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dockTab, setDockTab] = useState<DockTab>('messages');
  const [dockHeight, setDockHeight] = useState<number>(270);
  const [pidFilter, setPidFilter] = useState<number | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [viewMode, setViewMode] = useState<'advanced' | 'simple'>('advanced');
  const [treeDisplayMode, setTreeDisplayMode] = useState<'programs' | 'files'>('programs');
  const [showToolbar, setShowToolbar] = useState(true);
  const [showStatusBar, setShowStatusBar] = useState(true);
  const [showHiddenBoxes, setShowHiddenBoxes] = useState(false);

  const [newBoxOpen, setNewBoxOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [shortcutOpen, setShortcutOpen] = useState(false);
  const [runOpen, setRunOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [globalOpen, setGlobalOpen] = useState(false);
  const [globalTab, setGlobalTab] = useState<GlobalSettingsTab>('general');
  const [serviceOpen, setServiceOpen] = useState(false);
  const [diagnosticOpen, setDiagnosticOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [confirmTermOpen, setConfirmTermOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [inspectedProc, setInspectedProc] = useState<SandboxProcess | null>(null);

  const [notice, setNotice] = useState<{ msg: string; kind: 'ok' | 'err' } | null>(null);

  const notify = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setNotice({ msg, kind });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  const refreshAll = useCallback(async () => {
    const [sysRes, boxRes, procRes, fileRes, logRes] = await Promise.all([
      api.getSystem(),
      api.listBoxes(),
      api.listProcesses(),
      api.listAllFiles(),
      api.getLogsBundle(),
    ]);
    setPlatformInfo(sysRes.platform);
    setGlobalSettings(sysRes.globalSettings);
    setCompatibilityTemplates(sysRes.compatibilityTemplates ?? []);
    setTheme(sysRes.globalSettings.theme);
    setViewMode(sysRes.globalSettings.viewMode);
    setBoxes(boxRes.boxes);
    setProcesses(procRes.processes);
    setAllFiles(fileRes.files);
    setTraces(logRes.traces);
    setSbieMessages(logRes.sbieMessages);
    setRecoveryHistory(logRes.recoveryHistory);
    setApiLogs(logRes.apiLogs);
    return boxRes.boxes;
  }, []);

  const refreshSnapshots = useCallback(async (boxId: string) => {
    if (!boxId) return;
    const res = await api.listSnapshots(boxId);
    setSnapshots(res.snapshots);
  }, []);

  useEffect(() => {
    refreshAll()
      .then((loaded) => {
        const target = loaded.find((b) => b.id === selectedBoxId)?.id ?? loaded[0]?.id ?? '';
        if (target) {
          setSelectedBoxId(target);
          refreshSnapshots(target).catch(() => {});
        }
      })
      .catch((err) => notify((err as Error).message, 'err'));
  }, []);

  useEffect(() => {
    if (selectedBoxId) {
      refreshSnapshots(selectedBoxId).catch(() => {});
    }
  }, [selectedBoxId, refreshSnapshots]);

  const hasRunning =
    processes.some((p) => p.status === 'running' || p.status === 'suspended') ||
    boxes.some((b) => b.runningCount > 0);
  useEffect(() => {
    // The console is the app's whole window, so it watches the engine: often
    // while something runs, and slowly always. Without the slow beat a
    // program that started outside the console - an AutoExec, a launcher
    // script, another client of the API - stayed invisible until F5.
    const timer = setInterval(() => {
      refreshAll().catch(() => {});
    }, hasRunning ? 1500 : 5000);
    return () => clearInterval(timer);
  }, [hasRunning, refreshAll]);

  const selectedBox = boxes.find((b) => b.id === selectedBoxId) ?? boxes[0] ?? null;
  const totalRunning = boxes.reduce((acc, b) => acc + b.runningCount, 0);
  const totalBytes = boxes.reduce((acc, b) => acc + b.sizeBytes, 0);

  const startSplitterDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = dockHeight;
    const onMove = (moveEv: MouseEvent) => {
      const delta = startY - moveEv.clientY;
      setDockHeight(Math.max(140, Math.min(520, startHeight + delta)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleToggleTheme = async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    await api.updateGlobalSettings({ theme: next }).catch(() => {});
  };

  const handleToggleViewMode = async () => {
    const next = viewMode === 'advanced' ? 'simple' : 'advanced';
    setViewMode(next);
    await api.updateGlobalSettings({ viewMode: next }).catch(() => {});
  };

  const handleCreateBox = async (payload: {
    name: string;
    preset: BoxPreset;
    group: string;
    copyFromBoxId?: string;
  }) => {
    const res = await api.createBox(payload);
    await refreshAll();
    setSelectedBoxId(res.box.id);
    notify(`Created sandbox "${res.box.name}".`);
  };

  const handleDuplicateBox = async (sourceId: string, newName: string) => {
    const res = await api.duplicateBox(sourceId, newName);
    await refreshAll();
    setSelectedBoxId(res.box.id);
    notify(`Duplicated "${sourceId}" -> "${res.box.name}".`);
  };

  const handleRenameBox = async (boxId: string, newName: string) => {
    const res = await api.renameBox(boxId, newName);
    await refreshAll();
    setSelectedBoxId(res.box.id);
    notify(`Renamed sandbox "${boxId}" -> "${res.box.name}".`);
  };

  const handleOpenBoxDir = async (box: SandboxSummary) => {
    setSelectedBoxId(box.id);
    setViewMode('advanced');
    setDockTab('explorer');
    const dir = platformInfo?.workspaceRoot
      ? `${platformInfo.workspaceRoot}/boxes/${box.name}`
      : `.sandboxman/boxes/${box.name}`;
    // The desktop shell opens the folder; the web build can only say where it is.
    const opened = await revealInFileManager(dir);
    if (opened) {
      notify(`Opened ${dir}.`);
    } else if (desktopBridge()) {
      notify(`The desktop shell would not open ${dir}.`);
    } else {
      notify(`Box directory: ${dir}`);
    }
  };

  const handleResetConfig = async () => {
    await api.resetConfig();
    const loaded = await refreshAll();
    if (!loaded.some((b) => b.id === selectedBoxId)) {
      setSelectedBoxId(loaded[0]?.id ?? 'DefaultBox');
    }
    notify('Reset Sandboxie.ini & global settings to defaults.');
  };

  const handleReloadIni = async () => {
    try {
      const res = await api.reloadIni();
      await refreshAll();
      notify(`Reloaded Sandboxie.ini from disk (${res.boxesUpdated} boxes synchronized).`);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleRunInBox = async (boxId: string, command: string) => {
    const res = await api.runInBox(boxId, command);
    setExpandedBoxes((prev) => ({ ...prev, [boxId]: true }));
    await refreshAll();
    notify(`Started PID ${res.process.pid} inside ${boxId}.`);
  };

  const handleRunProbe = async (
    boxId: string,
    probe:
      | 'file-artifact'
      | 'blocked-ssh'
      | 'network-check'
      | 'registry-write'
      | 'browser-session'
      | 'email-client'
      | 'shell-session'
  ) => {
    const res = await api.runProbe(boxId, probe);
    setExpandedBoxes((prev) => ({ ...prev, [boxId]: true }));
    await refreshAll();
    notify(`Executed ${probe} probe (PID ${res.process.pid}) in ${boxId}.`);
  };

  const handleSuspendProcess = async (pid: number) => {
    try {
      await api.suspendProcess(pid);
      await refreshAll();
      notify(`Suspended process ${pid}.`);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleResumeProcess = async (pid: number) => {
    try {
      await api.resumeProcess(pid);
      await refreshAll();
      notify(`Resumed process ${pid}.`);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleTerminateProcess = async (pid: number) => {
    await api.terminateProcess(pid);
    await refreshAll();
    notify(`Terminated process ${pid}.`);
  };

  const handleTerminateBox = async (boxId: string) => {
    const res = await api.terminateBox(boxId);
    await refreshAll();
    notify(`Terminated ${res.terminatedCount} process(es) in ${boxId}.`);
  };

  const executeTerminateAll = useCallback(async () => {
    const res = await api.terminateAll();
    await refreshAll();
    notify(`Terminated ${res.terminatedCount} running process(es).`);
  }, [refreshAll, notify]);

  const handleTerminateAll = useCallback(() => {
    if (globalSettings?.confirmTerminateAll && totalRunning > 0) {
      setConfirmTermOpen(true);
      return;
    }
    executeTerminateAll().catch((err) => notify((err as Error).message, 'err'));
  }, [globalSettings?.confirmTerminateAll, totalRunning, executeTerminateAll, notify]);

  // The terminate-all hotkey is a setting: the desktop shell takes it as a
  // global shortcut, and the console takes the same keys here.
  const terminateAccelerator = globalSettings?.hotkeyTerminateAll ?? 'Ctrl+Shift+X';

  // The desktop shell can end the app; the web build cannot.
  const canQuit = desktopBridge() !== undefined;

  const handleQuit = () => {
    void quitApp();
  };

  // SandMan global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === 'F5') {
        e.preventDefault();
        refreshAll().then(() => notify('Reloaded sandboxes and Sandboxie.ini.')).catch(() => {});
        return;
      }
      // The desktop shell has no screen menu bar of its own, so the console
      // takes the quit key. The web build keeps the browser's own.
      if (canQuit && mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        handleQuit();
        return;
      }
      if (isInput) return;

      if (mod && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setNewBoxOpen(true);
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setRunOpen(true);
      } else if (acceleratorMatches(e, terminateAccelerator)) {
        e.preventDefault();
        handleTerminateAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [refreshAll, notify, handleTerminateAll, terminateAccelerator, canQuit]);

  const handleEmptyBox = async (boxId: string) => {
    try {
      await api.emptyBox(boxId);
      await refreshAll();
      notify(`Emptied sandbox "${boxId}".`);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleEmptyIdle = async () => {
    const res = await api.emptyAllIdleBoxes();
    await refreshAll();
    notify(`Emptied ${res.emptiedCount} idle sandbox(es).`);
  };

  const handleDeleteBox = async (boxId: string) => {
    try {
      await api.deleteBox(boxId);
      const loaded = await refreshAll();
      setSelectedBoxId(loaded[0]?.id ?? '');
      notify(`Removed sandbox "${boxId}".`);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleToggleBoxEnabled = async (box: SandboxSummary) => {
    await api.updateBoxOptions(box.id, { enabled: !box.options.enabled });
    await refreshAll();
    notify(`${box.name} ${box.options.enabled ? 'disabled' : 'enabled'}.`);
  };

  const handleToggleBoxHidden = async (box: SandboxSummary) => {
    const nextHidden = !box.options.hidden;
    await api.updateBoxOptions(box.id, { hidden: nextHidden });
    if (nextHidden && !showHiddenBoxes) {
      setShowHiddenBoxes(false);
    }
    await refreshAll();
    notify(
      nextHidden
        ? `Marked "${box.name}" as hidden (BoxHidden=y). Toggle View -> Show Hidden Sandboxes to view it.`
        : `Revealed sandbox "${box.name}".`
    );
  };

  const handleToggleDisableForceRules = async (box: SandboxSummary) => {
    const next = !box.options.disableForceRules;
    await api.updateBoxOptions(box.id, { disableForceRules: next });
    await refreshAll();
    notify(
      next
        ? `Disabled automatic force rules for "${box.name}" (DisableForceRules=y).`
        : `Re-enabled force rules for "${box.name}".`
    );
  };

  const handleToggleEditAdminOnly = async () => {
    const next = !(globalSettings?.editAdminOnly ?? false);
    const updated = await api.updateGlobalSettings({ editAdminOnly: next });
    setGlobalSettings(updated);
    notify(next ? 'Locked configuration to Administrators (EditAdminOnly=y).' : 'Unlocked EditAdminOnly protection.');
  };

  const handleToggleDisableForced = async () => {
    const next = !(globalSettings?.disableForcedPrograms ?? false);
    const updated = await api.updateGlobalSettings({ disableForcedPrograms: next });
    setGlobalSettings(updated);
    notify(next ? 'Paused forcing programs globally (DisableForcedPrograms=y).' : 'Resumed forcing programs globally.');
  };

  const handleExportBox = async (boxId: string) => {
    try {
      const bundle = await api.exportBox(boxId);
      const jsonText = JSON.stringify(bundle, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${bundle.boxName}.caprivesands-box.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Exported sandbox "${bundle.boxName}" archive (${bundle.files.length} file(s)).`);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleSaveBoxOptions = async (boxId: string, patch: Partial<BoxOptions>) => {
    await api.updateBoxOptions(boxId, patch);
    await refreshAll();
    notify(`Saved Sandbox Options for ${boxId} and updated Sandboxie.ini.`);
  };

  const handleRecoverFile = async (boxId: string, relativePath: string, deleteOriginal: boolean) => {
    try {
      const res = await api.recoverFile(boxId, relativePath, deleteOriginal);
      await refreshAll();
      notify(`Recovered file to ${res.recoveredTo}`);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleDeleteFile = async (boxId: string, relativePath: string) => {
    await api.deleteFile(boxId, relativePath);
    await refreshAll();
    notify('Deleted sandboxed file.');
  };

  const handleAddRuleFromMonitor = async (
    boxId: string,
    kind: IsolationRuleKind,
    targetPath: string
  ) => {
    const box = boxes.find((b) => b.id === boxId);
    if (!box) return;
    const nextRules = [
      ...box.options.rules,
      {
        id: `rule_${Date.now().toString(36)}`,
        kind,
        path: targetPath,
        note: 'Added from Resource Monitor',
      },
    ];
    await api.updateBoxOptions(boxId, { rules: nextRules });
    await refreshAll();
    notify(`Added ${kind}=${targetPath} to [${box.name}].`);
  };

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#F3F4F6] dark:bg-[#191B20] text-slate-900 dark:text-[#E5E7EB]">
      <MenuBar
        viewMode={viewMode}
        treeDisplayMode={treeDisplayMode}
        theme={theme}
        showToolbar={showToolbar}
        showStatusBar={showStatusBar}
        showHiddenBoxes={showHiddenBoxes}
        editAdminOnly={globalSettings?.editAdminOnly ?? false}
        disableForcedPrograms={globalSettings?.disableForcedPrograms ?? false}
        terminateHotkey={formatAccelerator(terminateAccelerator)}
        canRunInSelected={Boolean(selectedBox && selectedBox.options.enabled)}
        canQuit={canQuit}
        selectedBoxName={selectedBox?.name ?? 'DefaultBox'}
        onNewBox={() => setNewBoxOpen(true)}
        onDuplicateBox={() => setDuplicateOpen(true)}
        onRenameSelectedBox={() => setRenameOpen(true)}
        onCreateShortcut={() => setShortcutOpen(true)}
        onExportBox={() => selectedBox && handleExportBox(selectedBox.id)}
        onImportBox={() => setImportOpen(true)}
        onRunProgram={() => setRunOpen(true)}
        onTerminateAll={handleTerminateAll}
        onEmptyIdleBoxes={handleEmptyIdle}
        onDeleteSelectedBox={() => selectedBox && handleDeleteBox(selectedBox.id)}
        onReload={() => {
          refreshAll().then(() => notify('Reloaded sandboxes and Sandboxie.ini.'));
        }}
        onReloadIni={handleReloadIni}
        onToggleViewMode={handleToggleViewMode}
        onToggleTreeDisplayMode={() =>
          setTreeDisplayMode((m) => (m === 'programs' ? 'files' : 'programs'))
        }
        onToggleToolbar={() => setShowToolbar((v) => !v)}
        onToggleStatusBar={() => setShowStatusBar((v) => !v)}
        onToggleShowHiddenBoxes={() => setShowHiddenBoxes((v) => !v)}
        onToggleEditAdminOnly={() => {
          handleToggleEditAdminOnly().catch((err) => notify((err as Error).message, 'err'));
        }}
        onToggleDisableForced={() => {
          handleToggleDisableForced().catch((err) => notify((err as Error).message, 'err'));
        }}
        onExpandAll={() => {
          const all: Record<string, boolean> = {};
          boxes.forEach((b) => { all[b.id] = true; });
          setExpandedBoxes(all);
          setCollapsedGroups({});
        }}
        onCollapseAll={() => {
          const none: Record<string, boolean> = {};
          boxes.forEach((b) => { none[b.id] = false; });
          setExpandedBoxes(none);
        }}
        onToggleTheme={handleToggleTheme}
        onOpenBoxOptions={() => setOptionsOpen(true)}
        onOpenSnapshots={() => setSnapshotsOpen(true)}
        onOpenRecovery={() => {
          setViewMode('advanced');
          setDockTab('recovery');
        }}
        onOpenResourceMonitor={() => {
          setViewMode('advanced');
          setDockTab('resource');
        }}
        onOpenServiceStatus={() => setServiceOpen(true)}
        onOpenDiagnosticBundle={() => setDiagnosticOpen(true)}
        onResetConfig={() => setConfirmResetOpen(true)}
        onOpenGlobalSettings={(tab = 'general') => {
          setGlobalTab(tab);
          setGlobalOpen(true);
        }}
        onClearLogs={async () => {
          await api.clearLogs('all');
          await refreshAll();
          notify('Cleared diagnostic logs.');
        }}
        onOpenAbout={() => setAboutOpen(true)}
        onQuit={handleQuit}
      />

      {showToolbar && (
        <ActionToolbar
          selectedBox={selectedBox}
          totalRunning={totalRunning}
          viewMode={viewMode}
          treeDisplayMode={treeDisplayMode}
          theme={theme}
          searchQuery={searchQuery}
          onChangeSearchQuery={setSearchQuery}
          onNewBox={() => setNewBoxOpen(true)}
          onDuplicateBox={() => setDuplicateOpen(true)}
          onTerminateAll={handleTerminateAll}
          onEmptyBox={() => selectedBox && handleEmptyBox(selectedBox.id)}
          onOpenOptions={() => setOptionsOpen(true)}
          onOpenSnapshots={() => setSnapshotsOpen(true)}
          onOpenRecovery={() => {
            setViewMode('advanced');
            setDockTab('recovery');
          }}
          onOpenGlobalSettings={() => {
            setGlobalTab('general');
            setGlobalOpen(true);
          }}
          onOpenIni={() => {
            setGlobalTab('advanced');
            setGlobalOpen(true);
          }}
          onToggleViewMode={handleToggleViewMode}
          onToggleTreeDisplayMode={() =>
            setTreeDisplayMode((m) => (m === 'programs' ? 'files' : 'programs'))
          }
          onToggleTheme={handleToggleTheme}
        />
      )}

      {notice && (
        <div
          className={`px-4 py-1.5 text-xs border-b flex items-center justify-between gap-4 shrink-0 ${
            notice.kind === 'err'
              ? 'bg-red-50 dark:bg-red-950/60 border-red-300 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          <span>{notice.msg}</span>
          <button type="button" onClick={() => setNotice(null)} className="p-0.5 opacity-75 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main SandMan Tree Table */}
      <SandboxTreeTable
        boxes={boxes}
        processes={processes}
        files={allFiles}
        treeDisplayMode={treeDisplayMode}
        showHiddenBoxes={showHiddenBoxes}
        searchQuery={searchQuery}
        selectedBoxId={selectedBox?.id ?? ''}
        selectedPid={selectedPid}
        expandedBoxes={expandedBoxes}
        collapsedGroups={collapsedGroups}
        onToggleGroup={(grp) =>
          setCollapsedGroups((prev) => ({ ...prev, [grp]: !prev[grp] }))
        }
        onToggleBoxExpand={(id) =>
          setExpandedBoxes((prev) => ({ ...prev, [id]: prev[id] === false }))
        }
        onSelectBox={(id) => {
          setSelectedBoxId(id);
          setSelectedPid(null);
        }}
        onSelectProcess={(proc) => {
          setSelectedBoxId(proc.boxId);
          setSelectedPid(proc.pid);
        }}
        onRunInBox={(id) => {
          setSelectedBoxId(id);
          setRunOpen(true);
        }}
        onRunCommand={(id, cmd) => {
          handleRunInBox(id, cmd).catch((err) => notify((err as Error).message, 'err'));
        }}
        onRunProbe={handleRunProbe}
        onTerminateBox={handleTerminateBox}
        onSuspendProcess={handleSuspendProcess}
        onResumeProcess={handleResumeProcess}
        onTerminateProcess={handleTerminateProcess}
        onExploreBox={(id) => {
          setSelectedBoxId(id);
          setViewMode('advanced');
          setDockTab('explorer');
        }}
        onOpenBoxDir={handleOpenBoxDir}
        onRecoverBox={(id) => {
          setSelectedBoxId(id);
          setViewMode('advanced');
          setDockTab('recovery');
        }}
        onRecoverFile={(id, rel, delOrig) => {
          handleRecoverFile(id, rel, delOrig).catch((err) => notify((err as Error).message, 'err'));
        }}
        onDeleteFile={(id, rel) => {
          handleDeleteFile(id, rel).catch((err) => notify((err as Error).message, 'err'));
        }}
        onSnapshotsBox={(id) => {
          setSelectedBoxId(id);
          setSnapshotsOpen(true);
        }}
        onEmptyBox={handleEmptyBox}
        onRenameBox={(id) => {
          setSelectedBoxId(id);
          setRenameOpen(true);
        }}
        onDuplicateBox={(id) => {
          setSelectedBoxId(id);
          setDuplicateOpen(true);
        }}
        onCreateShortcut={(id) => {
          setSelectedBoxId(id);
          setShortcutOpen(true);
        }}
        onExportBox={handleExportBox}
        onToggleBoxEnabled={handleToggleBoxEnabled}
        onToggleBoxHidden={handleToggleBoxHidden}
        showLauncherEntries={globalSettings?.explorerContextMenu ?? true}
        onToggleDisableForceRules={handleToggleDisableForceRules}
        onOpenBoxOptions={(id) => {
          setSelectedBoxId(id);
          setOptionsOpen(true);
        }}
        onDeleteBox={handleDeleteBox}
        onInspectProcessOutput={(proc) => setInspectedProc(proc)}
        onFilterLogsToPid={(proc) => {
          setPidFilter(proc.pid);
          setViewMode('advanced');
          setDockTab('resource');
        }}
      />

      {/* Draggable Splitter + Bottom Dock (Advanced View) */}
      {viewMode === 'advanced' && (
        <>
          <div
            onMouseDown={startSplitterDrag}
            title="Drag to resize diagnostic panel"
            className="h-1.5 shrink-0 cursor-row-resize bg-slate-200 dark:bg-[#23262E] hover:bg-zinc-400/70 dark:hover:bg-zinc-500/70 transition-colors"
          />
          <BottomDock
            activeTab={dockTab}
            heightPx={dockHeight}
            onChangeTab={setDockTab}
            selectedBox={selectedBox}
            allFiles={allFiles}
            traces={traces}
            sbieMessages={sbieMessages}
            recoveryHistory={recoveryHistory}
            apiLogs={apiLogs}
            pidFilter={pidFilter}
            onClearPidFilter={() => setPidFilter(null)}
            onRefresh={() => refreshAll()}
            onClearLogs={async (kind) => {
              await api.clearLogs(kind);
              await refreshAll();
            }}
            onRecoverFile={handleRecoverFile}
            onDeleteFile={handleDeleteFile}
            onAddRuleFromMonitor={handleAddRuleFromMonitor}
            onRunProbe={handleRunProbe}
          />
        </>
      )}

      {/* SandMan Status Bar */}
      {showStatusBar && (
        <footer className="h-6 px-3 border-t border-slate-200 dark:border-[#2C303A] bg-slate-100 dark:bg-[#1E2128] flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 shrink-0 select-none">
          <div className="truncate">
            {platformInfo?.isolationCapabilities.activeEngine ?? 'Loading isolation engine...'}
          </div>
          <div className="flex items-center gap-3 font-mono tabular-nums whitespace-nowrap shrink-0">
            <span>Sandboxes: {boxes.length}</span>
            <span aria-hidden="true">·</span>
            <span>Active Processes: {totalRunning}</span>
            <span aria-hidden="true">·</span>
            <span>Storage: {formatBytes(totalBytes)}</span>
            <span aria-hidden="true">·</span>
            <span>{viewMode === 'advanced' ? 'Advanced View' : 'Simple View'}</span>
          </div>
        </footer>
      )}

      {/* Modal Dialogs */}
      <NewBoxModal
        open={newBoxOpen}
        boxes={boxes}
        onClose={() => setNewBoxOpen(false)}
        onCreate={handleCreateBox}
      />

      <DuplicateBoxModal
        open={duplicateOpen}
        sourceBox={selectedBox}
        onClose={() => setDuplicateOpen(false)}
        onDuplicate={handleDuplicateBox}
      />

      <RunProgramModal
        open={runOpen}
        boxes={boxes}
        selectedBoxId={selectedBox?.id ?? ''}
        onClose={() => setRunOpen(false)}
        onRun={handleRunInBox}
        onProbe={handleRunProbe}
      />

      {selectedBox && (
        <BoxOptionsModal
          key={`${selectedBox.id}-${selectedBox.updatedAt}-${optionsOpen ? 'open' : 'closed'}`}
          open={optionsOpen}
          box={selectedBox}
          onClose={() => setOptionsOpen(false)}
          onSave={handleSaveBoxOptions}
        />
      )}

      <SnapshotModal
        open={snapshotsOpen}
        box={selectedBox}
        snapshots={snapshots}
        onClose={() => setSnapshotsOpen(false)}
        onCreate={async (boxId, name, desc) => {
          const res = await api.createSnapshot(boxId, name, desc);
          await refreshAll();
          await refreshSnapshots(boxId);
          notify(`Captured snapshot "${res.snapshot.name}".`);
        }}
        onRename={async (boxId, snapId, newName) => {
          const res = await api.renameSnapshot(boxId, snapId, newName);
          await refreshAll();
          await refreshSnapshots(boxId);
          notify(`Renamed snapshot to "${res.snapshot.name}".`);
        }}
        onRestore={async (boxId, snapId) => {
          const res = await api.restoreSnapshot(boxId, snapId);
          await refreshAll();
          await refreshSnapshots(boxId);
          notify(`Restored ${boxId} to "${res.snapshot.name}".`);
        }}
        onDelete={async (boxId, snapId) => {
          await api.deleteSnapshot(boxId, snapId);
          await refreshAll();
          await refreshSnapshots(boxId);
          notify('Snapshot deleted.');
        }}
      />

      <GlobalSettingsModal
        open={globalOpen}
        initialTab={globalTab}
        platform={platformInfo}
        settings={globalSettings}
        templates={compatibilityTemplates}
        boxes={boxes}
        selectedBox={selectedBox}
        onClose={() => setGlobalOpen(false)}
        onSaveSettings={async (patch) => {
          const updated = await api.updateGlobalSettings(patch);
          setGlobalSettings(updated);
          notify('Global settings saved.');
        }}
        onIniApplied={async () => {
          await refreshAll();
        }}
        onNotify={notify}
      />

      <ProcessOutputModal
        proc={inspectedProc}
        onClose={() => setInspectedProc(null)}
      />

      <ConfirmModal
        open={confirmTermOpen}
        title="Terminate All Running Programs?"
        message={`This will terminate all ${totalRunning} running sandboxed process(es) across every active sandbox.`}
        confirmLabel="Terminate All"
        onConfirm={executeTerminateAll}
        onCancel={() => setConfirmTermOpen(false)}
      />

      <ConfirmModal
        open={confirmResetOpen}
        title="Reset Sandboxie.ini to Defaults?"
        message="This will restore global settings and DefaultBox rules to clean defaults while preserving other boxes."
        confirmLabel="Reset Defaults"
        onConfirm={handleResetConfig}
        onCancel={() => setConfirmResetOpen(false)}
      />

      <RenameBoxModal
        open={renameOpen}
        box={selectedBox}
        onClose={() => setRenameOpen(false)}
        onRename={handleRenameBox}
      />

      <CreateShortcutModal
        open={shortcutOpen}
        box={selectedBox}
        defaultOs={
          platformInfo?.platform === 'darwin'
            ? 'darwin'
            : platformInfo?.platform === 'win32'
            ? 'win32'
            : 'linux'
        }
        onClose={() => setShortcutOpen(false)}
        onNotify={notify}
      />

      <ServiceStatusModal
        open={serviceOpen}
        platform={platformInfo}
        onClose={() => setServiceOpen(false)}
        onVerified={(msg) => notify(msg)}
      />

      <DiagnosticBundleModal
        open={diagnosticOpen}
        onClose={() => setDiagnosticOpen(false)}
        onNotify={notify}
      />

      <ImportBoxModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={async (importedBox) => {
          await refreshAll();
          setSelectedBoxId(importedBox.id);
          notify(`Imported sandbox "${importedBox.name}".`);
        }}
      />

      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}
