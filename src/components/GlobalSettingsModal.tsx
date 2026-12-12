import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Laptop,
  Layers,
  Monitor,
  Plus,
  RefreshCw,
  Save,
  Sliders,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import { useDesktopInfo } from '../desktop';
import { useEscapeToClose } from '../useEscapeToClose';
import type {
  CompatibilityTemplateInfo,
  GlobalSettings,
  HostPlatformInfo,
  SandboxSummary,
} from '../types';

export type GlobalSettingsTab = 'general' | 'ui' | 'shell' | 'compat' | 'advanced';

interface GlobalSettingsModalProps {
  open: boolean;
  initialTab: GlobalSettingsTab;
  platform: HostPlatformInfo | null;
  settings: GlobalSettings | null;
  templates: CompatibilityTemplateInfo[];
  boxes: SandboxSummary[];
  selectedBox: SandboxSummary | null;
  onClose: () => void;
  onSaveSettings: (patch: Partial<GlobalSettings>) => Promise<void>;
  onIniApplied: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

const TABS: Array<{ id: GlobalSettingsTab; label: string; icon: typeof Sliders }> = [
  { id: 'general', label: 'General', icon: Sliders },
  { id: 'ui', label: 'User Interface', icon: Monitor },
  { id: 'shell', label: 'Shell Integration', icon: Layers },
  { id: 'compat', label: 'Software Compatibility', icon: Cpu },
  { id: 'advanced', label: 'Advanced & INI', icon: FileCode2 },
];

export function GlobalSettingsModal({
  open,
  initialTab,
  platform,
  settings,
  templates,
  boxes,
  selectedBox,
  onClose,
  onSaveSettings,
  onIniApplied,
  onNotify,
}: GlobalSettingsModalProps) {
  const [tab, setTab] = useState<GlobalSettingsTab>(initialTab);
  const [iniContent, setIniContent] = useState('');
  const [loadingIni, setLoadingIni] = useState(false);
  const [savingIni, setSavingIni] = useState(false);

  const [selectedTemplates, setSelectedTemplates] = useState<string[]>([]);
  const [compatTargetBox, setCompatTargetBox] = useState<string>('');
  const [applyingCompat, setApplyingCompat] = useState(false);

  const [launcherBoxId, setLauncherBoxId] = useState<string>('DefaultBox');
  const [launcherOs, setLauncherOs] = useState<'linux' | 'darwin' | 'win32'>('linux');
  const [launcherScript, setLauncherScript] = useState<{ fileName: string; content: string } | null>(null);
  const [copiedLauncher, setCopiedLauncher] = useState(false);
  const [newHideMsg, setNewHideMsg] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (settings) {
      setSelectedTemplates(settings.compatibilityTemplates ?? []);
    }
  }, [settings, open]);

  useEffect(() => {
    if (selectedBox) {
      setLauncherBoxId(selectedBox.id);
    }
  }, [selectedBox, open]);

  const loadIni = async () => {
    setLoadingIni(true);
    try {
      const res = await api.getIni();
      setIniContent(res.content);
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setLoadingIni(false);
    }
  };

  useEffect(() => {
    if (open && tab === 'advanced') {
      loadIni();
    }
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== 'shell' || !launcherBoxId) return;
    api
      .getBoxLauncher(launcherBoxId, launcherOs)
      .then((res) => setLauncherScript(res))
      .catch(() => {});
  }, [open, tab, launcherBoxId, launcherOs]);

  // The hook has to run before the early return below: a hook that is called
  // only when the modal is open changes the number of hooks between renders,
  // and React tears the whole console down when it sees that.
  // MEASURED 2026-12-12: opening this modal white-screened the console with
  // "Rendered more hooks than during the previous render".
  const desktopInfo = useDesktopInfo();

  useEscapeToClose(onClose);
  if (!open || !settings || !platform) return null;

  const handleSaveIni = async () => {
    setSavingIni(true);
    try {
      const res = await api.saveIni(iniContent);
      setIniContent(res.iniContent);
      await onIniApplied();
      onNotify(`Saved Sandboxie.ini (${res.boxesUpdated} boxes synchronized).`);
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setSavingIni(false);
    }
  };

  const handleApplyTemplates = async () => {
    setApplyingCompat(true);
    try {
      const res = await api.applyCompatibilityTemplates(
        selectedTemplates,
        compatTargetBox || undefined
      );
      await onIniApplied();
      onNotify(
        `Applied ${res.appliedCount} compatibility template(s) across ${res.boxesAffected} box(es) (${res.rulesAdded} rules added).`
      );
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setApplyingCompat(false);
    }
  };

  const handleCopyLauncher = async () => {
    if (!launcherScript) return;
    await navigator.clipboard?.writeText(launcherScript.content).catch(() => {});
    setCopiedLauncher(true);
    setTimeout(() => setCopiedLauncher(false), 1800);
  };

  const handleDownloadLauncher = () => {
    if (!launcherScript) return;
    const blob = new Blob([launcherScript.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = launcherScript.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const caps = platform.isolationCapabilities;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-4xl h-[650px] max-h-[92vh] flex flex-col rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Global Settings — CapriveSands
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white"
           aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex">
          <aside className="w-56 shrink-0 border-r border-slate-200 dark:border-[#2C303A] bg-slate-50/70 dark:bg-[#181A20] p-2 space-y-0.5">
            {TABS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded text-xs font-medium transition-colors ${
                    active
                      ? 'bg-zinc-200/80 dark:bg-[#2E333E] text-zinc-900 dark:text-zinc-100'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-[#23262E]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </aside>

          <div className="flex-1 overflow-y-auto p-5 text-xs space-y-5">
            {tab === 'general' && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  General Service & Isolation Defaults
                </h3>

                <div className="divide-y divide-slate-100 dark:divide-[#272B35]">
                  <SettingToggle
                    title="Alert on Program Start (AlertProcessStart)"
                    desc="Write an SBIE1300 message when a program starts inside a box."
                    checked={settings.alertProcessStart}
                    onChange={(v) => onSaveSettings({ alertProcessStart: v })}
                  />
                  <SettingToggle
                    title="Block Unboxed Child Processes (BlockUnboxedChildren)"
                    desc="The box's own trigger commands (OnBoxTerminate, OnBoxDelete) run inside the box instead of on the host."
                    checked={settings.blockUnboxedChildren}
                    onChange={(v) => onSaveSettings({ blockUnboxedChildren: v })}
                  />
                  <SettingToggle
                    title="Enable Live Trace Logging (EnableTraceLogging)"
                    desc="Collect file, registry, network, and API events into the bottom dock."
                    checked={settings.enableTraceLogging}
                    onChange={(v) => onSaveSettings({ enableTraceLogging: v })}
                  />
                  <SettingToggle
                    title="Lock Configuration to Admins Only (EditAdminOnly)"
                    desc="Locks the console's own Sandboxie.ini editor: with the lock on, that editor cannot save. The settings here still can."
                    checked={settings.editAdminOnly}
                    onChange={(v) => onSaveSettings({ editAdminOnly: v })}
                  />
                  <SettingToggle
                    title="Force Mark-of-the-Web Downloads (ForceMarkOfTheWeb)"
                    desc="A program that carries the quarantine mark of a download runs in the web box below. macOS only."
                    checked={settings.forceMarkOfTheWeb}
                    onChange={(v) => onSaveSettings({ forceMarkOfTheWeb: v })}
                  />
                  <SettingToggle
                    title="Force Removable USB Programs (ForceUsbDrives)"
                    desc="A program that lives on a removable volume runs in the USB box below."
                    checked={settings.forceUsbDrives}
                    onChange={(v) => onSaveSettings({ forceUsbDrives: v })}
                  />
                  <SettingToggle
                    title="Pause Forcing Programs (DisableForcedPrograms)"
                    desc="Records the pause in Sandboxie.ini and in the launch policy line. The force rules themselves are declared only in this build."
                    checked={settings.disableForcedPrograms}
                    onChange={(v) => onSaveSettings({ disableForcedPrograms: v })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Target Web / MotW Sandbox (MarkOfTheWebBox)
                    </label>
                    <select
                      value={settings.markOfTheWebBox}
                      disabled={!settings.forceMarkOfTheWeb}
                      onChange={(e) => onSaveSettings({ markOfTheWebBox: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A] disabled:opacity-50"
                    >
                      {boxes.map((b) => (
                        <option key={b.id} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Target USB Sandbox (UsbSandbox)
                    </label>
                    <select
                      value={settings.usbSandbox}
                      disabled={!settings.forceUsbDrives}
                      onChange={(e) => onSaveSettings({ usbSandbox: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A] disabled:opacity-50"
                    >
                      {boxes.map((b) => (
                        <option key={b.id} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 pt-2">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Trace Buffer Limit
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={5000}
                      value={settings.traceBufferLimit}
                      onChange={(e) =>
                        onSaveSettings({ traceBufferLimit: Math.max(50, Number(e.target.value) || 500) })
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Default Host Recovery Folder
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={settings.defaultRecoveryFolder}
                      className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-slate-50 dark:bg-[#14161A] text-slate-500"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-[#2C303A]">
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Global Suppressed Messages (HideMessage=)
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">
                    Suppress specific SBIExxxx notification codes globally across all sandboxes (e.g. SBIE1307 or 1307).
                  </p>
                  <div className="flex gap-2 mb-2">
                    <input
                      type="text"
                      value={newHideMsg}
                      onChange={(e) => setNewHideMsg(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const code = newHideMsg.trim().toUpperCase();
                          if (!code) return;
                          const current = settings.hideMessages ?? [];
                          if (!current.includes(code)) {
                            onSaveSettings({ hideMessages: [...current, code] });
                          }
                          setNewHideMsg('');
                        }
                      }}
                      placeholder="e.g. SBIE1307"
                      className="flex-1 px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const code = newHideMsg.trim().toUpperCase();
                        if (!code) return;
                        const current = settings.hideMessages ?? [];
                        if (!current.includes(code)) {
                          onSaveSettings({ hideMessages: [...current, code] });
                        }
                        setNewHideMsg('');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 font-medium"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                  {(settings.hideMessages ?? []).length === 0 ? (
                    <p className="text-[11px] text-slate-400">No global HideMessage codes suppressed.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {(settings.hideMessages ?? []).map((code, idx) => (
                        <span
                          key={`${code}-${idx}`}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-mono bg-slate-100 dark:bg-[#1E2129] border border-slate-200 dark:border-[#2C303A] text-slate-700 dark:text-slate-300"
                        >
                          {code}
                          <button
                            type="button"
                            onClick={() =>
                              onSaveSettings({
                                hideMessages: (settings.hideMessages ?? []).filter((_, i) => i !== idx),
                              })
                            }
                            className="text-slate-400 hover:text-red-500"
                            title={`Remove ${code}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'ui' && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  User Interface Preferences
                </h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block font-medium mb-1">SandMan Theme</label>
                    <select
                      value={settings.theme}
                      onChange={(e) => onSaveSettings({ theme: e.target.value as 'dark' | 'light' })}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    >
                      <option value="dark">Qt Dark Fusion (Default)</option>
                      <option value="light">Clean Light Theme</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Layout Mode</label>
                    <select
                      value={settings.viewMode}
                      onChange={(e) => onSaveSettings({ viewMode: e.target.value as 'advanced' | 'simple' })}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    >
                      <option value="advanced">Advanced View (Tree + Bottom Diagnostic Dock)</option>
                      <option value="simple">Simple View (Classic Tree Only)</option>
                    </select>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-[#272B35] pt-2">
                  <SettingToggle
                    title="Confirm Before Terminating All Processes"
                    desc="Prompt for confirmation before killing all active sandboxed processes."
                    checked={settings.confirmTerminateAll}
                    onChange={(v) => onSaveSettings({ confirmTerminateAll: v })}
                  />
                </div>
              </div>
            )}

            {tab === 'shell' && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Shell Integration, Tray & Desktop Launchers
                </h3>

                <div className="divide-y divide-slate-100 dark:divide-[#272B35]">
                  <SettingToggle
                    title="Enable File Manager 'Run Sandboxed' Integration"
                    desc="Show the one-click 'Run Sandboxed' launcher entries in a sandbox's context menu, and the OS launcher shortcut generator below."
                    checked={settings.explorerContextMenu}
                    onChange={(v) => onSaveSettings({ explorerContextMenu: v })}
                  />
                  <SettingToggle
                    title="Minimize to System Tray on Close (Electron)"
                    desc="Keep CapriveSands running in the background tray when closing the desktop window."
                    checked={settings.minimizeToTray}
                    onChange={(v) => onSaveSettings({ minimizeToTray: v })}
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Global Terminate-All Hotkey (Electron Desktop & UI)
                  </label>
                  <input
                    type="text"
                    value={settings.hotkeyTerminateAll}
                    onChange={(e) => onSaveSettings({ hotkeyTerminateAll: e.target.value })}
                    className="w-60 px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                  />
                </div>

                {settings.explorerContextMenu && (
                  <div className="border border-slate-200 dark:border-[#2C303A] rounded p-3.5 bg-slate-50 dark:bg-[#14161A] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        Generate OS "Run Sandboxed" Launcher Shortcut
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={launcherBoxId}
                          onChange={(e) => setLauncherBoxId(e.target.value)}
                          className="px-2 py-1 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#1E2128]"
                        >
                          {boxes.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={launcherOs}
                          onChange={(e) =>
                            setLauncherOs(e.target.value as 'linux' | 'darwin' | 'win32')
                          }
                          className="px-2 py-1 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#1E2128]"
                        >
                          <option value="linux">Linux (.desktop)</option>
                          <option value="darwin">macOS (.command)</option>
                          <option value="win32">Windows (.bat / Start.exe)</option>
                        </select>
                      </div>
                    </div>

                    {launcherScript && (
                      <div className="space-y-2">
                        <pre className="p-2.5 rounded border border-slate-200 dark:border-[#2C303A] bg-white dark:bg-[#181A20] font-mono text-[11px] overflow-x-auto">
                          {launcherScript.content}
                        </pre>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={handleCopyLauncher}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#23262E]"
                          >
                            {copiedLauncher ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copiedLauncher ? 'Copied' : 'Copy Snippet'}
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadLauncher}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 font-medium"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download {launcherScript.fileName}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === 'compat' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Software Compatibility Templates
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Apply verified Sandboxie-Plus compatibility rule sets to selected or all sandboxes.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={compatTargetBox}
                      onChange={(e) => setCompatTargetBox(e.target.value)}
                      className="px-2 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    >
                      <option value="">All Sandboxes</option>
                      {boxes.map((b) => (
                        <option key={b.id} value={b.id}>
                          Only [{b.name}]
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={applyingCompat}
                      onClick={handleApplyTemplates}
                      className="px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 font-medium disabled:opacity-50 whitespace-nowrap"
                    >
                      {applyingCompat ? 'Applying...' : 'Apply Templates'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5">
                  {templates.map((tpl) => {
                    const checked = selectedTemplates.includes(tpl.id);
                    return (
                      <label
                        key={tpl.id}
                        className={`p-3 rounded border cursor-pointer flex items-start justify-between gap-4 transition-colors ${
                          checked
                            ? 'border-zinc-500 bg-zinc-500/10'
                            : 'border-slate-200 dark:border-[#2C303A] bg-slate-50/50 dark:bg-[#14161A]'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {tpl.name}{' '}
                            <span className="ml-1.5 text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                              [{tpl.category}]
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {tpl.description}
                          </div>
                          <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {tpl.rulesSummary.join(' · ')}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedTemplates([...selectedTemplates, tpl.id]);
                            } else {
                              setSelectedTemplates(selectedTemplates.filter((id) => id !== tpl.id));
                            }
                          }}
                          className="mt-1 h-4 w-4 accent-zinc-600 dark:accent-zinc-400 shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>

                <div className="border border-slate-200 dark:border-[#2C303A] rounded p-3.5 bg-slate-50 dark:bg-[#14161A] space-y-2">
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    Cross-Platform Host Isolation Probes ({platform.platform} · {platform.arch})
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <CapItem label="Linux unshare" ok={caps.linuxUnshare} />
                    <CapItem label="Linux bubblewrap" ok={caps.linuxBubblewrap} />
                    <CapItem label="macOS sandbox-exec" ok={caps.macosSandboxExec} />
                    <CapItem label="Windows SbieDrv.sys" ok={caps.windowsSbieDriver} />
                  </div>
                </div>

                <div className="p-3 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A] font-mono text-xs space-y-1">
                  <div className="flex items-center gap-1.5 text-slate-500 mb-1">
                    <Terminal className="w-3.5 h-3.5" />
                    <span>Desktop Runtime:</span>
                  </div>
                  {desktopInfo ? (
                    <div>
                      Electron {desktopInfo.electronVersion} ({desktopInfo.platform} · {desktopInfo.arch})
                    </div>
                  ) : (
                    <div>Web runtime — no desktop bridge</div>
                  )}
                  <div>npm run electron:dev</div>
                  <div>npm run electron:dist</div>
                </div>
              </div>
            )}

            {tab === 'advanced' && (
              <div className="flex flex-col h-full space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Laptop className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                    <span className="font-medium">Sandboxie.ini Live Editor</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={loadIni}
                      disabled={loadingIni}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#23262E]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reload
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveIni}
                      disabled={savingIni || loadingIni}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 font-medium"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingIni ? 'Applying...' : 'Save & Apply'}
                    </button>
                  </div>
                </div>

                <textarea
                  value={loadingIni ? 'Loading Sandboxie.ini...' : iniContent}
                  onChange={(e) => setIniContent(e.target.value)}
                  spellCheck={false}
                  className="flex-1 min-h-[410px] w-full p-3 font-mono text-xs leading-relaxed rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A] text-slate-800 dark:text-slate-200 focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function SettingToggle({
  title,
  desc,
  checked,
  onChange,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
      <div>
        <div className="font-medium text-slate-900 dark:text-slate-100">{title}</div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400">{desc}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-zinc-600 dark:accent-zinc-400 shrink-0"
      />
    </label>
  );
}

function CapItem({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="px-3 py-2 rounded border border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-white dark:bg-[#181A20]">
      <span>{label}</span>
      {ok ? (
        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Ready
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-slate-400">
          <XCircle className="w-3.5 h-3.5" />
          N/A
        </span>
      )}
    </div>
  );
}
