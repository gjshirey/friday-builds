# Friday Builds — System Architecture & Interface Contracts

## 1. Architectural Overview

Friday Builds is a lightweight, Windows-first desktop game jam launcher built on **Electron + React + TypeScript**, using **GitHub** as its sole backend and source of truth.

```
┌────────────────────────────────────────────────────────────────────┐
│  Renderer Process (React + TypeScript + Tailwind CSS)              │
│  - Unprivileged sandbox, contextIsolation: true, no Node APIs      │
│  - Communicates solely via window.fridayBuilds (contextBridge)     │
│  - Never receives or stores GitHub authentication tokens           │
└───────────────────────────────┬────────────────────────────────────┘
                                │ Typed IPC (src/shared/ipc/channels.ts)
┌───────────────────────────────▼────────────────────────────────────┐
│  Main Process (Electron / Node.js)                                 │
│  ├─ IPC Layer (src/main/ipc/)                                      │
│  ├─ Core Services (src/main/services/)                             │
│  │   ├─ AuthService + ISecretStore (Electron safeStorage / DPAPI)  │
│  │   ├─ GitHubClient (REST API v3, Device Flow, ETag caching)      │
│  │   ├─ JamService (IJamBackendService, config repo sync + demo)   │
│  │   └─ Atomic JSON Stores (Settings, InstalledGames, Cache)       │
│  └─ Build Distribution (src/main/services/distribution/)           │
│      ├─ DownloadManager (HTTPS + redirect auth stripping + fixture)│
│      ├─ SafeZipExtractor (Zip Slip, symlink, size/count guards)    │
│      ├─ GameInstaller (manifest validation, atomic swap/update)    │
│      └─ GameLauncher (child_process spawn, PID/playtime tracking)  │
└────────────────────────────────────────────────────────────────────┘
```

## 2. Backend Abstraction & GitHub Source of Truth

All jam/game data access goes through `IJamBackendService` (`src/shared/contracts/services.ts`):
- **Shared Jam Config Repository**: Stores `friday-builds.json` validated against `jamConfigDocumentSchema` (`src/shared/schemas/index.ts`).
- **Individual Game Repositories**: Discovered via GitHub REST API (`/repos/{owner}/{repo}`, `/commits`, `/releases`).
- **Release Distribution**: Each GitHub Release publishes:
  1. A Windows `.zip` build archive containing `friday-builds.manifest.json` (at archive root or single top-level folder) and the game binary/assets.
  2. Optional standalone `friday-builds.manifest.json` asset for pre-download inspection and SHA-256 verification.
- **Local Mode**: Starts on a clean slate with zero pre-seeded accounts or dummy games; builds deployed locally are stored under `<userDataDir>/local-builds/` and installed via `local-build://` through the exact same checksum, safe extraction, install, launch, and update pipeline.

## 3. Security Model

- **Zero plaintext secrets**: GitHub tokens are encrypted via Electron `safeStorage` (Windows DPAPI) and stored as base64 ciphertext in `userData/secrets.enc.json`. When `safeStorage` is unavailable (e.g. headless test runner), an explicit in-memory store is used and never written to disk.
- **No renderer credential exposure**: `IAuthService.getToken()` is main-process-only and never returned by any IPC handler.
- **Redirect auth hygiene**: `DownloadManager` uses manual redirect handling and strips `Authorization` headers whenever a redirect leaves `api.github.com` / `github.com` (required for GitHub Release presigned S3/Azure URLs).
- **Safe archive extraction**:
  - Rejects any ZIP entry containing `..`, leading `/` or `\`, Windows drive letters (`C:`), or null bytes.
  - Verifies resolved output path strictly starts with `targetDir + path.sep`.
  - Rejects POSIX symlinks (`(unixPermissions & 0o170000) === 0o120000`).
  - Enforces max total uncompressed size (default 2 GB) and max entry count (default 10,000) against zip bombs.
  - Validates `friday-builds.manifest.json` with `releaseManifestSchema` and verifies the declared executable exists inside the extracted directory.
- **Electron hardening**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, and URL scheme allowlist (`https:`, `http:`) on `shell.openExternal`.

## 4. Explicit File Ownership (Parallel Agent Delegation)

- **Shared Foundation (Orchestrator)**: `package.json`, build configs, `src/shared/**`, `docs/ARCHITECTURE.md`
- **Agent 1 — Frontend & Design**: `src/renderer/**`, `tests/renderer/**`
- **Agent 2 — GitHub & Jam Services**: `src/main/services/storage/**`, `src/main/services/github/**`, `src/main/services/jam/**`, `src/main/services/index.ts`, `tests/services/**`
- **Agent 3 — Desktop & Build Distribution**: `src/main/services/distribution/**`, `src/main/ipc/**`, `src/main/index.ts`, `src/preload/index.ts`, `fixtures/sample-game/**`, `scripts/build-fixtures.mjs`, `docs/github-actions/**`, `tests/distribution/**`

## 5. Sample Fixture Contract

All three layers share the constants in `src/shared/constants/fixtures.ts`:
- `signal-drift` (`v1.0.0` -> `fixture://signal-drift-win64-v1.0.0.zip`, `v1.1.0` -> `fixture://signal-drift-win64-v1.1.0.zip`)
- `ember-courier` (`v1.0.0` -> `fixture://ember-courier-win64-v1.0.0.zip`)
