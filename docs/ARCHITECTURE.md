# CapriveSands Architecture

## Overview

CapriveSands runs identically as a **Web Console** (`tsx server.ts`) and an **Electron Desktop Application** (`electron/main.mjs`), sharing a single backend isolation engine (`server/sandboxEngine.ts`) and React/TypeScript UI (`src/`).

```text
+---------------------------------------------------------------+
|                React UI (Qt Fusion Gray Console)              |
|  MenuBar | ActionToolbar | SandboxTreeTable | BottomDock      |
+-------------------------------+-------------------------------+
                                | REST API (/api/*)
+-------------------------------v-------------------------------+
|               Express Backend Server (server.ts)              |
|   Headers | Validation | Static/Vite Middleware | Routes      |
+-------------------------------+-------------------------------+
                                |
+-------------------------------v-------------------------------+
|               SandboxEngine (server/sandboxEngine.ts)         |
|  - State Persistence (.sandboxman/state.json)                 |
|  - Sandboxie.ini Bidirectional Parser & Serializer            |
|  - Confined Box Roots (.sandboxman/boxes/<BoxName>)           |
|  - Incremental Snapshots (.sandboxman/snapshots/<BoxName>)    |
|  - Host Recovery Staging (.sandboxman/recovered/<BoxName>)    |
|  - Contained Process Launcher (spawn with shell: false)       |
|  - Telemetry Ring Buffers (Trace, SBIE Messages, API Logs)    |
+---------------------------------------------------------------+
```

## Key Subsystems

### 1. Bidirectional `Sandboxie.ini` Engine
- Every box and global setting mutation synchronizes `.sandboxman/Sandboxie.ini` immediately.
- Supports global directives (`EditAdminOnly=y`, `ForceMarkOfTheWeb`, `MarkOfTheWebBox`, `ForceUsbDrives`, `UsbSandbox`, `DisableForcedPrograms=y/n`, `DefaultBox`, `FileRootPath`, `HideMessage=`, telemetry toggles) and per-box directives including resource access rules (`OpenFilePath`, `ClosedFilePath`, `ReadFilePath`, `WriteFilePath`, `NormalFilePath`, `OpenPipePath`, `OpenKeyPath`, `ClosedKeyPath`, `OpenIpcPath`, `ClosedIpcPath`, `OpenClsid`, `ClosedRT`, `OpenWinClass`), `NetworkAccess=<Program>,<Allow|Block>;Port=<ports>;Protocol=<proto>;Address=<cidr>`, `BoxHidden=y`, `ExcludeFromTerminateAll=y`, `NoSecurityIsolation=y`, `UsePrivacyMode=y`, `SeparateUserFolders=n`, `AllowRawDiskRead=y`, `ClosePrintSpooler=y`, `CopyLimitSilent=y`, `PromptForFileMigration=y/n`, `DisableForceRules=y`, `HideMessage=`, `ProcessLimit=<N>`, `NotifyStartRunAccessDenied=y|n`, `AutoExec=<command>`, `OnBoxTerminate=<command>`, `OnBoxDelete=<command>`, `StartRunMode`, `ForceProcess`, `ForceFolder`, `ForceChildren`, `LeaderProcess`, `LingerProcess`, and `RunCommand` shortcuts.
- Users can edit `Sandboxie.ini` directly in **Global Settings -> Advanced & INI** (`PUT /api/ini`) or trigger **Options -> Reload Configuration** (`POST /api/system/reload-ini`) to re-parse all sections back into active engine state.

