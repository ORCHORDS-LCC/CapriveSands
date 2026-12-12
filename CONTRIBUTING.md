# Contributing to CapriveSands

Thank you for your interest in contributing to **CapriveSands**.

## Development Environment

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Start the local web + API server:**
   ```bash
   npm run dev
   ```
3. **Run in Electron (optional desktop mode):**
   ```bash
   npm run electron:dev
   ```

## Coding & UI Standards

- **TypeScript Strictness**: Keep shared types synchronized across `server/types.ts` and `src/types.ts`.
- **Visual Consistency**: Maintain the neutral monochrome **Qt Fusion gray** palette across light and dark modes (no unrequested accent colors) and preserve full keyboard/modal accessibility.
- **No Native Browser Popups**: Use in-app modals (`ConfirmModal`, etc.) instead of `window.alert`, `window.confirm`, or `window.open`.
- **Security Baseline**:
  - Never enable `shell: true` when spawning child processes.
  - Confine all box, snapshot, and recovery paths through `assertConfinedPath()` and `assertSafeId()`, and resolve reads, downloads, recoveries and exports through `assertConfinedRealPath()` so a symbolic link planted inside a box cannot reach host files.
  - Never pass host secrets (`process.env`) into sandboxed child environments.
  - Keep Electron `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
  - Keep the API on loopback unless `HOST` is set deliberately, and keep the Host/Origin guard in `server.ts` (DNS rebinding).
  - Report the isolation backend that actually confines the child; do not claim a backend that is only detected.

## Pre-PR Verification Checklist

Before opening a pull request, ensure the following pass cleanly:

```bash
npm run lint
npm test
npm run build
```

1. Verify API and UI flows (box create/rename/duplicate/delete, options & `Sandboxie.ini` round-trip, snapshots, recovery, and diagnostic bundle export).
2. Clean up any temporary test sandboxes before committing.
