# Security Policy

## Security Model & Hardening Controls

CapriveSands is designed with defense-in-depth across its backend engine, web server, and Electron desktop shell:

### 1. Process Execution Isolation (`server/sandboxEngine.ts`)
- **Zero Shell Execution**: Sandboxed processes are always launched via Node `spawn(bin, args, { shell: false })`. Shell metacharacter injection is prevented by explicit argument tokenization and `shell: false`.
- **Executable Allowlist & Start/Run Policy**: Only vetted runtime binaries in `ALLOWED_EXECUTABLES` may spawn, layered beneath per-box `StartRunMode` (`allow-only` / `block-listed`) enforcement.
- **Zero-Secret Child Environment**: Child processes receive a stripped environment containing only confined sandbox directories (`HOME`, `TMPDIR`, `TEMP`, `SANDBOXIE_BOX`, `SANDBOXIE_ROOT`, `SANDBOXIE_DOWNLOADS`, `SANDBOXIE_DOCUMENTS`) and network policy variables (`HTTP_PROXY`/`HTTPS_PROXY`). Host API keys and environment secrets are never forwarded.

### 2. Filesystem & Identifier Confinement
- **Identifier Validation**: Box IDs, names, INI sections, and snapshot IDs are strictly validated against `/^[a-zA-Z0-9_-]{1,64}$/`.
- **Path Traversal Prevention**: All filesystem reads, writes, snapshots, file previews, and recoveries pass through `assertConfinedPath()`, verifying canonical resolved paths stay strictly inside their designated box/snapshot/recovery root.
- **Protected Boxes**: `DefaultBox` cannot be renamed or deleted, and boxes marked `NeverDelete=y` reject deletion or purge requests.

### 3. Electron Desktop Hardening (`electron/main.mjs`, `electron/preload.cjs`)
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, and `allowRunningInsecureContent: false`.
- External popups are denied via `setWindowOpenHandler(() => ({ action: 'deny' }))` and cross-origin navigation is blocked on `will-navigate`.
- Preload IPC (`caprivesands:reveal-path`) confines shell reveal requests strictly within `.sandboxman/recovered/`.

### 4. HTTP Security Headers (`server.ts`)
- `X-Powered-By` header disabled.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cross-Origin-Resource-Policy: same-origin` enforced on all responses.

## Reporting a Vulnerability

If you discover a security issue, please report it privately with reproduction steps and affected versions rather than opening a public issue immediately. Include relevant logs or diagnostic bundle snippets (redacting any local host paths if sensitive).
