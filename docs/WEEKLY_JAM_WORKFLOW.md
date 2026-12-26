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

> **Starting locally without GitHub?** Click **Keep Working Locally** on **This Week**. You start with a completely clean slate and can create weeks, deploy local game folders or ZIPs, install/launch builds, and test voting right away.

## 2. Friday Evening — Pick the Theme & Kick Off the Week

1. Open **Voting → Next Week’s Theme** to pitch and upvote theme ideas, then click **Start Next Week with Top Theme** (or click **Start Week #1** directly on **This Week**).
2. Set the **Theme** and **Submission deadline** (optionally expand **Week details** for a brief and rules) and click **Start Week**.
3. **This Week** immediately updates with the featured theme hero and live countdown timer.

## 3. Weekend — Deploy a Game (No Git Required!)

1. Click **Deploy Your Game** on **This Week** (or **Deploy Update** from any game in the Library).
2. Click **Choose Game Folder** or **Choose .ZIP File**. Friday Builds automatically detects your `.exe`, `index.html`, or `.cmd` playable file.
3. Confirm the **Game title** and **Version** (`1.0.0`, or bumped `1.1.0` for updates) and click **Publish Build**.
   - When connected to GitHub, Friday Builds zips the build, generates `friday-builds.manifest.json` + SHA-256, uploads both to GitHub Releases on your shared jam repo (or an optional custom repo under *Advanced*), and updates `friday-builds.json` automatically.
   - Coders who prefer GitHub Actions can still publish via [`docs/github-actions/publish-windows-build.yml`](github-actions/publish-windows-build.yml) and track commits/devlogs under **Creator Tools → Workspaces**.

## 4. Sunday — Play, Vote & Crown Winners

1. Open **Library** (grouped by **Week / Theme**) to **Install**, **Update**, and **Play** every entry.
2. Open **Voting → Game Voting** to rate each entry 1–5 stars across **Overall**, **Theme Fit**, **Fun**, and **Art & Vibe** with optional notes. Category leaders and winners appear live in **Voting** and on each week header in **Library**.

## 5. Wrap Up — Archive Into the Permanent Library

1. Click **Archive Week** on **This Week** (or in **Voting**).
2. The week moves to **Past Weeks**, while every game, installed build, release, and vote stays permanently in the **Library** grouped by Week and Theme.