### 2. Process Containment & Policy Enforcement
- `spawnProcess()` enforces per-box `ProcessLimit` caps (`SBIE2214`), validates `StartRunMode` (`allow-all`, `allow-only`, `block-listed`, emitting `SBIE1308` when `NotifyStartRunAccessDenied=y`), verifies the executable basename against `ALLOWED_EXECUTABLES`, executes `AutoExec=` hooks once per box initialization (`SBIE1415`, reset on `emptyBox`), constructs a clean zero-secret environment, and spawns with `shell: false`.
- Active processes can be suspended and resumed (`POST /api/processes/:pid/suspend` and `POST /api/processes/:pid/resume`, dispatching `SIGSTOP`/`SIGCONT` on POSIX hosts) with `PA` trace and `NtSuspendProcess`/`NtResumeProcess` API logging. On child exit, the engine evaluates `LeaderProcess` (terminating remaining processes in the box when all leaders exit), `LingerProcess` (cleaning up helper processes when primary processes finish), triggers `OnBoxTerminate=` hooks when all box processes exit (`SBIE1418`), and performs `AutoDelete=y` cleanup. `emptyBox()` and `deleteBox()` run `OnBoxDelete=` hooks (`SBIE1419`) prior to purging contents, while `terminateAll()` respects per-box `ExcludeFromTerminateAll=y` (`SBIE1420`) and `appendSbieMessage()` filters suppressed global/per-box `HideMessage=` alert codes.

### 3. Portable Box Archives (`caprivesands.box.v1`) & REA / MCP Bundles (`caprivesands.rea.diagnostic.v1`)
- `GET /api/boxes/:id/export` and `POST /api/boxes/import` package and restore portable sandbox profiles and confined box files safely via `assertSafeId` and `assertConfinedPath`. Exports resolve every file through `assertConfinedRealPath` and report `skippedFiles` (size cap or link policy) instead of dropping files silently.
- `GET /api/system/diagnostic-bundle` outputs a self-contained JSON report containing host capabilities, active `Sandboxie.ini`, box policies, live processes, trace events, SBIE messages, API logs, and recovery records for automated troubleshooting or MCP/REA evidence workflows.

### 4. Isolation Planning (`server/isolation.ts`)
- `detectIsolationCapabilities()` probes the host and starts a trivial command through the backend; a backend that is installed but cannot start is reported as unavailable. `selectBackend()` picks the backend that can actually confine a child (`seatbelt`, `bubblewrap`, `sandboxie`, or `none`). `unshare` is reported as a host capability only — it is never claimed as an active engine.
- `planIsolation()` returns the command line for a launch plus `enforced` / `notEnforced` directive lists. `spawnProcess()` launches `plan.bin` with `plan.args` and stores both lists on the process record.
- macOS: a generated SBPL profile (`(allow default)`, `(deny file-write*)`, allow the canonical box root, `(deny network*)` or per-port `network-outbound` denies, `(deny file-read* file-write* …)` for `ClosedFilePath`). Seatbelt is last-match-wins, so denies are emitted after allows.
- Linux: `bwrap --ro-bind / / --bind <boxRoot> <boxRoot> --dev /dev --proc /proc [--unshare-net] [--tmpfs <closed dir>] --chdir <sandbox home> -- <command>`.
- Windows: `Start.exe /box:<Box> <command>` when Sandboxie-Plus is installed. Box rules are not visible to the driver, so they are reported as not enforced.
- `buildLauncherScript()` reuses the same profile/argument builder so exported shortcuts confine the program the same way the engine does.

### 5. Input Validation (`server/validation.ts`)
- `validateBoxOptionsPatch()` is the strict path for `PATCH /api/boxes/:id/options`: unknown keys, wrong types, out-of-range numbers, malformed rule objects and values containing line breaks (which would inject `Sandboxie.ini` sections) are rejected with `400`.
- `coerceBoxOptions()` is the repair path for `state.json` and imported bundles: any value that fails validation falls back to the preset default, so a hand-edited file cannot stop the engine from starting.
- `coerceGlobalSettings()` applies the same idea to global settings.

### 6. Tests (`tests/backend/`)
- `node --test` suite run through `tsx` (`npm test`): HTTP surface (loopback bind, Host/Origin guard, SPA fallback, JSON errors, input bounds), engine security (symbolic-link escapes, FIFO handling, option validation, export accounting), engine lifecycle (SIGKILL escalation, trace switch, reset, corrupt state, INI round-trip) and isolation (write confinement, network policy, `ClosedFilePath`, `NoSecurityIsolation`, probe honesty). Isolation tests skip themselves when the host has no kernel backend.
