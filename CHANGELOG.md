# Changelog

All notable changes to **CapriveSands** are documented in this file.

## [Unreleased]

### Added
- **Kernel-backed isolation**: sandboxed processes are now launched through the detected backend (macOS Seatbelt `sandbox-exec`, Linux `bubblewrap`, Windows Sandboxie-Plus `Start.exe`) with writes confined to the box root, network denial for `AllowNetworkAccess=n`, read/write denial for resolvable `ClosedFilePath` rules and per-port `NetworkAccess` Block rules. Launcher scripts use the same confinement.
- **Enforcement reporting**: every process record carries `isolationBackend`, `isolationEnforced` and `isolationNotEnforced`; `POST /api/system/service` reports `connected: false` when no backend exists.
- **Backend regression suite** (`npm test`, `tests/backend/`) covering the HTTP surface, engine security, lifecycle and isolation.
- **Host/Origin guard** in `server.ts` (DNS rebinding) and JSON error responses for unknown API paths and malformed bodies.

### Fixed
- The SPA fallback route used Express 5 syntax (`/{*splat}`) on Express 4 and never matched, so every deep link returned `404`.
- The API listened on `0.0.0.0` without authentication; it now binds to `127.0.0.1` unless `HOST` is set.
- Symbolic links planted inside a box could expose host files through preview, download, recovery and export; these paths now resolve with `realpathSync.native` and re-check containment. Listings use `lstat`, so a broken link no longer breaks box listings, and a FIFO can no longer block the preview endpoint.
- Unvalidated `PATCH /api/boxes/:id/options` payloads could corrupt engine state and `Sandboxie.ini` (including newline injection and a persisted start-up failure); options are now validated strictly and persisted state is repaired on load.
- `terminate` never escalated to `SIGKILL` because it tested `child.killed`, which is true as soon as a signal is sent; a process ignoring `SIGTERM` survived.
- `EnableTraceLogging` was stored and displayed but never read; traces are no longer recorded while it is off.
- `DELETE /api/logs?kind=messages&boxId=…` cleared every box's messages.
- Configuration reset left global settings unchanged and orphaned box/snapshot directories on disk.
- An unreadable `state.json` was silently overwritten with seed data; it is now preserved as `state.json.corrupt-*`. State and INI writes use a temp-file-and-rename replacement.
- `RecoveryFolder` in `Sandboxie.ini` was written but never parsed, and recovery ignored the configured folder.
- The `blocked-ssh` and `network-check` probes printed canned results and logged denials that never happened; they now attempt the operation and record the observed outcome.
- Box listings and process metrics walked every box and spawned two blocking `ps` calls per poll; results are cached briefly and invalidated on every mutation and on process exit.
- A port already in use left the server promise pending and crashed the process instead of rejecting.
- `npm install` failed with an `esbuild` peer conflict (Vite 8 requires `^0.27 || ^0.28`, the root pinned `^0.25`), and no lockfile was committed for `npm ci`.
- Suspend/resume on Windows reported success without suspending the process.

## [1.0.0] — 2026-12-08

### Added
- **SandMan Console UI**: Monochrome Qt Fusion gray desktop interface (`MenuBar`, `ActionToolbar`, `SandboxTreeTable`, resizable `BottomDock`, `StatusBar`) with Dark and Light theme support and `Simple` / `Advanced` view switching.
- **Programs & Files Tree Modes**: Toggle main sandbox tree between active/exited processes (`Programs`) and virtualized box artifacts (`Files`) with inline Copy Recovery and Delete controls.
- **Sandbox Lifecycle & Process Control**: Create, duplicate, rename, enable/disable, hide/reveal (`BoxHidden=y` + `View -> Show Hidden Sandboxes`), protect from bulk termination (`ExcludeFromTerminateAll=y`), suspend/resume live sandboxed processes (`SIGSTOP`/`SIGCONT`), empty, export/import (`caprivesands.box.v1` JSON archive), and delete sandboxes with `Standard Box`, `Security-Hardened` (`ClosePrintSpooler=y`), `Privacy-Enhanced` (`UsePrivacyMode=y`), and `App Compartment` (`NoSecurityIsolation=y`) presets.
- **Custom RunCommands, Lifecycle Hooks & Quick Launchers**: Per-box `AutoExec=` first-start initialization hooks, `OnBoxTerminate=` (`SBIE1418`) and `OnBoxDelete=` (`SBIE1419`) lifecycle triggers, custom `RunCommand=` editor and context menu execution, SandMan quick-run presets (`Run Web Browser`, `Run Email Reader`, `Run Command Shell`), and Windows (`.bat`), macOS (`.command`), and Linux (`.desktop`) shortcut generation.
- **Sandbox Options, Granular Firewall & Live `Sandboxie.ini`**: 14-panel settings modal with unsaved-changes guard covering resource rules (`OpenFilePath`, `ClosedFilePath`, `ReadFilePath`, `WriteFilePath`, `NormalFilePath`, `OpenPipePath`, `OpenKeyPath`, `ClosedKeyPath`, `OpenIpcPath`, `ClosedIpcPath`, `OpenClsid`, `ClosedRT`, `OpenWinClass`), concurrent `ProcessLimit=` caps (`SBIE2214`), `NotifyStartRunAccessDenied=y/n`, `SeparateUserFolders=y/n`, `UsePrivacyMode=y/n`, `AllowRawDiskRead=y/n`, `ClosePrintSpooler=y/n`, global & per-box `HideMessage=` alert code suppression, granular `NetworkAccess=` WFP/port firewall rule builder (`Program,Allow|Block;Port=...;Protocol=...;Address=...` + quick SMB port block `137-139,445`), proxy/DNS settings, file migration controls (`CopyLimitKb`, `CopyMode`, `CopyLimitSilent`, `PromptForFileMigration`), forcing/program controls (`DisableForcedPrograms`, `DisableForceRules`, `ForceProcess`, `ForceFolder`, `ForceChildren`, `LeaderProcess`, `LingerProcess`), Start/Run allowlist/blocklist policies, `ForceMarkOfTheWeb`/`ForceUsbDrives` automation, `EditAdminOnly=y` config lock, tracing flags, and disk reload (`Reload Configuration`).
- **Snapshots & Quick Recovery**: Incremental filesystem/registry snapshot capture, rename, restore, and delete alongside Copy/Move recovery and audit history.
- **Diagnostics & REA/MCP Export**: `Sbie Messages`, `Resource Monitor` (1-click Allow/Block rules), `Recovery Log`, `Trace Log`, `API Log`, `Box Explorer`, `SbieSvc` service verification modal, and structured `caprivesands.rea.diagnostic.v1` JSON diagnostic bundle export.
- **Electron Desktop Packaging**: Hardened `electron/main.mjs`, `electron/preload.cjs`, tray integration, global `Ctrl/Cmd+Shift+X` terminate-all shortcut, and `electron-builder.json` targets for macOS, Windows, and Linux.
