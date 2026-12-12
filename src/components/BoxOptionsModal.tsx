import { useState, type FormEvent } from 'react';
import { useEscapeToClose } from '../useEscapeToClose';
import {
  Activity,
  AppWindow,
  Ban,
  Cpu,
  Database,
  FileArchive,
  FolderLock,
  FolderUp,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  Network,
  Plus,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  PRESET_LABELS,
  type BoxOptions,
  type BoxPreset,
  type CopyMigrationMode,
  type IsolationRule,
  type IsolationRuleKind,
  type NetworkAccessRule,
  type SandboxSummary,
  type StartRunMode,
} from '../types';

interface BoxOptionsModalProps {
  open: boolean;
  box: SandboxSummary;
  onClose: () => void;
  onSave: (boxId: string, patch: Partial<BoxOptions>) => Promise<void>;
}

type CategoryKey =
  | 'general'
  | 'restrictions'
  | 'recovery'
  | 'res-file'
  | 'res-reg'
  | 'res-ipc'
  | 'res-win'
  | 'net-fw'
  | 'net-proxy'
  | 'adv-migration'
  | 'adv-programs'
  | 'adv-startrun'
  | 'adv-tracing'
  | 'adv-encryption';

interface NavGroup {
  title: string;
  items: Array<{ id: CategoryKey; label: string; icon: typeof Sliders }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'General Options',
    items: [
      { id: 'general', label: 'Box Options', icon: Sliders },
      { id: 'restrictions', label: 'Restrictions & Rights', icon: Lock },
      { id: 'recovery', label: 'File Recovery', icon: FolderUp },
    ],
  },
  {
    title: 'Resource Access',
    items: [
      { id: 'res-file', label: 'File Access', icon: FolderLock },
      { id: 'res-reg', label: 'Registry Access', icon: Database },
      { id: 'res-ipc', label: 'IPC Access', icon: Cpu },
      { id: 'res-win', label: 'Window Classes', icon: AppWindow },
    ],
  },
  {
    title: 'Network',
    items: [
      { id: 'net-fw', label: 'Firewall & Internet', icon: Network },
      { id: 'net-proxy', label: 'Proxy & DNS', icon: Globe },
    ],
  },
  {
    title: 'Advanced Options',
    items: [
      { id: 'adv-migration', label: 'File Migration', icon: FileArchive },
      { id: 'adv-programs', label: 'Program Control', icon: Cpu },
      { id: 'adv-startrun', label: 'Start/Run Access', icon: Ban },
      { id: 'adv-tracing', label: 'Tracing & API Log', icon: Activity },
      { id: 'adv-encryption', label: 'Token & Encryption', icon: KeyRound },
    ],
  },
];

const RESOURCE_RULE_KINDS: Record<'res-file' | 'res-reg' | 'res-ipc' | 'res-win', IsolationRuleKind[]> = {
  'res-file': [
    'OpenFilePath',
    'ClosedFilePath',
    'ReadFilePath',
    'WriteFilePath',
    'NormalFilePath',
    'OpenPipePath',
  ],
  'res-reg': ['OpenKeyPath', 'ClosedKeyPath'],
  'res-ipc': ['OpenIpcPath', 'ClosedIpcPath', 'OpenClsid', 'ClosedRT'],
  'res-win': ['OpenWinClass'],
};

const RESOURCE_PLACEHOLDERS: Record<'res-file' | 'res-reg' | 'res-ipc' | 'res-win', string> = {
  'res-file': 'e.g. %Personal% or ~/.ssh/*',
  'res-reg': 'e.g. HKEY_LOCAL_MACHINE\\SAM',
  'res-ipc': 'e.g. \\BaseNamedObjects\\*Chromium*',
  'res-win': 'e.g. Shell_TrayWnd',
};

