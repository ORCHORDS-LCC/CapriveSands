import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { formatAccelerator } from '../shortcuts';
import { SandmanLogo } from './SandmanLogo';

type MenuKey = 'file' | 'sandbox' | 'view' | 'tools' | 'options' | 'help';

interface MenuBarProps {
  viewMode: 'advanced' | 'simple';
  treeDisplayMode: 'programs' | 'files';
  theme: 'dark' | 'light';
  showToolbar: boolean;
  showStatusBar: boolean;
  showHiddenBoxes: boolean;
  editAdminOnly: boolean;
  disableForcedPrograms: boolean;
  terminateHotkey: string;
  canRunInSelected: boolean;
  canQuit: boolean;
  selectedBoxName: string;
  onNewBox: () => void;
  onDuplicateBox: () => void;
  onRenameSelectedBox: () => void;
  onCreateShortcut: () => void;
  onExportBox: () => void;
  onImportBox: () => void;
  onRunProgram: () => void;
  onTerminateAll: () => void;
  onEmptyIdleBoxes: () => void;
  onDeleteSelectedBox: () => void;
  onReload: () => void;
  onReloadIni: () => void;
  onToggleViewMode: () => void;
  onToggleTreeDisplayMode: () => void;
  onToggleToolbar: () => void;
  onToggleStatusBar: () => void;
  onToggleShowHiddenBoxes: () => void;
  onToggleEditAdminOnly: () => void;
  onToggleDisableForced: () => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onToggleTheme: () => void;
  onOpenBoxOptions: () => void;
  onOpenSnapshots: () => void;
  onOpenRecovery: () => void;
  onOpenResourceMonitor: () => void;
  onOpenServiceStatus: () => void;
  onOpenDiagnosticBundle: () => void;
  onResetConfig: () => void;
  onOpenGlobalSettings: (tab?: 'general' | 'ui' | 'shell' | 'compat' | 'advanced') => void;
  onClearLogs: () => void;
  onOpenAbout: () => void;
  onQuit: () => void;
}

