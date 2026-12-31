# AGENT.md — {{GAME_TITLE}} (Godot 4.3+ Multiplayer Jam Starter)

Welcome, AI coding assistant! You are helping build **{{GAME_TITLE}}** for **Friday Builds** (a private weekly game jam).

## This Week's Jam Context
- **Theme:** {{JAM_THEME}}
- **Brief / Description:** {{JAM_DESCRIPTION}}
- **Deadline:** {{JAM_DEADLINE}}
- **Rules:**
{{JAM_RULES}}

## Engine & Multiplayer Architecture
- **Engine:** Godot **4.3+** (GDScript 2.0 — **DO NOT** write Godot 3 syntax like `Spatial`, `KinematicBody`, `puppet/remote`, or `yield`)
- **Multiplayer:** Godot High-Level Multiplayer (`ENetMultiplayerPeer`, `MultiplayerSpawner`, `MultiplayerSynchronizer`) with **UPnP auto port-forwarding** (`UDP 7777`) built into the `NetworkManager` autoload. Also works over LAN, Tailscale/ZeroTier, or Solo mode!

## Project Structure
- `project.godot` — Configured with `NetworkManager` autoload and WASD/Arrow + Space input map
- `scripts/NetworkManager.gd` — Autoload handling Solo, Host (with automatic UPnP port mapping), Join by IP, and synced `players` roster
- `scenes/Main.tscn` & `scripts/Main.gd` — Starter 3D arena, `MultiplayerSpawner`, and Host/Join/Solo Lobby UI (`Esc` toggles menu)
- `scenes/Player.tscn` & `scripts/Player.gd` — Authority-checked `CharacterBody3D` with `MultiplayerSynchronizer` replicating `position` & `rotation`
- `export_presets.cfg` — Ready-to-export **Windows Desktop (x86_64)** preset targeting `build/win64/{{GAME_SLUG}}.exe`

## GDScript 2.0 Multiplayer Rules (Follow Strictly)
1. **Use Godot 4 annotations**: `@export`, `@onready`, `@rpc("any_peer", "call_local", "reliable")`, `super()`, `await`.
2. **Always check authority** before reading input or moving a player: `if not NetworkManager.is_solo and not is_multiplayer_authority(): return`.
3. **Spawned scenes** must be added to `MultiplayerSpawner._spawnable_scenes` in `Main.tscn` (or spawned by the server under `Players`).
4. **Testing multiplayer locally**: In Godot Editor, click **Debug → Customize Run Instances → Enable Multiple Instances (2)**, then press **F5**! Click **Host Game** in window 1 and **Join** (`127.0.0.1`) in window 2.

## Exporting & Deploying to Friday Builds (One Click)
1. In Godot Editor: **Project → Export → Windows Desktop → Export Project** into `build/win64/` (creates `{{GAME_SLUG}}.exe`).
2. Open **Friday Builds** → **This Week** → **Deploy Your Game**.
3. Click **Choose Game Folder**, pick `build/win64/` (`{{GAME_SLUG}}.exe` is auto-detected), and click **Publish Build**.
