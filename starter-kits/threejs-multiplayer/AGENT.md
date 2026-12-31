# AGENT.md — {{GAME_TITLE}} (Three.js + Multiplayer Jam Starter)

Welcome, AI coding assistant! You are helping build **{{GAME_TITLE}}** for **Friday Builds** (a private weekly game jam).

## This Week's Jam Context
- **Theme:** {{JAM_THEME}}
- **Brief / Description:** {{JAM_DESCRIPTION}}
- **Deadline:** {{JAM_DEADLINE}}
- **Rules:**
{{JAM_RULES}}

## Tech Stack
- **Engine:** Three.js (`three`) + TypeScript + Vite (`base: './'` for standalone Windows/HTML5 launch)
- **Multiplayer:** Zero-server peer-to-peer WebRTC via **PeerJS** (`src/network.ts`) — Host generates a 4-letter Room Code; friends join with the code. Also works in Solo mode.

## Project Structure
- `index.html` — Canvas + minimal Lobby/HUD overlay
- `src/style.css` — Dark-themed HUD & Lobby styling
- `src/network.ts` — `NetworkClient` (Host/Join room codes, player position sync, custom `sendGameEvent(name, payload)`)
- `src/main.ts` — Three.js scene, lighting, player controller, camera, and main `tick()` loop

## How to Run & Build
```bash
npm install
npm run dev      # Start local dev server (open 2 tabs to test Host + Join!)
npm run build    # Typecheck and output playable build to dist/
```

## Deploying to Friday Builds (One Click — No Git Required!)
1. Run `npm run build` to produce the `dist/` folder.
2. Open **Friday Builds** → **This Week** → click **Deploy Your Game**.
3. Click **Choose Game Folder**, select the `dist/` folder (`index.html` will be auto-detected), and click **Publish Build**.

## Guidelines for Extending This Starter
1. **Keep `vite.config.ts` `base: './'`** and avoid absolute `/asset.png` URLs — always load assets with relative `./` paths or ES imports so `dist/index.html` works offline when launched from Friday Builds.
2. **Multiplayer state**: Put continuous state (positions, health, scores) on `PlayerState` in `src/network.ts`, and discrete actions (attacks, pickups, round start/end) through `network.sendGameEvent(name, payload)`. The Host relays all events to connected peers.
3. **Keep scope jam-sized**: Aim for a tight 3–10 minute playable loop with clear start/end states, sound effects (Web Audio API needs zero asset downloads!), and crisp visual feedback.
4. **Test multiplayer locally**: Open two browser windows at `http://localhost:5174`, click **Host Room** in one, and paste the 4-letter code into **Join** in the other.