export function MenuBar({
  viewMode,
  treeDisplayMode,
  theme,
  showToolbar,
  showStatusBar,
  showHiddenBoxes,
  editAdminOnly,
  disableForcedPrograms,
  terminateHotkey,
  canRunInSelected,
  canQuit,
  selectedBoxName,
  onNewBox,
  onDuplicateBox,
  onRenameSelectedBox,
  onCreateShortcut,
  onExportBox,
  onImportBox,
  onRunProgram,
  onTerminateAll,
  onEmptyIdleBoxes,
  onDeleteSelectedBox,
  onReload,
  onReloadIni,
  onToggleViewMode,
  onToggleTreeDisplayMode,
  onToggleToolbar,
  onToggleStatusBar,
  onToggleShowHiddenBoxes,
  onToggleEditAdminOnly,
  onToggleDisableForced,
  onExpandAll,
  onCollapseAll,
  onToggleTheme,
  onOpenBoxOptions,
  onOpenSnapshots,
  onOpenRecovery,
  onOpenResourceMonitor,
  onOpenServiceStatus,
  onOpenDiagnosticBundle,
  onResetConfig,
  onOpenGlobalSettings,
  onClearLogs,
  onOpenAbout,
  onQuit,
}: MenuBarProps) {
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const act = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  return (
    <header
      ref={barRef}
      className="h-9 px-3.5 border-b border-slate-200 dark:border-[#2B2F39] bg-white dark:bg-[#23262E] flex items-center justify-between gap-8 select-none shrink-0 z-30 titlebar-drag"
    >
      {/* Zone 1: Brand Title */}
      <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
        <SandmanLogo className="w-5 h-5 shrink-0" />
        <span className="font-display text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          CapriveSands
        </span>
      </div>

      {/* Zone 2: Exact 6 SandMan Top-Level Menus (File, Sandbox, View, Tools, Options, Help) */}
      <nav className="flex items-center gap-0.5 text-xs font-medium text-slate-700 dark:text-slate-200 titlebar-no-drag">
        <MenuDropdown
          label="File"
          isOpen={openMenu === 'file'}
          onToggle={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
        >
          <MenuItem label="Run Sandboxed Program..." shortcut="Ctrl+R" onClick={() => act(onRunProgram)} />
          <MenuItem label="Terminate All Programs" shortcut={terminateHotkey} danger onClick={() => act(onTerminateAll)} />
          <MenuSep />
          <MenuItem label="Refresh / Reload Boxes" shortcut="F5" onClick={() => act(onReload)} />
          {canQuit && (
            <>
              <MenuSep />
              <MenuItem
                label="Quit CapriveSands"
                shortcut={formatAccelerator('Ctrl+Q')}
                danger
                onClick={() => act(onQuit)}
              />
            </>
          )}
        </MenuDropdown>

        <MenuDropdown
          label="Sandbox"
          isOpen={openMenu === 'sandbox'}
          onToggle={() => setOpenMenu(openMenu === 'sandbox' ? null : 'sandbox')}
        >
          <MenuItem label="Create New Box..." shortcut="Ctrl+N" onClick={() => act(onNewBox)} />
          <MenuItem label={`Duplicate "${selectedBoxName}"...`} onClick={() => act(onDuplicateBox)} />
          <MenuItem
            label={`Rename "${selectedBoxName}"...`}
            disabled={selectedBoxName === 'DefaultBox'}
            onClick={() => act(onRenameSelectedBox)}
          />
          <MenuItem label={`Create Shortcut (${selectedBoxName})...`} onClick={() => act(onCreateShortcut)} />
          <MenuItem label={`Export "${selectedBoxName}" Archive...`} onClick={() => act(onExportBox)} />
          <MenuItem label="Import Sandbox Archive..." onClick={() => act(onImportBox)} />
          <MenuItem label={`Sandbox Options (${selectedBoxName})...`} onClick={() => act(onOpenBoxOptions)} />
          <MenuSep />
          <MenuItem label="Empty All Idle Boxes" onClick={() => act(onEmptyIdleBoxes)} />
          <MenuItem
            label={`Remove "${selectedBoxName}"`}
            danger
            disabled={selectedBoxName === 'DefaultBox'}
            onClick={() => act(onDeleteSelectedBox)}
          />
        </MenuDropdown>

        <MenuDropdown
          label="View"
          isOpen={openMenu === 'view'}
          onToggle={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
        >
          <MenuItem
            label={viewMode === 'advanced' ? 'Switch to Simple View' : 'Switch to Advanced View'}
            onClick={() => act(onToggleViewMode)}
          />
          <MenuItem
            label={treeDisplayMode === 'programs' ? 'Show Files & Folders in Tree' : 'Show Running Programs in Tree'}
            onClick={() => act(onToggleTreeDisplayMode)}
          />
          <MenuItem
            label={showToolbar ? 'Hide Action Toolbar' : 'Show Action Toolbar'}
            onClick={() => act(onToggleToolbar)}
          />
          <MenuItem
            label={showStatusBar ? 'Hide Status Bar' : 'Show Status Bar'}
            onClick={() => act(onToggleStatusBar)}
          />
          <MenuItem
            label={showHiddenBoxes ? 'Hide Hidden Sandboxes' : 'Show Hidden Sandboxes'}
            onClick={() => act(onToggleShowHiddenBoxes)}
          />
          <MenuSep />
          <MenuItem label="Expand All Boxes" onClick={() => act(onExpandAll)} />
          <MenuItem label="Collapse All Boxes" onClick={() => act(onCollapseAll)} />
          <MenuSep />
          <MenuItem
            label={theme === 'dark' ? 'Use Light Theme' : 'Use Dark Theme'}
            onClick={() => act(onToggleTheme)}
          />
        </MenuDropdown>

        <MenuDropdown
          label="Tools"
          isOpen={openMenu === 'tools'}
          onToggle={() => setOpenMenu(openMenu === 'tools' ? null : 'tools')}
        >
          <MenuItem label="Snapshot Manager..." onClick={() => act(onOpenSnapshots)} />
          <MenuItem label="Quick File Recovery..." onClick={() => act(onOpenRecovery)} />
          <MenuItem label="Resource Access Monitor" onClick={() => act(onOpenResourceMonitor)} />
          <MenuSep />
          <MenuItem label="Service & Driver Maintenance..." onClick={() => act(onOpenServiceStatus)} />
          <MenuItem label="Diagnostic Bundle (REA / MCP JSON)..." onClick={() => act(onOpenDiagnosticBundle)} />
          <MenuItem label="Reset Sandboxie.ini to Defaults..." danger onClick={() => act(onResetConfig)} />
          <MenuItem label="Maintenance: Clear All Logs" onClick={() => act(onClearLogs)} />
        </MenuDropdown>

        <MenuDropdown
          label="Options"
          isOpen={openMenu === 'options'}
          onToggle={() => setOpenMenu(openMenu === 'options' ? null : 'options')}
        >
          <MenuItem label="Global Settings..." onClick={() => act(() => onOpenGlobalSettings('general'))} />
          <MenuItem label="Shell Integration & Tray..." onClick={() => act(() => onOpenGlobalSettings('shell'))} />
          <MenuItem label="Software Compatibility..." onClick={() => act(() => onOpenGlobalSettings('compat'))} />
          <MenuSep />
          <MenuItem
            label={disableForcedPrograms ? 'Resume Forcing Programs' : 'Pause Forcing Programs'}
            onClick={() => act(onToggleDisableForced)}
          />
          <MenuItem
            label={editAdminOnly ? 'Unlock Config (EditAdminOnly=y)' : 'Lock Config (EditAdminOnly)'}
            onClick={() => act(onToggleEditAdminOnly)}
          />
          <MenuItem label="Reload Configuration (Sandboxie.ini)" onClick={() => act(onReloadIni)} />
          <MenuItem label="Edit Sandboxie.ini..." onClick={() => act(() => onOpenGlobalSettings('advanced'))} />
        </MenuDropdown>

        <MenuDropdown
          label="Help"
          isOpen={openMenu === 'help'}
          onToggle={() => setOpenMenu(openMenu === 'help' ? null : 'help')}
        >
          <MenuItem label="Electron Packaging & Isolation" onClick={() => act(() => onOpenGlobalSettings('compat'))} />
          <MenuItem label="About CapriveSands" onClick={() => act(onOpenAbout)} />
        </MenuDropdown>
      </nav>

      {/* Zone 3: Single Primary Action */}
      <div className="shrink-0 titlebar-no-drag">
        <button
          type="button"
          disabled={!canRunInSelected}
          onClick={onRunProgram}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          <span>Run Sandboxed</span>
        </button>
      </div>
    </header>
  );
}

function MenuDropdown({
  label,
  isOpen,
  onToggle,
  children,
}: {
  label: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        className={`px-2.5 py-1 rounded text-xs whitespace-nowrap shrink-0 transition-colors ${
          isOpen
            ? 'bg-slate-200 dark:bg-[#313643] text-slate-900 dark:text-white'
            : 'hover:bg-slate-100 dark:hover:bg-[#2D313B]'
        }`}
      >
        {label}
      </button>
      {isOpen && (
        <div className="absolute left-0 top-full mt-1 w-64 rounded border border-slate-200 dark:border-[#373C49] bg-white dark:bg-[#23262E] shadow-2xl py-1 z-50">
          {children}
        </div>
      )}
    </div>
  );
}

function MenuItem({
  label,
  shortcut,
  danger,
  disabled,
  onClick,
}: {
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-4 transition-colors disabled:opacity-40 disabled:pointer-events-none ${
        danger
          ? 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2F3440]'
      }`}
    >
      <span>{label}</span>
      {shortcut && (
        <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{shortcut}</span>
      )}
    </button>
  );
}

function MenuSep() {
  return <div className="my-1 border-t border-slate-200 dark:border-[#323642]" />;
}
