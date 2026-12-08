# CapriveSands

**CapriveSands** is a cross-platform Electron and Web sandbox management console modeled after [Sandboxie-Plus (`SandMan`)](https://sandboxie-plus.com/). It provides a neutral Qt Fusion-inspired desktop interface for creating isolated sandboxes, launching contained processes, managing incremental filesystem/registry snapshots, recovering artifacts, auditing access traces, and editing `Sandboxie.ini` live across **Windows**, **macOS**, and **Linux**.

---

## Key Features

- **Authentic SandMan Console Layout**:
  - Top menu bar (`File`, `Sandbox`, `View`, `Tools`, `Options`, `Help`), customizable action toolbar, searchable Sandbox/Process & File tree (`Programs` / `Files` mode toggle, `Simple` / `Advanced` views, `Show Hidden Sandboxes`, Light & Dark monochrome Qt Fusion themes), and resizable bottom diagnostics dock.
- **Box Presets, Export/Import & Lifecycle Management**:
  - Create, duplicate, rename, enable/disable, hide/reveal (`BoxHidden=y`), protect from bulk termination (`ExcludeFromTerminateAll=y`), empty, export/import (`.caprivesands-box.json` / `caprivesands.box.v1`), and delete boxes using `Standard Box`, `Security-Hardened` (`ClosePrintSpooler=y`), `Privacy-Enhanced` (`UsePrivacyMode=y`), and `App Compartment` (`NoSecurityIsolation=y`) presets.
  - Suspend & resume individual sandboxed processes (`SIGSTOP`/`SIGCONT`), per-box `AutoExec=` first-start initialization hooks, `OnBoxTerminate=` and `OnBoxDelete=` lifecycle triggers, custom `RunCommand=` menu entries, quick-run presets (`Run Web Browser`, `Run Email Reader`, `Run Command Shell`), and OS-specific shortcut/launcher generation (`.bat`, `.command`, `.desktop`).
- **Full Sandbox Options & `Sandboxie.ini` Sync**:
  - Interactive rules editor for `OpenFilePath`, `ClosedFilePath`, `ReadFilePath`, `WriteFilePath`, `NormalFilePath`, `OpenPipePath`, `OpenKeyPath`, `ClosedKeyPath`, `OpenIpcPath`, `ClosedIpcPath`, `OpenClsid`, `ClosedRT`, and `OpenWinClass`, plus unsaved-changes guard on close (`OptionsWindow` parity).
  - Concurrent `ProcessLimit=` caps (`SBIE2214`), `NotifyStartRunAccessDenied=y/n`, `SeparateUserFolders=y/n`, `UsePrivacyMode=y/n`, `AllowRawDiskRead=y/n`, `ClosePrintSpooler=y/n`, global and per-box `HideMessage=` alert code suppression, granular `NetworkAccess=` WFP/port firewall rules (`Program,Allow|Block;Port=...;Protocol=TCP|UDP|Any;Address=...`) with quick SMB port blocking (`137-139,445`), proxy/DNS settings, `ForceMarkOfTheWeb`, `ForceUsbDrives`, `EditAdminOnly` configuration lock, program & force control (`DisableForcedPrograms`, `DisableForceRules`, `ForceProcess`, `ForceFolder`, `ForceChildren`, `LeaderProcess`, `LingerProcess`), Start/Run allowlists/blocklists, file migration controls (`CopyLimitKb`, `CopyMode`, `CopyLimitSilent`, `PromptForFileMigration`), tracing flags, and bidirectional `Sandboxie.ini` read/write synchronization.
- **Snapshots & Quick File Recovery**:
  - Capture, rename, restore, and delete incremental box checkpoints.
  - Inspect virtualized artifacts inside each box and perform safe Copy or Move recovery to host recovery folders (`Quick Recovery` + recovery history log).
- **Live Telemetry & REA/MCP Diagnostic Bundle**:
  - Bottom diagnostic dock with `Sbie Messages`, `Resource Monitor` (one-click `Allow` / `Block` rule creation), `Recovery Log`, `Trace Log`, `API Log`, and `Box Explorer`.
  - Export structured `caprivesands.rea.diagnostic.v1` JSON evidence bundles for automated troubleshooting and MCP/REA inspection workflows.

---

## Cross-Platform Isolation Architecture

| Platform | Isolation Backend Detection | Launcher Export |
| --- | --- | --- |
| **Linux** | `bubblewrap` (`bwrap`) / Linux user & mount namespaces (`unshare`) + confined sandbox root | `.desktop` |
| **macOS** | Seatbelt (`sandbox-exec`) + confined sandbox root | `.command` |
| **Windows** | Sandboxie-Plus `SbieDrv.sys` / `Start.exe` detection + confined sandbox root | `.bat` |

> **Note:** On hosts without native kernel sandboxing enabled in the web preview environment, child processes still run strictly via `spawn(..., { shell: false })` inside confined sandbox directories with a stripped zero-secret environment and an explicit runtime executable allowlist.

---

## Quick Start

### Prerequisites

- **Node.js** `>= 20.x`
- **npm** `>= 10.x`

### Install Dependencies

```bash
npm install
```

### Run Web Console (Port 3000)

```bash
npm run dev
```

Open `http://127.0.0.1:3000`.

### Run Electron Desktop App

```bash
# Development mode
npm run electron:dev

# Production build + Electron start
npm run build
npm run electron:start
```

---

## Build & Package Installers

CapriveSands uses [`electron-builder`](./electron-builder.json) to package cross-platform desktop binaries:

```bash
# Type-check & lint
npm run lint

# Build frontend bundle
npm run build

# Unpacked directory build
npm run electron:pack

# Cross-platform installers (.dmg, .exe/nsis, .AppImage, .deb)
npm run electron:dist
```

---

## Project Structure

```text
├── electron/
│   ├── main.mjs             # Hardened Electron main process, tray, shortcuts & IPC
│   └── preload.cjs          # Strict contextBridge preload API
├── public/
│   └── sands-icon.svg       # Monochrome CapriveSands emblem
├── server/
│   ├── sandboxEngine.ts     # Sandbox lifecycle, INI sync, processes, snapshots & telemetry
│   └── types.ts             # Shared backend domain contracts
├── src/
│   ├── components/          # MenuBar, ActionToolbar, SandboxTreeTable, BottomDock, Modals
│   ├── api.ts               # Typed REST client
│   ├── App.tsx              # Main console state & layout orchestration
│   └── types.ts             # Frontend TypeScript interfaces
├── docs/
│   └── ARCHITECTURE.md      # Technical architecture & diagnostic bundle schema
├── server.ts                # Express API server + Vite/static entry point
└── electron-builder.json    # Desktop packaging targets (macOS, Windows, Linux)
```

---

## Security & Contributing

- Security model and hardened execution guarantees are documented in [`SECURITY.md`](./SECURITY.md).
- Contribution workflow and verification commands are documented in [`CONTRIBUTING.md`](./CONTRIBUTING.md).
- Licensed under the **Apache License 2.0** — see [`LICENSE`](./LICENSE).
