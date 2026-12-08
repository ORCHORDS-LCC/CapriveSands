import {
  Camera,
  Copy,
  Eraser,
  FileCode2,
  FolderUp,
  Moon,
  Plus,
  PowerOff,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type { SandboxSummary } from '../types';

interface ActionToolbarProps {
  selectedBox: SandboxSummary | null;
  totalRunning: number;
  viewMode: 'advanced' | 'simple';
  treeDisplayMode: 'programs' | 'files';
  theme: 'dark' | 'light';
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  onNewBox: () => void;
  onDuplicateBox: () => void;
  onTerminateAll: () => void;
  onEmptyBox: () => void;
  onOpenOptions: () => void;
  onOpenSnapshots: () => void;
  onOpenRecovery: () => void;
  onOpenGlobalSettings: () => void;
  onOpenIni: () => void;
  onToggleViewMode: () => void;
  onToggleTreeDisplayMode: () => void;
  onToggleTheme: () => void;
}

export function ActionToolbar({
  selectedBox,
  totalRunning,
  viewMode,
  treeDisplayMode,
  theme,
  searchQuery,
  onChangeSearchQuery,
  onNewBox,
  onDuplicateBox,
  onTerminateAll,
  onEmptyBox,
  onOpenOptions,
  onOpenSnapshots,
  onOpenRecovery,
  onOpenGlobalSettings,
  onOpenIni,
  onToggleViewMode,
  onToggleTreeDisplayMode,
  onToggleTheme,
}: ActionToolbarProps) {
  return (
    <div className="px-3 py-1.5 border-b border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#1E2128] flex flex-wrap items-center justify-between gap-2 shrink-0 select-none">
      <div className="flex flex-wrap items-center gap-1">
        <ToolbarBtn icon={Plus} label="New Box" onClick={onNewBox} />
        <ToolbarBtn
          icon={Copy}
          label="Duplicate"
          disabled={!selectedBox}
          onClick={onDuplicateBox}
        />
        <ToolbarBtn
          icon={PowerOff}
          label={`Terminate All (${totalRunning})`}
          danger={totalRunning > 0}
          disabled={totalRunning === 0}
          onClick={onTerminateAll}
        />
        <ToolbarBtn
          icon={Eraser}
          label="Empty Box"
          disabled={!selectedBox}
          onClick={onEmptyBox}
        />

        <span className="h-5 w-px bg-slate-300 dark:bg-[#323642] mx-1" aria-hidden="true" />

        <ToolbarBtn
          icon={SlidersHorizontal}
          label="Box Options"
          disabled={!selectedBox}
          onClick={onOpenOptions}
        />
        <ToolbarBtn
          icon={Camera}
          label="Snapshots"
          disabled={!selectedBox}
          onClick={onOpenSnapshots}
        />
        <ToolbarBtn
          icon={FolderUp}
          label="Quick Recovery"
          disabled={!selectedBox}
          onClick={onOpenRecovery}
        />

        <span className="h-5 w-px bg-slate-300 dark:bg-[#323642] mx-1" aria-hidden="true" />

        <ToolbarBtn icon={Settings} label="Global Settings" onClick={onOpenGlobalSettings} />
        <ToolbarBtn icon={FileCode2} label="Sandboxie.ini" onClick={onOpenIni} />
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onChangeSearchQuery(e.target.value)}
            placeholder="Find box or process..."
            className="w-40 pl-7 pr-2 py-1 text-xs rounded border border-slate-200 dark:border-[#2C303A] bg-white dark:bg-[#14161A] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
          />
        </div>

        <div className="flex items-center p-0.5 rounded bg-slate-200/80 dark:bg-[#14161A] border border-slate-300 dark:border-[#2C303A]">
          <button
            type="button"
            onClick={() => treeDisplayMode !== 'programs' && onToggleTreeDisplayMode()}
            className={`px-2 py-1 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              treeDisplayMode === 'programs'
                ? 'bg-white dark:bg-[#2A2E38] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Programs
          </button>
          <button
            type="button"
            onClick={() => treeDisplayMode !== 'files' && onToggleTreeDisplayMode()}
            className={`px-2 py-1 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              treeDisplayMode === 'files'
                ? 'bg-white dark:bg-[#2A2E38] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Files
          </button>
        </div>

        <div className="flex items-center p-0.5 rounded bg-slate-200/80 dark:bg-[#14161A] border border-slate-300 dark:border-[#2C303A]">
          <button
            type="button"
            onClick={() => viewMode !== 'simple' && onToggleViewMode()}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'simple'
                ? 'bg-white dark:bg-[#2A2E38] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Simple View
          </button>
          <button
            type="button"
            onClick={() => viewMode !== 'advanced' && onToggleViewMode()}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'advanced'
                ? 'bg-white dark:bg-[#2A2E38] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Advanced View
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          className="p-1.5 rounded border border-slate-200 dark:border-[#2C303A] bg-white dark:bg-[#23262E] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}

function ToolbarBtn({
  icon: Icon,
  label,
  disabled,
  danger,
  onClick,
}: {
  icon: typeof Plus;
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
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:pointer-events-none ${
        danger
          ? 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#2A2E38]'
      }`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </button>
  );
}
