# Friday Builds

**Friday Builds** is a private, Steam-inspired desktop game jam launcher built with **Electron, React, and TypeScript**, using **GitHub** as its lightweight backend and source of truth.

Friends can run weekly game jams, track active projects and devlogs, publish engine-agnostic Windows builds through GitHub Releases, and install, update, launch, and permanently archive every completed game into a shared desktop library—with zero dedicated servers or databases.

## Highlights

- **Dashboard**: Featured active jam panel with live countdown timer, theme, rules, recommended engines, participating developers, active builds, and archived jam history.
- **Developer Workspaces**: Per-game tabs with GitHub commit & release feeds, status tracking, description & screenshot editing, devlogs, and one-click access to local project folders.
- **Jam Manager**: Create weekly jams, register developers and GitHub game repositories (with live repository discovery), and archive completed jams while permanently retaining their games in the library.
- **Game Library**: Permanent collection across all active and archived jams with search, install/update filters, streaming download progress, SHA-256 verification, safe ZIP extraction, launching, updates, and uninstall.
- **Secure & Lightweight**: GitHub credentials are encrypted via Electron's OS-backed `safeStorage` (Windows DPAPI) in the main process and are never stored in plaintext or exposed to the renderer.
- **Demo Mode Included**: Ships with sample jam data (`Signal Horizon` & `Clockwork Echoes`) and two playable Windows micro-game fixtures (`Signal Drift` v1.0.0 / v1.1.0 and `Ember Courier` v1.0.0) so you can exercise the full install → launch → update → archive workflow immediately offline.

## Quick Start (Development)

### Prerequisites

- **Windows 10/11 (x64)**
- **Node.js 20+** and **pnpm 10+**

### Setup & Run

```powershell
# 1. Install dependencies (builds Electron and esbuild binaries)
pnpm install

# 2. Build the bundled playable sample game ZIP fixtures & SHA-256 manifests
pnpm run build:fixtures

# 3. Launch Friday Builds in development mode (Vite HMR + Electron)
pnpm run dev
```

### Verification Commands

```powershell
pnpm run typecheck    # TypeScript strict check (renderer + main/preload/tests)
pnpm run lint         # ESLint across src/, tests/, and scripts/
pnpm test             # Vitest unit, security, service, and full E2E workflow suite
pnpm run build        # Production renderer + Electron main/preload bundles
pnpm run package:win  # Build Windows NSIS installer into release/
```

## Architecture & Documentation

- [Architecture & Interface Contracts](docs/ARCHITECTURE.md) — Process boundaries, `IJamBackendService` abstraction, security model, and IPC contracts.
- [Build Publishing & Release Manifest Guide](docs/BUILD_PUBLISHING.md) — `friday-builds.manifest.json` specification, ZIP safety checks, and engine-agnostic GitHub Actions examples (`docs/github-actions/`).
- [Weekly Jam Workflow Guide](docs/WEEKLY_JAM_WORKFLOW.md) — Setting up the shared GitHub config repository, authenticating, running a weekly jam, publishing updates, and archiving jams.

## Project Layout

```text
src/
  shared/        # Domain types, Zod schemas, IPC contracts, semver & fixture constants
  main/
    index.ts     # Hardened Electron BrowserWindow & lifecycle bootstrap
    ipc/         # Strict IPC handlers + Electron safeStorage secret store
    services/
      storage/   # Atomic JSON persistence (settings, installed games, metadata cache)
      github/    # GitHub REST API v3 client, PAT & OAuth Device Flow auth
      jam/       # Jam backend service, mutations, config repo sync & sample data
      distribution/ # Download manager, safe ZIP extractor, installer & game launcher
  preload/       # Sandboxed contextBridge exposing window.fridayBuilds
  renderer/      # React + Tailwind dark-charcoal gaming launcher UI
fixtures/        # Original playable sample Windows games (Signal Drift & Ember Courier)
docs/            # Architecture, publishing, weekly jam guides & GitHub Actions templates
tests/           # Unit, security, service, renderer & full E2E workflow tests
```

## Security Notes

- **Encrypted credentials**: GitHub Personal Access Tokens and Device Flow tokens are encrypted via Electron `safeStorage` and stored only in `userData/secrets.enc.json`. The renderer clears token inputs immediately on submit and never receives tokens over IPC.
- **Redirect auth hygiene**: Private GitHub Release asset downloads strip `Authorization` headers automatically when redirected off `api.github.com` / `github.com`.
- **Safe ZIP extraction**: Raw ZIP Central Directory and Local File Headers are inspected before extraction to block Zip Slip traversal, POSIX symlinks, case-colliding entries, and zip bombs.
