# AGENT.md — {{GAME_TITLE}} (Unreal Engine 5 Multiplayer Jam Starter)

Welcome, AI coding assistant! You are helping build **{{GAME_TITLE}}** for **Friday Builds** (a private weekly game jam).

## This Week's Jam Context
- **Theme:** {{JAM_THEME}}
- **Brief / Description:** {{JAM_DESCRIPTION}}
- **Deadline:** {{JAM_DEADLINE}}
- **Rules:**
{{JAM_RULES}}

## Engine & Multiplayer Architecture
- **Engine:** Unreal Engine **5.4+** (Blueprint-friendly C++ foundation)
- **Multiplayer:** Listen Server hosting (`IpNetDriver`, UDP `7777`) + `OnlineSubsystemNull` pre-configured in `Config/DefaultEngine.ini`. Works over LAN, Tailscale/ZeroTier, or port-forwarded IP — and can optionally swap `DefaultPlatformService=Steam` (AppID `480` Spacewar) for Steam invites.

## Project Structure
- `FridayJamGame.uproject` — Enables `OnlineSubsystem`, `OnlineSubsystemNull`, and `EnhancedInput`
- `Config/DefaultEngine.ini` — Sets `UJamGameInstance`, `AJamGameMode`, and `IpNetDriver`
- `Source/FridayJamGame/JamGameInstance.h/.cpp` — Blueprint-callable `HostListenServer(MapPath, Port)`, `JoinByIPAddress(Address, Port)`, and `TravelToMap(MapPath)`
- `Source/FridayJamGame/JamGameMode.h/.cpp` — Seamless travel enabled (`bUseSeamlessTravel = true`)
- `Source/FridayJamGame/JamCharacter.h/.cpp` — Replicated character (`bReplicates = true`, `SetReplicateMovement(true)`, example `ServerSetDisplayName` RPC + `GetLifetimeReplicatedProps`)
- `scripts/package-windows.ps1` — One-command Windows Shipping packager

## UE5 Multiplayer Rules (Follow Strictly)
1. **Server is authoritative**: Never trust client-side damage, scoring, or pickups. Call a `UFUNCTION(Server, Reliable)` RPC or Blueprint `Run on Server` event, update a `Replicated` / `ReplicatedUsing=OnRep_*` property on the server, and let replication sync all clients.
2. **Blueprint + C++ split**: Put core networking helpers and replicated state in `Source/FridayJamGame/`, and build UI widgets (`WBP_Lobby`, `WBP_HUD`), materials, and level layouts in `Content/` Blueprints.
3. **Testing multiplayer in Editor**: Set **Play Mode → Number of Players = 2** and **Net Mode → Play As Listen Server**, then press **Alt+P**.

## Packaging & Deploying to Friday Builds (One Click)
1. Package for Windows via **Platforms → Windows → Package Project** (or run `.\scripts\package-windows.ps1`).
2. Open **Friday Builds** → **This Week** → **Deploy Your Game**.
3. Click **Choose Game Folder**, pick the packaged `Windows/` folder (`FridayJamGame.exe` is auto-detected), and click **Publish Build**.
