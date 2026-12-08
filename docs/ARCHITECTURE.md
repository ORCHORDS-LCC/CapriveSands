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
- `GET /api/boxes/:id/export` and `POST /api/boxes/import` package and restore portable sandbox profiles and confined box files safely via `assertSafeId` and `assertConfinedPath`.
- `GET /api/system/diagnostic-bundle` outputs a self-contained JSON report containing host capabilities, active `Sandboxie.ini`, box policies, live processes, trace events, SBIE messages, API logs, and recovery records for automated troubleshooting or MCP/REA evidence workflows.
