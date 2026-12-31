# AGENT.md — {{GAME_TITLE}} (2D HTML5 Canvas + Multiplayer + Menu Template)

Welcome, AI coding assistant! You are helping build **{{GAME_TITLE}}** for **Friday Builds** (a private weekly game jam).

## This Week's Jam Context
- **Theme:** {{JAM_THEME}}
- **Brief / Description:** {{JAM_DESCRIPTION}}
- **Deadline:** {{JAM_DEADLINE}}
- **Rules:**
{{JAM_RULES}}

## What’s Already Built In
- **2D Canvas Fixed-Timestep Loop** (`src/main.ts`): Smooth 60fps arena with WASD/Arrows movement, Space dash, screen shake, and collectible scoring.
- **Full Reusable Menu System** (`index.html` + `src/main.ts`):
  - **Title Screen** (Play Solo / Host Lobby / Join Lobby / Settings / Fullscreen)
  - **Pause Menu** (`Esc` — Resume / Settings / Back to Title)
  - **Settings Screen** (`src/settings.ts` — persisted Master Volume, SFX Volume, Screen Shake)
  - **Game Over / Scoreboard Screen** (Play Again / Main Menu)
- **Zero-Asset Procedural Audio** (`src/audio.ts`): Web Audio API synth cues (`playClick`, `playDash`, `playPickup`, `playHit`, `playWin`) — add new SFX with zero audio files required!
- **Friday Builds Direct-Join Multiplayer** (`src/network.ts`): PeerJS 4-letter Room Codes AND automatic `?mode=host|join&room=XXXX&name=Player` query-param handling so clicking **Host Lobby** or **Join Lobby** inside Friday Builds connects automatically!

## Commands
```bash
npm install
npm run dev      # Local dev server (open 2 tabs to test multiplayer!)
npm run build    # Typecheck & bundle dist/ for Friday Builds
```

## Deploying to Friday Builds (One Click)
1. Run `npm run build`.
2. Open **Friday Builds → This Week → Deploy Your Game**.
3. Click **Choose Game Folder**, pick `dist/`, optionally add a cover image, and click **Publish Build**.
