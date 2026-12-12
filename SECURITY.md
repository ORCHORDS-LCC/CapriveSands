# Security Policy

## Security Model & Hardening Controls

CapriveSands is designed with defense-in-depth across its backend engine, web server, and Electron desktop shell:

### 1. Process Execution Isolation (`server/sandboxEngine.ts`, `server/isolation.ts`)
- **Kernel-Backed Confinement**: When a backend exists, the child is launched through it — `/usr/bin/sandbox-exec` with a generated Seatbelt profile on macOS, `bwrap` on Linux, `Start.exe /box:<Box>` on Windows. The profile/argument list confines writes to the box root, denies the network when `AllowNetworkAccess=n` (IP traffic and every socket outside the box; a socket inside the box root stays usable so a program can still talk to itself), denies reads and writes for resolvable `ClosedFilePath` rules, and blocks the ports of `NetworkAccess` Block rules.
- **Honest Reporting**: `isolationBackend` names the backend that actually confined the process. `isolationEnforced` / `isolationNotEnforced` list the directives that were and were not applied, so a detected-but-unused backend (for example `unshare`) is never presented as active isolation. `POST /api/system/service` reports `connected: false` when no backend exists.
- **NoSecurityIsolation**: Boxes with `NoSecurityIsolation=y` run unconfined by design; this is reported per process.
- **Zero Shell Execution**: Sandboxed processes are always launched via Node `spawn(bin, args, { shell: false })`. Shell metacharacter injection is prevented by explicit argument tokenization and `shell: false`.
- **Executable Allowlist & Start/Run Policy**: Only vetted runtime binaries in `ALLOWED_EXECUTABLES` may spawn, layered beneath per-box `StartRunMode` (`allow-only` / `block-listed`) enforcement. Because `sh`, `node` and `python3` are allowlisted, the allowlist alone is not a security boundary; the kernel backend is.
- **Zero-Secret Child Environment**: Child processes receive a stripped environment containing only confined sandbox directories (`HOME`, `TMPDIR`, `TEMP`, `SANDBOXIE_BOX`, `SANDBOXIE_ROOT`, `SANDBOXIE_DOWNLOADS`, `SANDBOXIE_DOCUMENTS`) and network policy variables (`HTTP_PROXY`/`HTTPS_PROXY`). Host API keys and environment secrets are never forwarded.
- **Chromium-Based Programs**: A Chromium or Electron program cannot initialise its own sandbox inside a box, so it has to be started with `--no-sandbox`; on macOS a program resolves `~` from the user database instead of `HOME`, so it also needs `--user-data-dir` inside the box. The child environment sets `MAC_CHROMIUM_TMPDIR` to the box temp directory. A launch that fails for one of these reasons is reported as `SBIE1310`.
- **Termination**: `SIGTERM` is followed by `SIGKILL` when the child has not exited; the escalation keys off the observed exit state, not `child.killed`.

### 2. Filesystem & Identifier Confinement
- **Identifier Validation**: Box IDs, names, INI sections, and snapshot IDs are strictly validated against `/^[a-zA-Z0-9_-]{1,64}$/`.
- **Path Traversal Prevention**: All filesystem reads, writes, snapshots, file previews, and recoveries pass through `assertConfinedPath()`, verifying canonical resolved paths stay strictly inside their designated box/snapshot/recovery root.
- **Symbolic Link Confinement**: Previews, downloads, recoveries and exports resolve the target with `fs.realpathSync.native()` and re-check containment (`assertConfinedRealPath()`), so a link planted by a sandboxed process cannot expose host files. Listings use `lstat` and skip links and special files; only regular files can be previewed (a FIFO can no longer block the server).
- **Recovery Destination**: Recovered files go to the configured `RecoveryFolder` (or `.sandboxman/recovered/<Box>`), and an existing entry — including a dangling link — is never overwritten.
- **Protected Boxes**: `DefaultBox` cannot be renamed or deleted, and boxes marked `NeverDelete=y` reject deletion or purge requests.

### 3. HTTP Surface (`server.ts`)
- The API binds to `127.0.0.1` unless `HOST` is set explicitly.
- While bound to loopback, requests whose `Host` header is not a loopback name or an IP literal are rejected with `403` (DNS rebinding), and mutating requests carrying a foreign `Origin` are rejected as well. A deliberate non-loopback bind opts out of that guard; `ALLOWED_HOSTS` restricts an exposed server to specific names.
- Unknown `/api` paths answer with JSON `404`; unexpected operating-system failures answer with a generic `500` and are logged server-side.
- State and `Sandboxie.ini` are written with a temp-file-and-rename replacement, and an unreadable state file is preserved as `state.json.corrupt-*` instead of being overwritten with seed data.

### 3. Electron Desktop Hardening (`electron/main.mjs`, `electron/preload.cjs`)
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, and `allowRunningInsecureContent: false`.
- External popups are denied via `setWindowOpenHandler(() => ({ action: 'deny' }))` and cross-origin navigation is blocked on `will-navigate`.
- Preload IPC (`caprivesands:reveal-path`) confines shell reveal requests strictly within `.sandboxman/recovered/`.

### 4. HTTP Security Headers (`server.ts`)
- `X-Powered-By` header disabled.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cross-Origin-Resource-Policy: same-origin` enforced on all responses.

## Reporting a Vulnerability

If you discover a security issue, please report it privately with reproduction steps and affected versions rather than opening a public issue immediately. Include relevant logs or diagnostic bundle snippets (redacting any local host paths if sensitive).