export function BoxOptionsModal({ open, box, onClose, onSave }: BoxOptionsModalProps) {
  const [cat, setCat] = useState<CategoryKey>('general');
  const [draft, setDraft] = useState<BoxOptions>(box.options);
  const [saving, setSaving] = useState(false);

  const [ruleKind, setRuleKind] = useState<IsolationRuleKind>('ClosedFilePath');
  const [rulePath, setRulePath] = useState('');
  const [ruleProgram, setRuleProgram] = useState('');
  const [newForcedProg, setNewForcedProg] = useState('');
  const [newForcedFolder, setNewForcedFolder] = useState('');
  const [newForceChild, setNewForceChild] = useState('');
  const [newLeaderProg, setNewLeaderProg] = useState('');
  const [newLingerProg, setNewLingerProg] = useState('');
  const [newAllowedProg, setNewAllowedProg] = useState('');
  const [newBlockedProg, setNewBlockedProg] = useState('');
  const [newRecFolder, setNewRecFolder] = useState('');
  const [newAutoExecCmd, setNewAutoExecCmd] = useState('');
  const [newOnBoxTerm, setNewOnBoxTerm] = useState('');
  const [newOnBoxDel, setNewOnBoxDel] = useState('');
  const [newHideMsg, setNewHideMsg] = useState('');
  const [newRunLabel, setNewRunLabel] = useState('');
  const [newRunCmd, setNewRunCmd] = useState('');
  const [netProg, setNetProg] = useState('*');
  const [netAction, setNetAction] = useState<'Allow' | 'Block'>('Block');
  const [netPort, setNetPort] = useState('443');
  const [netProto, setNetProto] = useState<'Any' | 'TCP' | 'UDP'>('TCP');
  const [netAddr, setNetAddr] = useState('*');
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEscapeToClose(onClose);
  if (!open) return null;

  const isDirty = JSON.stringify(draft) !== JSON.stringify(box.options);

  const requestClose = () => {
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onClose();
  };

  const setField = <K extends keyof BoxOptions>(key: K, val: BoxOptions[K]) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
  };

  const handleSelectCat = (nextCat: CategoryKey) => {
    setCat(nextCat);
    if (
      nextCat === 'res-file' ||
      nextCat === 'res-reg' ||
      nextCat === 'res-ipc' ||
      nextCat === 'res-win'
    ) {
      const allowed = RESOURCE_RULE_KINDS[nextCat];
      if (!allowed.includes(ruleKind)) {
        setRuleKind(allowed[0]);
      }
    }
  };

  const addRule = (e: FormEvent) => {
    e.preventDefault();
    if (!rulePath.trim()) return;
    const next: IsolationRule = {
      id: `rule_${Date.now().toString(36)}`,
      kind: ruleKind,
      path: rulePath.trim(),
      program: ruleProgram.trim() || undefined,
    };
    setField('rules', [...draft.rules, next]);
    setRulePath('');
    setRuleProgram('');
  };

  const handleApply = async () => {
    setSaving(true);
    try {
      await onSave(box.id, draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const isResourceTab =
    cat === 'res-file' || cat === 'res-reg' || cat === 'res-ipc' || cat === 'res-win';

  const activeResourceKinds = isResourceTab ? RESOURCE_RULE_KINDS[cat] : [];
  const filteredRules = isResourceTab
    ? draft.rules.filter((r) => activeResourceKinds.includes(r.kind))
    : draft.rules;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-4xl h-[650px] max-h-[92vh] flex flex-col rounded border border-slate-300 dark:border-[#343946] bg-white dark:bg-[#1E2128] shadow-2xl overflow-hidden">
        {/* Title Bar */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2C303A] flex items-center justify-between bg-slate-50 dark:bg-[#23262E]">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Sandbox Options — {box.name}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Configure Sandboxie-Plus containment, resource access, firewall, program control, and INI directives.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white"
           aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Split with authentic 4-group Sandbox Options sidebar */}
        <div className="flex-1 min-h-0 flex">
          <aside className="w-56 shrink-0 border-r border-slate-200 dark:border-[#2C303A] bg-slate-50/70 dark:bg-[#181A20] p-2.5 space-y-3 overflow-y-auto">
            {NAV_GROUPS.map((grp) => (
              <div key={grp.title}>
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {grp.title}
                </div>
                <div className="space-y-0.5">
                  {grp.items.map((c) => {
                    const Icon = c.icon;
                    const active = cat === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectCat(c.id)}
                        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
                          active
                            ? 'bg-zinc-200/80 dark:bg-[#2E333E] text-zinc-900 dark:text-zinc-100'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-[#23262E]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{c.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </aside>

          <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
            {cat === 'general' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Box Group (BoxGrouping)
                    </label>
                    <input
                      type="text"
                      value={draft.group}
                      onChange={(e) => setField('group', e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Box Type Preset
                    </label>
                    <select
                      value={draft.preset}
                      onChange={(e) => setField('preset', e.target.value as BoxPreset)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    >
                      {(Object.keys(PRESET_LABELS) as BoxPreset[]).map((k) => (
                        <option key={k} value={k}>
                          {PRESET_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Window Border Color (BorderColor)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={draft.borderColor}
                      onChange={(e) => setField('borderColor', e.target.value)}
                      className="h-7 w-12 rounded border border-slate-300 dark:border-[#323642] bg-transparent cursor-pointer"
                    />
                    <span className="font-mono text-slate-500">{draft.borderColor}</span>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-[#272B35]">
                  <CheckRow
                    label="Sandbox Enabled (Enabled)"
                    desc="Allow programs to run inside this sandbox."
                    checked={draft.enabled}
                    onChange={(v) => setField('enabled', v)}
                  />
                  <CheckRow
                    label="Auto-Delete Contents on Exit (AutoDelete)"
                    desc="Purge sandbox contents automatically when the last process exits."
                    checked={draft.autoDelete}
                    onChange={(v) => setField('autoDelete', v)}
                  />
                  <CheckRow
                    label="Protect Sandbox (NeverDelete)"
                    desc="Lock this sandbox against emptying or deletion."
                    checked={draft.neverDelete}
                    onChange={(v) => setField('neverDelete', v)}
                  />
                  <CheckRow
                    label="Show Box Indicator in Title (BoxNameTitle)"
                    desc="Render [#] sandbox markers around boxed application windows."
                    checked={draft.boxNameTitle}
                    onChange={(v) => setField('boxNameTitle', v)}
                  />
                  <CheckRow
                    label="Hide Sandbox from Default Tree (BoxHidden)"
                    desc="Hide this box unless View -> Show Hidden Sandboxes is enabled."
                    checked={draft.hidden}
                    onChange={(v) => setField('hidden', v)}
                  />
                  <CheckRow
                    label="Exclude from Terminate All (ExcludeFromTerminateAll)"
                    desc="Keep processes in this box running when bulk Terminate All is invoked; manual Terminate Box still stops them."
                    checked={draft.excludeFromTerminateAll}
                    onChange={(v) => setField('excludeFromTerminateAll', v)}
                  />
                  <CheckRow
                    label="Separate User Profile Folders (SeparateUserFolders)"
                    desc="Redirect user home writes to user\\current inside the box container instead of drive\\C\\Users."
                    checked={draft.separateUserFolders}
                    onChange={(v) => setField('separateUserFolders', v)}
                  />
                </div>
              </div>
            )}

            {cat === 'restrictions' && (
              <div className="space-y-4">
                <div className="divide-y divide-slate-100 dark:divide-[#272B35]">
                  <CheckRow
                    label="Drop Administrator Rights (DropAdminRights)"
                    desc="Strip elevated privileges from all processes launched in this box."
                    checked={draft.dropAdminRights}
                    onChange={(v) => setField('dropAdminRights', v)}
                  />
                  <CheckRow
                    label="Fake Administrator Rights (FakeAdminRights)"
                    desc="Report administrative elevation to legacy installers inside the sandbox only."
                    checked={draft.fakeAdminRights}
                    onChange={(v) => setField('fakeAdminRights', v)}
                  />
                  <CheckRow
                    label="Security-Enhanced Mode (UseSecurityMode)"
                    desc="Enforce strict token and object isolation instead of filesystem-only compartment mode."
                    checked={draft.useSecurityMode}
                    onChange={(v) => setField('useSecurityMode', v)}
                  />
                  <CheckRow
                    label="Application Compartment Mode (NoSecurityIsolation)"
                    desc="Isolate filesystem/registry writes without dropping low-integrity process tokens (compatible with hardened/sandboxed browsers)."
                    checked={draft.noSecurityIsolation}
                    onChange={(v) => setField('noSecurityIsolation', v)}
                  />
                  <CheckRow
                    label="Privacy-Enhanced Isolation (UsePrivacyMode)"
                    desc="Hide personal host folders and HKCU user registry keys from sandboxed applications."
                    checked={draft.usePrivacyMode}
                    onChange={(v) => setField('usePrivacyMode', v)}
                  />
                  <CheckRow
                    label="Syscall Lockdown (SysCallLockDown)"
                    desc="Restrict elevated system call paths and endpoint enumeration."
                    checked={draft.sysCallLockDown}
                    onChange={(v) => setField('sysCallLockDown', v)}
                  />
                  <CheckRow
                    label="Block Screen Capture (BlockScreenCapture)"
                    desc="Prevent sandboxed applications from capturing host desktop surfaces."
                    checked={draft.blockScreenCapture}
                    onChange={(v) => setField('blockScreenCapture', v)}
                  />
                  <CheckRow
                    label="Allow Credential Access (OpenCredentials)"
                    desc="Expose host keychain/credential store (disabled by default for privacy)."
                    checked={draft.openCredentials}
                    onChange={(v) => setField('openCredentials', v)}
                  />
                  <CheckRow
                    label="Allow Raw Disk / Volume Reads (AllowRawDiskRead)"
                    desc="Permit direct physical volume read access for hardware diagnostics inside this sandbox."
                    checked={draft.allowRawDiskRead}
                    onChange={(v) => setField('allowRawDiskRead', v)}
                  />
                  <CheckRow
                    label="Block Print Spooler Endpoint (ClosePrintSpooler)"
                    desc="Reject Windows Print Spooler endpoint resolution requests originating inside the sandbox."
                    checked={draft.closePrintSpooler}
                    onChange={(v) => setField('closePrintSpooler', v)}
                  />
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-[#2C303A]">
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Concurrent Process Cap (ProcessLimit)
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={0}
                      max={512}
                      value={draft.processLimit}
                      onChange={(e) =>
                        setField('processLimit', Math.max(0, Math.round(Number(e.target.value) || 0)))
                      }
                      className="w-32 px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    />
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      0 = unlimited. Values &gt; 0 enforce a strict concurrent process cap inside [{box.name}] (SBIE2214).
                    </span>
                  </div>
                </div>
              </div>
            )}

            {cat === 'recovery' && (
              <div className="space-y-4">
                <CheckRow
                  label="Immediate File Recovery (ImmediateRecovery)"
                  desc="Surface eligible downloaded files immediately in the Recovery Log."
                  checked={draft.immediateRecovery}
                  onChange={(v) => setField('immediateRecovery', v)}
                />

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Quick Recovery Folders (RecoverFolder)
                  </label>
                  <div className="flex gap-2 mb-2">
                    <input
                      type="text"
                      value={newRecFolder}
                      onChange={(e) => setNewRecFolder(e.target.value)}
                      placeholder="e.g. %Desktop% or %Downloads%"
                      className="flex-1 px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newRecFolder.trim()) return;
                        setField('recoveryFolders', [...draft.recoveryFolders, newRecFolder.trim()]);
                        setNewRecFolder('');
                      }}
                      className="px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 font-medium"
                    >
                      Add
                    </button>
                  </div>
                  <ListTags
                    items={draft.recoveryFolders}
                    onRemove={(idx) =>
                      setField('recoveryFolders', draft.recoveryFolders.filter((_, i) => i !== idx))
                    }
                  />
                </div>
              </div>
            )}

            {isResourceTab && (
              <div className="space-y-4">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {cat === 'res-file' &&
                    'Configure OpenFilePath (direct write), ClosedFilePath (deny access), ReadFilePath (read-only), WriteFilePath (sandboxed copy), NormalFilePath (restore default isolation), and OpenPipePath (direct named pipes).'}
                  {cat === 'res-reg' &&
                    'Configure OpenKeyPath (allow real registry write) and ClosedKeyPath (deny access) for virtual registry isolation.'}
                  {cat === 'res-ipc' &&
                    'Configure OpenIpcPath / ClosedIpcPath (pipes & RPC), OpenClsid (exempt COM objects), and ClosedRT (block WinRT interfaces).'}
                  {cat === 'res-win' &&
                    'Configure OpenWinClass rules allowing sandboxed apps to communicate with specific host desktop window classes.'}
                </p>

                <form onSubmit={addRule} className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-3">
                    <label className="block text-[11px] text-slate-500 mb-1">Directive</label>
                    <select
                      value={ruleKind}
                      onChange={(e) => setRuleKind(e.target.value as IsolationRuleKind)}
                      className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    >
                      {activeResourceKinds.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-5">
                    <label className="block text-[11px] text-slate-500 mb-1">Target Path / Key</label>
                    <input
                      type="text"
                      value={rulePath}
                      onChange={(e) => setRulePath(e.target.value)}
                      placeholder={RESOURCE_PLACEHOLDERS[cat]}
                      className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">Program</label>
                    <input
                      type="text"
                      value={ruleProgram}
                      onChange={(e) => setRuleProgram(e.target.value)}
                      placeholder="All"
                      className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    />
                  </div>
                  <div className="col-span-2">
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 font-medium"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </form>

                <div className="border border-slate-200 dark:border-[#2C303A] rounded overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 dark:bg-[#181A20] border-b border-slate-200 dark:border-[#2C303A] text-[11px] text-slate-500">
                      <tr>
                        <th className="py-1.5 px-3">Directive</th>
                        <th className="py-1.5 px-3">Path / Object</th>
                        <th className="py-1.5 px-3">Program Scope</th>
                        <th className="py-1.5 px-3 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#272B35]">
                      {filteredRules.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-5 text-center text-slate-400">
                            No rules defined in this category yet.
                          </td>
                        </tr>
                      ) : (
                        filteredRules.map((r) => (
                          <tr key={r.id}>
                            <td className="py-1.5 px-3 font-mono font-medium text-zinc-700 dark:text-zinc-200">
                              {r.kind}
                            </td>
                            <td className="py-1.5 px-3 font-mono">{r.path}</td>
                            <td className="py-1.5 px-3 font-mono text-slate-500">{r.program || '*'}</td>
                            <td className="py-1.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setField('rules', draft.rules.filter((x) => x.id !== r.id))
                                }
                                className="p-1 text-slate-400 hover:text-red-500"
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
            )}

            {cat === 'net-fw' && (
              <div className="space-y-5">
                <div className="divide-y divide-slate-100 dark:divide-[#272B35]">
                  <CheckRow
                    label="Allow Outbound Network Access (AllowNetworkAccess)"
                    desc="Permit internet/LAN socket traffic. Disabling enforces WFP / proxy containment."
                    checked={draft.allowNetworkAccess}
                    onChange={(v) => setField('allowNetworkAccess', v)}
                  />
                  <CheckRow
                    label="Prompt for Internet Access (PromptForInternetAccess)"
                    desc="Emit SBIE alerts when blocked applications attempt outbound connections."
                    checked={draft.promptForInternetAccess}
                    onChange={(v) => setField('promptForInternetAccess', v)}
                  />
                  <CheckRow
                    label="Block Network File Shares (BlockNetworkFiles)"
                    desc="Prevent SMB/UNC share access from inside this sandbox."
                    checked={draft.blockNetworkFiles}
                    onChange={(v) => setField('blockNetworkFiles', v)}
                  />
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-[#2C303A] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        WFP / Port Firewall Rules (NetworkAccess=)
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Granular Sandboxie-Plus NetworkAccess rules by program, port range, protocol, and address.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const exists = draft.networkRules.some((r) => r.port === '137-139,445' && r.action === 'Block');
                        if (exists) return;
                        const smbRule: NetworkAccessRule = {
                          id: `net_${Date.now().toString(36)}`,
                          program: '*',
                          action: 'Block',
                          port: '137-139,445',
                          protocol: 'TCP',
                          remoteAddress: '*',
                          note: 'Block SMB/CIFS ports',
                        };
                        setField('networkRules', [...draft.networkRules, smbRule]);
                      }}
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-[#323642] hover:bg-slate-100 dark:hover:bg-[#2A2E38] text-[11px] font-medium whitespace-nowrap"
                    >
                      + Block SMB Ports (137-139,445)
                    </button>
                  </div>

                  <div className="grid grid-cols-12 gap-2 items-end">
                    <div className="col-span-3">
                      <label className="block text-[11px] text-slate-500 mb-1">Program</label>
                      <input
                        type="text"
                        value={netProg}
                        onChange={(e) => setNetProg(e.target.value)}
                        placeholder="*"
                        className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">Action</label>
                      <select
                        value={netAction}
                        onChange={(e) => setNetAction(e.target.value as 'Allow' | 'Block')}
                        className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                      >
                        <option value="Block">Block</option>
                        <option value="Allow">Allow</option>
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">Port(s)</label>
                      <input
                        type="text"
                        value={netPort}
                        onChange={(e) => setNetPort(e.target.value)}
                        placeholder="80,443"
                        className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">Proto</label>
                      <select
                        value={netProto}
                        onChange={(e) => setNetProto(e.target.value as 'Any' | 'TCP' | 'UDP')}
                        className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                      >
                        <option value="TCP">TCP</option>
                        <option value="UDP">UDP</option>
                        <option value="Any">Any</option>
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">Address</label>
                      <input
                        type="text"
                        value={netAddr}
                        onChange={(e) => setNetAddr(e.target.value)}
                        placeholder="*"
                        className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                      />
                    </div>
                    <div className="col-span-1">
                      <button
                        type="button"
                        onClick={() => {
                          const rule: NetworkAccessRule = {
                            id: `net_${Date.now().toString(36)}`,
                            program: netProg.trim() || '*',
                            action: netAction,
                            port: netPort.trim() || '*',
                            protocol: netProto,
                            remoteAddress: netAddr.trim() || '*',
                          };
                          setField('networkRules', [...draft.networkRules, rule]);
                        }}
                        className="w-full inline-flex items-center justify-center px-2 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] font-medium"
                        title="Add NetworkAccess rule"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="border border-slate-200 dark:border-[#2C303A] rounded overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 dark:bg-[#181A20] border-b border-slate-200 dark:border-[#2C303A] text-[11px] text-slate-500">
                        <tr>
                          <th className="py-1.5 px-3">Program</th>
                          <th className="py-1.5 px-3">Action</th>
                          <th className="py-1.5 px-3">Port</th>
                          <th className="py-1.5 px-3">Protocol</th>
                          <th className="py-1.5 px-3">Address</th>
                          <th className="py-1.5 px-3 w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#272B35]">
                        {draft.networkRules.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-4 text-center text-slate-400">
                              No granular NetworkAccess rules configured.
                            </td>
                          </tr>
                        ) : (
                          draft.networkRules.map((nr) => (
                            <tr key={nr.id} className="font-mono text-xs">
                              <td className="py-1.5 px-3">{nr.program}</td>
                              <td className={`py-1.5 px-3 font-medium ${nr.action === 'Block' ? 'text-red-500' : 'text-emerald-500'}`}>
                                {nr.action}
                              </td>
                              <td className="py-1.5 px-3">{nr.port}</td>
                              <td className="py-1.5 px-3">{nr.protocol}</td>
                              <td className="py-1.5 px-3">{nr.remoteAddress}</td>
                              <td className="py-1.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setField(
                                      'networkRules',
                                      draft.networkRules.filter((x) => x.id !== nr.id)
                                    )
                                  }
                                  className="p-1 text-slate-400 hover:text-red-500"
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
            )}

            {cat === 'net-proxy' && (
              <div className="space-y-4">
                <CheckRow
                  label="SOCKS5 Proxy Injection (ProxyEnabled)"
                  desc="Route sandboxed HTTP/HTTPS/TCP traffic through a dedicated SOCKS5 proxy endpoint."
                  checked={draft.proxyEnabled}
                  onChange={(v) => setField('proxyEnabled', v)}
                />
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    SOCKS5 Proxy Address (ProxyAddress)
                  </label>
                  <input
                    type="text"
                    disabled={!draft.proxyEnabled}
                    value={draft.proxyAddress}
                    onChange={(e) => setField('proxyAddress', e.target.value)}
                    className="w-64 px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A] disabled:opacity-50"
                  />
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-[#272B35] space-y-3">
                  <CheckRow
                    label="Custom DNS Filtering (DnsFilterEnabled)"
                    desc="Override DNS resolution inside this sandbox."
                    checked={draft.dnsFilterEnabled}
                    onChange={(v) => setField('dnsFilterEnabled', v)}
                  />
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      DNS Resolver Address (DnsServer)
                    </label>
                    <input
                      type="text"
                      disabled={!draft.dnsFilterEnabled}
                      value={draft.dnsServer}
                      onChange={(e) => setField('dnsServer', e.target.value)}
                      placeholder="1.1.1.1"
                      className="w-48 px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A] disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>
            )}

            {cat === 'adv-migration' && (
              <div className="space-y-4">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Copy-on-Write Migration Mode (CopyMode)
                  </label>
                  <select
                    value={draft.copyMode}
                    onChange={(e) => setField('copyMode', e.target.value as CopyMigrationMode)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                  >
                    <option value="limit">Copy files below CopyLimitKb threshold (Default)</option>
                    <option value="always">CopyAlways — Always migrate modified files into box</option>
                    <option value="never">DontCopy — Never copy existing host files on write</option>
                    <option value="empty">CopyEmpty — Create empty placeholder inside box</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    File Migration Size Limit (CopyLimitKb)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.copyLimitKb}
                    onChange={(e) => setField('copyLimitKb', Math.max(0, Number(e.target.value) || 0))}
                    className="w-48 px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Default: 49152 KB (48 MB). Files larger than this limit are blocked from copy-on-write duplication unless CopyAlways is set.
                  </p>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-[#272B35] pt-2 border-t border-slate-200 dark:border-[#2C303A]">
                  <CheckRow
                    label="Suppress Size Limit Warnings (CopyLimitSilent)"
                    desc="Silence SBIE2102 warnings when a file write exceeds CopyLimitKb."
                    checked={draft.copyLimitSilent}
                    onChange={(v) => setField('copyLimitSilent', v)}
                  />
                  <CheckRow
                    label="Prompt for Large File Migration (PromptForFileMigration)"
                    desc="Ask before migrating large host files into the sandbox; disabling falls back to read-only."
                    checked={draft.promptForFileMigration}
                    onChange={(v) => setField('promptForFileMigration', v)}
                  />
                </div>
              </div>
            )}

            {cat === 'adv-programs' && (
              <div className="space-y-5">
                <div className="border-b border-slate-200 dark:border-[#2C303A] pb-3">
                  <CheckRow
                    label="Disable Automatic Force Rules (DisableForceRules)"
                    desc={`Exclude [${box.name}] from automatic ForceProcess, ForceFolder, and ForceChildren redirects while keeping manual launches active.`}
                    checked={draft.disableForceRules}
                    onChange={(v) => setField('disableForceRules', v)}
                  />
                </div>

                <TagEditor
                  label="Forced Programs (ForceProcess)"
                  desc={`Matching executables automatically launch inside ${box.name}.`}
                  placeholder="e.g. firefox or sample-probe"
                  value={newForcedProg}
                  onChangeValue={setNewForcedProg}
                  items={draft.forcedPrograms}
                  onAdd={() => {
                    if (!newForcedProg.trim()) return;
                    setField('forcedPrograms', [...draft.forcedPrograms, newForcedProg.trim()]);
                    setNewForcedProg('');
                  }}
                  onRemove={(idx) =>
                    setField('forcedPrograms', draft.forcedPrograms.filter((_, i) => i !== idx))
                  }
                />

                <TagEditor
                  label="Forced Folders (ForceFolder)"
                  desc="Any binary launched from these folders is automatically forced into this box."
                  placeholder="e.g. ~/Downloads/Untrusted"
                  value={newForcedFolder}
                  onChangeValue={setNewForcedFolder}
                  items={draft.forcedFolders}
                  onAdd={() => {
                    if (!newForcedFolder.trim()) return;
                    setField('forcedFolders', [...draft.forcedFolders, newForcedFolder.trim()]);
                    setNewForcedFolder('');
                  }}
                  onRemove={(idx) =>
                    setField('forcedFolders', draft.forcedFolders.filter((_, i) => i !== idx))
                  }
                />

                <TagEditor
                  label="Forced Child Processes (ForceChildren)"
                  desc="Parent process executables whose child spawns are automatically caught and launched inside this sandbox."
                  placeholder="e.g. launcher or updater-host"
                  value={newForceChild}
                  onChangeValue={setNewForceChild}
                  items={draft.forceChildren}
                  onAdd={() => {
                    if (!newForceChild.trim()) return;
                    setField('forceChildren', [...draft.forceChildren, newForceChild.trim()]);
                    setNewForceChild('');
                  }}
                  onRemove={(idx) =>
                    setField('forceChildren', draft.forceChildren.filter((_, i) => i !== idx))
                  }
                />

                <TagEditor
                  label="Leader Programs (LeaderProcess)"
                  desc="When all configured leader processes exit, all remaining programs in this sandbox are automatically terminated (SBIE1304)."
                  placeholder="e.g. node or browser-main"
                  value={newLeaderProg}
                  onChangeValue={setNewLeaderProg}
                  items={draft.leaderPrograms}
                  onAdd={() => {
                    if (!newLeaderProg.trim()) return;
                    setField('leaderPrograms', [...draft.leaderPrograms, newLeaderProg.trim()]);
                    setNewLeaderProg('');
                  }}
                  onRemove={(idx) =>
                    setField('leaderPrograms', draft.leaderPrograms.filter((_, i) => i !== idx))
                  }
                />

                <TagEditor
                  label="Lingering Programs (LingerProcess)"
                  desc="Background helper executables that are automatically cleaned up once no primary non-lingering programs remain active (SBIE1305)."
                  placeholder="e.g. sleep or updater-helper"
                  value={newLingerProg}
                  onChangeValue={setNewLingerProg}
                  items={draft.lingerPrograms}
                  onAdd={() => {
                    if (!newLingerProg.trim()) return;
                    setField('lingerPrograms', [...draft.lingerPrograms, newLingerProg.trim()]);
                    setNewLingerProg('');
                  }}
                  onRemove={(idx) =>
                    setField('lingerPrograms', draft.lingerPrograms.filter((_, i) => i !== idx))
                  }
                />

                <TagEditor
                  label="First-Start Initialization Commands (AutoExec=)"
                  desc={`Commands executed automatically inside [${box.name}] on its first launch until the sandbox is emptied (SBIE1415).`}
                  placeholder="e.g. node -e &quot;console.log('init')&quot;"
                  value={newAutoExecCmd}
                  onChangeValue={setNewAutoExecCmd}
                  items={draft.autoExecCommands}
                  onAdd={() => {
                    if (!newAutoExecCmd.trim()) return;
                    setField('autoExecCommands', [...draft.autoExecCommands, newAutoExecCmd.trim()]);
                    setNewAutoExecCmd('');
                  }}
                  onRemove={(idx) =>
                    setField('autoExecCommands', draft.autoExecCommands.filter((_, i) => i !== idx))
                  }
                />

                <TagEditor
                  label="On Box Terminate Hooks (OnBoxTerminate=)"
                  desc={`Allowlisted host commands run once all processes inside [${box.name}] exit cleanly (SBIE1418).`}
                  placeholder="e.g. node -e &quot;console.log('terminated')&quot;"
                  value={newOnBoxTerm}
                  onChangeValue={setNewOnBoxTerm}
                  items={draft.onBoxTerminateCommands}
                  onAdd={() => {
                    if (!newOnBoxTerm.trim()) return;
                    setField('onBoxTerminateCommands', [...draft.onBoxTerminateCommands, newOnBoxTerm.trim()]);
                    setNewOnBoxTerm('');
                  }}
                  onRemove={(idx) =>
                    setField(
                      'onBoxTerminateCommands',
                      draft.onBoxTerminateCommands.filter((_, i) => i !== idx)
                    )
                  }
                />

                <TagEditor
                  label="On Box Delete / Empty Hooks (OnBoxDelete=)"
                  desc={`Allowlisted host commands executed right before [${box.name}] contents are purged or deleted (SBIE1419).`}
                  placeholder="e.g. node -e &quot;console.log('purging')&quot;"
                  value={newOnBoxDel}
                  onChangeValue={setNewOnBoxDel}
                  items={draft.onBoxDeleteCommands}
                  onAdd={() => {
                    if (!newOnBoxDel.trim()) return;
                    setField('onBoxDeleteCommands', [...draft.onBoxDeleteCommands, newOnBoxDel.trim()]);
                    setNewOnBoxDel('');
                  }}
                  onRemove={(idx) =>
                    setField(
                      'onBoxDeleteCommands',
                      draft.onBoxDeleteCommands.filter((_, i) => i !== idx)
                    )
                  }
                />

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-0.5">
                    Custom Run Menu Commands (RunCommand=)
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">
                    Add custom SandMan Run menu shortcuts for [{box.name}] (use backslashes for nested labels, e.g. Tools\Env Check).
                  </p>
                  <div className="grid grid-cols-12 gap-2 mb-2">
                    <input
                      type="text"
                      value={newRunLabel}
                      onChange={(e) => setNewRunLabel(e.target.value)}
                      placeholder="Label (e.g. Tools\\Env Probe)"
                      className="col-span-4 px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    />
                    <input
                      type="text"
                      value={newRunCmd}
                      onChange={(e) => setNewRunCmd(e.target.value)}
                      placeholder='Command (e.g. node -e "console.log(process.env.SANDBOXIE_BOX)")'
                      className="col-span-6 px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newRunLabel.trim() || !newRunCmd.trim()) return;
                        setField('runCommands', [
                          ...draft.runCommands,
                          {
                            id: `rcmd_${Date.now().toString(36)}`,
                            label: newRunLabel.trim(),
                            command: newRunCmd.trim(),
                          },
                        ]);
                        setNewRunLabel('');
                        setNewRunCmd('');
                      }}
                      className="col-span-2 px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 font-medium"
                    >
                      Add
                    </button>
                  </div>
                  {draft.runCommands.length === 0 ? (
                    <p className="text-[11px] text-slate-400">No custom RunCommands configured.</p>
                  ) : (
                    <div className="border border-slate-200 dark:border-[#2C303A] rounded divide-y divide-slate-100 dark:divide-[#272B35]">
                      {draft.runCommands.map((rc) => (
                        <div key={rc.id} className="px-3 py-1.5 flex items-center justify-between gap-2 font-mono text-xs">
                          <div className="truncate">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">{rc.label}</span>
                            <span className="text-slate-400 mx-2">|</span>
                            <span className="text-slate-500 dark:text-slate-400">{rc.command}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setField(
                                'runCommands',
                                draft.runCommands.filter((item) => item.id !== rc.id)
                              )
                            }
                            className="text-slate-400 hover:text-red-500 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {cat === 'adv-startrun' && (
              <div className="space-y-5">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Start/Run Program Execution Policy
                  </label>
                  <select
                    value={draft.startRunMode}
                    onChange={(e) => setField('startRunMode', e.target.value as StartRunMode)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
                  >
                    <option value="allow-all">Allow all permitted runtimes (Default)</option>
                    <option value="allow-only">Allow only listed executables (Allowlist / SBIE1308)</option>
                    <option value="block-listed">Block listed executables (ClosedProcess Blocklist)</option>
                  </select>
                </div>

                {draft.startRunMode === 'allow-only' && (
                  <TagEditor
                    label="Allowed Executables (AllowStartProcess)"
                    desc="Only programs matching these patterns (supports * wildcards, e.g. node) may start inside this box."
                    placeholder="e.g. node or python3"
                    value={newAllowedProg}
                    onChangeValue={setNewAllowedProg}
                    items={draft.allowedPrograms}
                    onAdd={() => {
                      if (!newAllowedProg.trim()) return;
                      setField('allowedPrograms', [...draft.allowedPrograms, newAllowedProg.trim()]);
                      setNewAllowedProg('');
                    }}
                    onRemove={(idx) =>
                      setField('allowedPrograms', draft.allowedPrograms.filter((_, i) => i !== idx))
                    }
                  />
                )}

                {draft.startRunMode === 'block-listed' && (
                  <TagEditor
                    label="Blocked Executables (BlockStartProcess)"
                    desc="Matching executables are blocked from starting inside this box (emits SBIE1308)."
                    placeholder="e.g. python3 or sh"
                    value={newBlockedProg}
                    onChangeValue={setNewBlockedProg}
                    items={draft.blockedPrograms}
                    onAdd={() => {
                      if (!newBlockedProg.trim()) return;
                      setField('blockedPrograms', [...draft.blockedPrograms, newBlockedProg.trim()]);
                      setNewBlockedProg('');
                    }}
                    onRemove={(idx) =>
                      setField('blockedPrograms', draft.blockedPrograms.filter((_, i) => i !== idx))
                    }
                  />
                )}

                {draft.startRunMode === 'allow-all' && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-[#2C303A] rounded p-3 bg-slate-50 dark:bg-[#14161A]">
                    Select "Allow only listed executables" or "Block listed executables" above to enforce Start/Run restrictions inside [{box.name}].
                  </p>
                )}

                <div className="pt-2 border-t border-slate-200 dark:border-[#2C303A]">
                  <CheckRow
                    label="Notify When Start/Run Access Denied (NotifyStartRunAccessDenied)"
                    desc="Emit SBIE1308 alert messages whenever Start/Run policies prevent a binary from starting."
                    checked={draft.notifyStartRunDenied}
                    onChange={(v) => setField('notifyStartRunDenied', v)}
                  />
                </div>
              </div>
            )}

            {cat === 'adv-tracing' && (
              <div className="space-y-4">
                <div className="divide-y divide-slate-100 dark:divide-[#272B35]">
                  <CheckRow
                    label="File Access Trace (FileTrace=*)"
                    desc="Capture file system open/create/deny operations in Trace Log."
                    checked={draft.fileTrace}
                    onChange={(v) => setField('fileTrace', v)}
                  />
                  <CheckRow
                    label="Registry Access Trace (RegTrace=*)"
                    desc="Capture virtualized registry hive reads and writes."
                    checked={draft.regTrace}
                    onChange={(v) => setField('regTrace', v)}
                  />
                  <CheckRow
                    label="IPC Object Trace (IpcTrace=*)"
                    desc="Capture named pipe and RPC endpoint access."
                    checked={draft.ipcTrace}
                    onChange={(v) => setField('ipcTrace', v)}
                  />
                  <CheckRow
                    label="API Call Logging (ApiTrace=y)"
                    desc="Record intercepted process and resource API calls in API Log."
                    checked={draft.apiTrace}
                    onChange={(v) => setField('apiTrace', v)}
                  />
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-[#2C303A]">
                  <TagEditor
                    label="Suppress SBIE Messages (HideMessage=)"
                    desc={`Suppress matching SBIExxxx alert codes emitted inside [${box.name}] (supports SBIE1307 or bare 1307).`}
                    placeholder="e.g. SBIE1307"
                    value={newHideMsg}
                    onChangeValue={setNewHideMsg}
                    items={draft.hideMessages}
                    onAdd={() => {
                      const code = newHideMsg.trim().toUpperCase();
                      if (!code) return;
                      if (!draft.hideMessages.includes(code)) {
                        setField('hideMessages', [...draft.hideMessages, code]);
                      }
                      setNewHideMsg('');
                    }}
                    onRemove={(idx) =>
                      setField('hideMessages', draft.hideMessages.filter((_, i) => i !== idx))
                    }
                  />
                </div>
              </div>
            )}

            {cat === 'adv-encryption' && (
              <div className="space-y-4">
                <div className="divide-y divide-slate-100 dark:divide-[#272B35]">
                  <CheckRow
                    label="Encrypted Box Container (BoxEncryption)"
                    desc="Mark box profile for AES-XTS encrypted disk image mounting in Desktop builds."
                    checked={draft.boxEncryption}
                    onChange={(v) => setField('boxEncryption', v)}
                  />
                  <CheckRow
                    label="Mount on Volatile RamDisk (UseRamDisk)"
                    desc="Store ephemeral sandbox writes in RAM-backed storage where supported."
                    checked={draft.useRamDisk}
                    onChange={(v) => setField('useRamDisk', v)}
                  />
                </div>
                <div className="p-3 rounded border border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#14161A] flex items-start gap-2.5">
                  <HardDrive className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5" />
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Child processes inside [{box.name}] always spawn via <code className="font-mono">shell: false</code> with zero host secrets passed to their isolated environment.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-[#2C303A] bg-slate-50 dark:bg-[#23262E] flex items-center justify-between gap-2">
          <div className="text-[11px]">
            {confirmDiscard ? (
              <span className="text-red-600 dark:text-red-400 font-medium">
                Discard unsaved option changes? Click Cancel again to discard or Apply & Save.
              </span>
            ) : isDirty ? (
              <span className="text-zinc-600 dark:text-zinc-300 font-medium">Unsaved changes</span>
            ) : (
              <span className="text-slate-400">Synchronized with Sandboxie.ini</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={requestClose}
              className="px-3.5 py-1.5 rounded text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#2E333E]"
            >
              {confirmDiscard ? 'Discard Changes' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleApply}
              className="px-4 py-1.5 rounded text-xs font-medium bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 border border-zinc-600 dark:border-[#4E5566] disabled:opacity-50"
            >
              {saving ? 'Applying...' : 'Apply & Save INI'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TagEditor({
  label,
  desc,
  placeholder,
  value,
  onChangeValue,
  items,
  onAdd,
  onRemove,
}: {
  label: string;
  desc: string;
  placeholder: string;
  value: string;
  onChangeValue: (v: string) => void;
  items: string[];
  onAdd: () => void;
  onRemove: (idx: number) => void;
}) {
  return (
    <div>
      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-0.5">{label}</label>
      <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">{desc}</p>
      <div className="flex gap-2 mb-2">
        <input
          type="text"
          value={value}
          onChange={(e) => onChangeValue(e.target.value)}
          placeholder={placeholder}
          className="flex-1 px-2.5 py-1.5 font-mono rounded border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#14161A]"
        />
        <button
          type="button"
          onClick={onAdd}
          className="px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-800 text-white dark:bg-[#3A3F4B] dark:hover:bg-[#464C5A] dark:text-zinc-100 font-medium"
        >
          Add
        </button>
      </div>
      <ListTags items={items} onRemove={onRemove} />
    </div>
  );
}

function CheckRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label className="py-3 flex items-start justify-between gap-4 cursor-pointer">
      <div>
        <div className="font-medium text-slate-900 dark:text-slate-100">{label}</div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{desc}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4 accent-zinc-600 dark:accent-zinc-400 shrink-0"
      />
    </label>
  );
}

function ListTags({ items, onRemove }: { items: string[]; onRemove: (idx: number) => void }) {
  if (items.length === 0) {
    return <p className="text-[11px] text-slate-400">None configured.</p>;
  }
  return (
    <div className="border border-slate-200 dark:border-[#2C303A] rounded divide-y divide-slate-100 dark:divide-[#272B35]">
      {items.map((item, idx) => (
        <div key={`${item}-${idx}`} className="px-3 py-1.5 flex items-center justify-between font-mono text-xs">
          <span>{item}</span>
          <button
            type="button"
            onClick={() => onRemove(idx)}
            className="text-slate-400 hover:text-red-500"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
