# Weekly Jam Workflow Guide

Friday Builds is designed around a lightweight, low-friction weekend jam cadence for two friends (and scales cleanly to small private groups).

## 1. One-Time GitHub Setup

1. **Create a shared private GitHub repository** (for example, `your-group/friday-builds-config`) with an initial `main` branch.
2. **Authenticate in Friday Builds (`Settings → GitHub authentication`)**:
   - **Personal Access Token (recommended for two friends)**: Create a fine-grained or classic GitHub PAT with `repo` and `read:user` scopes, paste it into the token field, and sign in. The token is encrypted immediately with Windows DPAPI (`safeStorage`) and never stored in plaintext.
   - **GitHub OAuth Device Flow**: Alternatively, register a GitHub OAuth App with Device Flow enabled, enter its Client ID, and authorize in your browser.
3. **Connect the shared config repository (`Settings → Shared jam configuration`)**:
   - Enter `owner`, `repo`, `branch` (`main`), and `filePath` (`friday-builds.json`), then click **Save repository** and **Sync now**.
   - On the first mutation (e.g. creating your first jam), Friday Builds automatically initializes `friday-builds.json` in the config repository.

> **Trying Friday Builds without GitHub?** Keep **Demo Mode** enabled in Settings. You can test creating jams, registering repositories, installing `Signal Drift` v1.0.0 and `Ember Courier` v1.0.0, launching them, publishing a simulated `v1.1.0` update, updating in-place, and archiving jams completely offline.

## 2. Friday Evening — Kick Off the Jam

1. Open **Jam Manager** and click **Create jam**.
2. Set the jam **Title**, **Theme**, **Rules**, **Start & Deadline** timestamps, optional **Starter repository URL**, **Recommended engines**, and add both participating **Developers**.
3. Check **Set as the active jam** and submit.
4. Both developers create their individual GitHub game repositories (from scratch or using the starter template), then register each repository under **Jam Manager → Register a game** using **Discover Repo** to auto-fill metadata.
5. The **Dashboard** immediately shows the featured jam hero banner, live countdown timer, participating developers, and both active game projects.

## 3. Saturday — Build, Commit & Post Devlogs

1. Open **Workspaces** and select your game's tab.
2. Link your **Local project folder** for one-click access to your workspace on disk.
3. Update your project **Status** (`Concept` → `In Progress` → `Playable` → `Submitted`), refine the description or screenshots, and post short **Devlogs** so your friend can follow along.
4. Click **Refresh** anytime to pull the latest GitHub commits and releases from either repository.

## 4. Sunday — Publish, Playtest & Patch

1. Tag your first playable build (`v1.0.0`) and publish a Windows `.zip` + `friday-builds.manifest.json` via GitHub Releases (manually or via `docs/github-actions/publish-windows-build.yml`).
2. Both friends open **Game Library**, click **Install**, watch download/verification/extraction progress, and click **Play**.
3. Need a quick post-jam balance fix or bug patch? Push tag `v1.1.0`. Friday Builds detects the newer semantic version automatically, highlights **Update to v1.1.0**, atomically swaps the build in place, and preserves your play history.

## 5. Wrap Up — Archive Into the Permanent Library

1. Open **Jam Manager** and click **Archive jam**.
2. Archiving closes the weekly jam and moves it to **Previous Jam History** on the Dashboard.
3. Every game from the archived jam stays permanently in **Game Library**—installed builds stay playable, uninstalled games remain downloadable from their GitHub Releases, and nothing is ever lost.
