import type { FridayBuildsApi } from '@shared/ipc/channels';
import { LOCAL_BUILD_PROTOCOL } from '@shared/constants/fixtures';
import { addCommentInputSchema, castGameVoteInputSchema, createJamInputSchema, deployGameBuildInputSchema, hostLobbyInputSchema, suggestThemeInputSchema, toggleCommentReactionInputSchema } from '@shared/schemas';
import type { DownloadProgress, GameProject, InstalledGame, Jam, JamConfigDocument, LauncherUpdateState, LobbySession, ReleaseInfo, RunningGameSession, SyncStatus } from '@shared/types/domain';
import { isNewerVersion, normalizeVersion, slugify } from '@shared/utils/semver';
import { createPreviewData } from './preview-data';
import { createPreviewSourcePicker } from './preview-source';
import { voterIdFor, voterNameFor } from '../state/presentation';

function createEvent<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    emit(value: T) { listeners.forEach((listener) => listener(value)); },
    subscribe(listener: (value: T) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

function createPreviewApi(): FridayBuildsApi {
  const data = createPreviewData();
  const downloads = createEvent<DownloadProgress>();
  const running = createEvent<RunningGameSession[]>();
  const sync = createEvent<SyncStatus>();
  const config = createEvent<JamConfigDocument>();
  const launcherUpdate = createEvent<LauncherUpdateState>();
  const pending = new Map<string, () => void>();
  const sources = createPreviewSourcePicker();
  const now = () => new Date().toISOString();
  const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

  function saveConfig(next: JamConfigDocument) {
    data.config = { ...next, updatedAt: now() };
    config.emit(data.config);
    return data.config;
  }
  function getJam(id: string) {
    const jam = data.config.jams.find((item) => item.id === id);
    if (!jam) throw new Error('This jam is no longer available.');
    return jam;
  }
  function getGame(id: string) {
    const game = data.config.games.find((item) => item.id === id);
    if (!game) throw new Error('This game is no longer available.');
    return game;
  }
  function replaceGame(game: GameProject) {
    return saveConfig({ ...data.config, games: data.config.games.map((item) => item.id === game.id ? game : item) });
  }
  function publishProgress(progress: DownloadProgress) {
    data.activeDownloads = data.activeDownloads.filter((item) => item.gameId !== progress.gameId);
    if (!['completed', 'failed', 'cancelled'].includes(progress.phase)) data.activeDownloads.push(progress);
    downloads.emit(progress);
  }
  function getNomination(id: string) {
    const nomination = data.config.themeNominations.find((item) => item.id === id);
    if (!nomination) throw new Error('This proposed theme is no longer available.');
    return nomination;
  }
  function requireDesktop(feature: string): never {
    throw new Error(feature + ' is available in the Friday Builds desktop app.');
  }

  return {
    app: {
      async getBootstrap() { return structuredClone(data); },
      async windowMinimize() { requireDesktop('Window controls'); },
      async windowMaximize() { requireDesktop('Window controls'); },
      async windowClose() { requireDesktop('Window controls'); },
      async openExternal(url) {
        const target = new URL(url);
        if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Only HTTP and HTTPS links can be opened.');
        window.open(target.href, '_blank', 'noopener,noreferrer');
      },
      async openPath() { return { ok: false, error: 'Open local folders in the Friday Builds desktop app.' }; },
      selectFolder: () => sources.select('folder'),
      selectZipFile: () => sources.select('zip'),
      async selectImageFile() { return requireDesktop('Cover image selection'); },
    },
    auth: {
      async getSession() { return data.auth; },
      async signInWithPat() { return requireDesktop('GitHub sign-in'); },
      async startDeviceFlow() { return requireDesktop('GitHub device sign-in'); },
      async pollDeviceFlow() { return requireDesktop('GitHub device sign-in'); },
      async enableDemoMode() { throw new Error('Demo mode has been retired.'); },
      async signOut() { return data.auth; },
    },
    jam: {
      async getConfig() { return data.config; },
      async syncAll() {
        data.syncStatus = { ...data.syncStatus, state: 'syncing' };
        sync.emit(data.syncStatus);
        await delay(350);
        data.syncStatus = { state: 'success', source: 'cache', lastSyncedAt: now() };
        sync.emit(data.syncStatus);
        return { config: data.config, syncStatus: data.syncStatus };
      },
      async createJam(raw) {
        const { setAsActive, ...input } = createJamInputSchema.parse(raw);
        const jam: Jam = {
          ...input, id: slugify(input.title) + '-' + crypto.randomUUID().slice(0, 8),
          number: Math.max(0, ...data.config.jams.map((item) => item.number)) + 1,
          status: setAsActive ? 'active' : 'upcoming', gameIds: [], createdAt: now(), updatedAt: now(),
        };
        const jams = setAsActive
          ? data.config.jams.map((item): Jam => item.status === 'active' ? { ...item, status: 'upcoming', updatedAt: now() } : item)
          : data.config.jams;
        return saveConfig({
          ...data.config, activeJamId: setAsActive ? jam.id : data.config.activeJamId, jams: [...jams, jam],
          developers: mergeDevelopers(data.config.developers, jam.developers),
        });
      },
      async updateJam({ jamId, ...patch }) {
        const updated = { ...getJam(jamId), ...patch, updatedAt: now() };
        return saveConfig({
          ...data.config, developers: mergeDevelopers(data.config.developers, updated.developers),
          jams: data.config.jams.map((jam) => jam.id === jamId ? updated : jam),
        });
      },
      async archiveJam(id) {
        const updated: Jam = { ...getJam(id), status: 'archived', archivedAt: now(), updatedAt: now() };
        return saveConfig({
          ...data.config, activeJamId: data.config.activeJamId === id ? null : data.config.activeJamId,
          jams: data.config.jams.map((jam) => jam.id === id ? updated : jam),
        });
      },
      async registerGame(input) {
        const jam = getJam(input.jamId);
        if (jam.status === 'archived') throw new Error('Choose an active or upcoming jam.');
        if (!jam.developers.some((developer) => developer.id === input.developerId)) throw new Error('Choose a participating developer.');
        const slug = slugify(input.title);
        const id = slug + '-' + crypto.randomUUID().slice(0, 8);
        const game: GameProject = {
          ...input, id, slug, status: input.status ?? 'concept', defaultBranch: input.defaultBranch ?? 'main',
          tags: input.tags ?? [], screenshots: [], devlogs: [], createdAt: now(), updatedAt: now(),
          repoUrl: 'https://github.com/' + encodeURIComponent(input.repoOwner) + '/' + encodeURIComponent(input.repoName),
        };
        return saveConfig({
          ...data.config, games: [...data.config.games, game],
          jams: data.config.jams.map((item) => item.id === jam.id ? { ...item, gameIds: [...item.gameIds, id], updatedAt: now() } : item),
        });
      },
      async updateGame({ gameId, ...patch }) {
        return replaceGame({ ...getGame(gameId), ...patch, updatedAt: now() });
      },
      async addDevlog({ gameId, ...input }) {
        const game = getGame(gameId);
        return replaceGame({ ...game, devlogs: [{ ...input, id: crypto.randomUUID(), createdAt: now() }, ...game.devlogs], updatedAt: now() });
      },
      async refreshGameActivity(id) {
        await delay(300);
        return getGame(id);
      },
      async discoverRepo(owner, repo) {
        const fullName = owner + '/' + repo;
        const game = data.config.games.find((item) => (item.repoOwner + '/' + item.repoName).toLowerCase() === fullName.toLowerCase());
        return {
          exists: Boolean(game), fullName, description: game?.description ?? '',
          defaultBranch: game?.defaultBranch ?? 'main', htmlUrl: game?.repoUrl ?? 'https://github.com/' + fullName,
          latestRelease: game?.latestRelease ?? null, recentCommits: game?.recentCommits ?? [],
        };
      },
    },
    voting: {
      async castGameVote(raw) {
        const input = castGameVoteInputSchema.parse(raw);
        getJam(input.jamId);
        if (getGame(input.gameId).jamId !== input.jamId) throw new Error('This game belongs to a different week.');
        const voterId = voterIdFor(data.auth);
        const votes = data.config.votes.filter((vote) => vote.gameId !== input.gameId || vote.voterId !== voterId);
        votes.push({ ...input, voterId, voterName: voterNameFor(data.auth), updatedAt: now() });
        return saveConfig({ ...data.config, votes });
      },
      async suggestTheme(raw) {
        const input = suggestThemeInputSchema.parse({ title: raw.title.trim(), pitch: raw.pitch.trim() });
        if (data.config.themeNominations.some((item) => item.title.toLowerCase() === input.title.toLowerCase())) {
          throw new Error('This theme has already been proposed.');
        }
        const voterId = voterIdFor(data.auth);
        const nomination = {
          ...input, id: crypto.randomUUID(), proposedBy: voterNameFor(data.auth), voterIds: [voterId], createdAt: now(),
        };
        return saveConfig({ ...data.config, themeNominations: [...data.config.themeNominations, nomination] });
      },
      async toggleThemeVote(id) {
        const theme = getNomination(id);
        const voter = voterIdFor(data.auth);
        const voterIds = theme.voterIds.includes(voter) ? theme.voterIds.filter((item) => item !== voter) : [...theme.voterIds, voter];
        return saveConfig({ ...data.config, themeNominations: data.config.themeNominations.map((item) => item.id === id ? { ...item, voterIds } : item) });
      },
      async removeThemeNomination(id) {
        const proposer = getNomination(id).proposedBy;
        if (proposer !== voterNameFor(data.auth) && proposer !== voterIdFor(data.auth)) {
          throw new Error('Only the person who pitched the theme can remove it.');
        }
        return saveConfig({ ...data.config, themeNominations: data.config.themeNominations.filter((item) => item.id !== id) });
      },
      async revealResults(jamId) {
        const jam = getJam(jamId);
        return saveConfig({
          ...data.config,
          jams: data.config.jams.map((item) => item.id === jam.id ? { ...item, votingRevealed: true, updatedAt: now() } : item),
        });
      },
    },
    lobbies: {
      async getNetworkInfo() {
        return { lanIp: '192.168.1.50', tailscaleIp: null, hostname: 'browser-preview' };
      },
      async open(raw) {
        const input = hostLobbyInputSchema.parse(raw);
        const game = getGame(input.gameId);
        const lobby: LobbySession = {
          id: crypto.randomUUID(),
          gameId: game.id,
          gameTitle: game.title,
          jamId: game.jamId,
          hostId: voterIdFor(data.auth),
          hostName: voterNameFor(data.auth),
          mode: input.mode,
          address: input.address,
          port: input.mode === 'direct-ip' ? (input.port ?? 7777) : undefined,
          roomCode: input.roomCode?.toUpperCase(),
          maxPlayers: input.maxPlayers ?? 8,
          note: input.note,
          createdAt: now(),
          updatedAt: now(),
        };
        const lobbies = [lobby, ...(data.config.lobbies ?? []).filter((entry) => entry.hostId !== lobby.hostId || entry.gameId !== game.id)];
        const nextConfig = saveConfig({ ...data.config, lobbies });
        return { config: nextConfig, lobby };
      },
      async close(lobbyId) {
        return saveConfig({ ...data.config, lobbies: (data.config.lobbies ?? []).filter((entry) => entry.id !== lobbyId) });
      },
      async join(lobbyId) {
        const lobby = (data.config.lobbies ?? []).find((entry) => entry.id === lobbyId);
        if (!lobby) throw new Error('This lobby is no longer open.');
        const installed = data.installedGames[lobby.gameId];
        if (!installed) throw new Error('Install the game before joining this lobby.');
        const session = { gameId: lobby.gameId, pid: Date.now(), startedAt: now(), executablePath: installed.executablePath };
        data.runningGames = [...data.runningGames.filter((s) => s.gameId !== lobby.gameId), session];
        running.emit(data.runningGames);
        return session;
      },
    },
    comments: {
      async add(raw) {
        const input = addCommentInputSchema.parse(raw);
        const jam = getJam(input.jamId);
        if (input.gameId && getGame(input.gameId).jamId !== jam.id) {
          throw new Error('This game belongs to a different week.');
        }
        const comment = {
          id: crypto.randomUUID(),
          jamId: jam.id,
          ...(input.gameId ? { gameId: input.gameId } : {}),
          authorId: voterIdFor(data.auth),
          authorName: voterNameFor(data.auth),
          ...(data.auth.user?.avatarUrl ? { authorAvatarUrl: data.auth.user.avatarUrl } : {}),
          body: input.body,
          reactions: {},
          createdAt: now(),
        };
        return saveConfig({ ...data.config, comments: [comment, ...(data.config.comments ?? [])] });
      },
      async toggleReaction(raw) {
        const input = toggleCommentReactionInputSchema.parse(raw);
        const voter = voterIdFor(data.auth);
        const comments = (data.config.comments ?? []).map((entry) => {
          if (entry.id !== input.commentId) return entry;
          const existing = entry.reactions[input.reaction] ?? [];
          const next = existing.includes(voter) ? existing.filter((id) => id !== voter) : [...existing, voter];
          const reactions = { ...entry.reactions };
          if (next.length) reactions[input.reaction] = next;
          else delete reactions[input.reaction];
          return { ...entry, reactions };
        });
        return saveConfig({ ...data.config, comments });
      },
      async delete(commentId) {
        const voter = voterIdFor(data.auth);
        const target = (data.config.comments ?? []).find((entry) => entry.id === commentId);
        if (target && target.authorId !== voter) throw new Error('Only the author can delete this comment.');
        return saveConfig({ ...data.config, comments: (data.config.comments ?? []).filter((entry) => entry.id !== commentId) });
      },
    },
    deploy: {
      inspectSource: sources.inspect,
      async publishBuild(raw) {
        const input = deployGameBuildInputSchema.parse(raw);
        const source = await sources.inspect(input.sourcePath);
        if (!source.executables.some((entry) => entry.relativePath === input.executableRelativePath)) {
          throw new Error('Choose a playable file from this build.');
        }
        const jam = getJam(input.jamId);
        if (jam.status === 'archived') throw new Error('Choose an active or upcoming week to publish a build.');
        const existing = input.existingGameId ? getGame(input.existingGameId) : undefined;
        if (existing && existing.jamId !== jam.id) throw new Error('This game belongs to a different week.');
        const version = normalizeVersion(input.version);
        if (existing?.latestRelease && !isNewerVersion(version, existing.latestRelease.version)) {
          throw new Error('Enter a version newer than the latest build.');
        }
        const slug = slugify(input.title);
        const id = existing?.id ?? slug + '-' + crypto.randomUUID().slice(0, 8);
        const tagName = 'v' + version;
        const repoOwner = input.repoOwner ?? existing?.repoOwner ?? 'local';
        const repoName = input.repoName ?? existing?.repoName ?? slug;
        const engine = input.engine || existing?.engine || 'Other';
        const timestamp = now();
        const notes = input.releaseNotes ?? '';
        const release: ReleaseInfo = {
          id: id + '-' + tagName, tagName, version, name: input.title + ' ' + tagName,
          body: notes, publishedAt: timestamp, htmlUrl: '', prerelease: version.includes('-'),
          buildAsset: {
            id: id + '-' + tagName, name: slug + '-' + tagName + '.zip', size: source.totalBytes,
            downloadUrl: LOCAL_BUILD_PROTOCOL + id + '/' + tagName, contentType: 'application/zip',
          },
          manifestAsset: null,
          manifest: {
            schemaVersion: 1, gameId: id, name: input.title, version, executable: input.executableRelativePath,
            platform: 'win32', engine, notes,
          },
        };
        const game: GameProject = {
          id, jamId: jam.id, slug, defaultBranch: 'main', screenshots: [], tags: [], devlogs: [],
          createdAt: timestamp, developerId: input.developerId ?? 'local',
          ...existing,
          title: input.title, tagline: input.tagline ?? existing?.tagline ?? '',
          description: input.description ?? existing?.description ?? '', engine, repoOwner, repoName,
          repoUrl: repoOwner === 'local' ? LOCAL_BUILD_PROTOCOL + id : 'https://github.com/' + repoOwner + '/' + repoName,
          status: 'released', updatedAt: timestamp, latestRelease: release,
          releases: [release, ...(existing?.releases ?? (existing?.latestRelease ? [existing.latestRelease] : []))],
        };
        const next = saveConfig({
          ...data.config,
          games: existing ? data.config.games.map((item) => item.id === id ? game : item) : [...data.config.games, game],
          jams: data.config.jams.map((item) => item.id === jam.id
            ? { ...item, gameIds: item.gameIds.includes(id) ? item.gameIds : [...item.gameIds, id], updatedAt: timestamp } : item),
        });
        return { config: next, game, release };
      },
    },
    kits: {
      async list() {
        return [
          {
            id: 'canvas2d-multiplayer',
            name: '2D HTML5 Canvas + Full Menu & Lobby Kit',
            engine: 'HTML5 Canvas 2D + Vite',
            multiplayer: 'PeerJS Room Codes + Friday Builds Auto-Join',
            difficulty: 'Fastest',
            tagline: 'Complete 2D arcade kit with Title, Pause, Settings, Game Over, Web Audio SFX, and auto-join lobbies.',
            description: 'Fastest all-around 2D kit with full menu template, procedural SFX, and room-code multiplayer.',
            features: ['Full Menu + Pause + Settings + Game Over', 'Zero-asset Web Audio SFX', 'PeerJS + Friday Builds Auto-Join'],
            includesAgentMd: true,
            deployHint: 'Run npm install && npm run build, then deploy dist/ in Friday Builds.',
          },
          {
            id: 'threejs-multiplayer',
            name: 'Three.js 3D + WebRTC Room Codes',
            engine: 'Three.js + Vite',
            multiplayer: 'PeerJS P2P (4-letter room codes, zero port-forwarding)',
            difficulty: 'Fastest',
            tagline: 'Instant 3D web game with drop-in room-code multiplayer and LLM-ready AGENT.md.',
            description: 'Best for fast weekend jams and non-coders pairing with an AI assistant.',
            features: ['4-letter Room Code hosting', 'Live player movement sync', 'Pre-filled AGENT.md'],
            includesAgentMd: true,
            deployHint: 'Run npm install && npm run build, then deploy dist/ in Friday Builds.',
          },
          {
            id: 'godot4-multiplayer',
            name: 'Godot 4.3+ Multiplayer & UPnP Kit',
            engine: 'Godot 4.3+ (GDScript)',
            multiplayer: 'ENet UDP + Auto UPnP / LAN / Tailscale',
            difficulty: 'Balanced',
            tagline: 'Open-and-play Godot 4 project with Host/Join lobby and Windows export preset.',
            description: 'Clean GDScript 2.0 foundation built around Godot 4 High-Level Multiplayer.',
            features: ['ENet + auto UPnP forwarding', 'MultiplayerSpawner + Synchronizer', 'Windows export preset + AGENT.md'],
            includesAgentMd: true,
            deployHint: 'Export Windows Desktop into build/win64/, then deploy that folder.',
          },
          {
            id: 'unreal5-multiplayer',
            name: 'Unreal Engine 5 Listen Server Kit',
            engine: 'Unreal Engine 5.4+ (C++ / BP)',
            multiplayer: 'Listen Server + Direct IP / LAN / Tailscale',
            difficulty: 'Advanced',
            tagline: 'UE5 multiplayer foundation with Blueprint-callable hosting and Windows packager.',
            description: 'Skip boilerplate UE5 networking setup with replicated character and packaging script.',
            features: ['Blueprint HostListenServer / JoinByIPAddress', 'Replicated AJamCharacter', 'Windows packager + AGENT.md'],
            includesAgentMd: true,
            deployHint: 'Package for Windows (or run scripts/package-windows.ps1), then deploy Windows/.',
          },
        ];
      },
      async scaffold() { return requireDesktop('Creating projects from starter kits'); },
    },
    library: {
      async listInstalled() { return Object.values(data.installedGames); },
      async installGame({ gameId, releaseTag }) {
        const game = getGame(gameId);
        const release = !releaseTag || game.latestRelease?.tagName === releaseTag
          ? game.latestRelease : game.releases?.find((item) => item.tagName === releaseTag);
        if (!release?.buildAsset || !release.manifest) throw new Error('This game does not have a Windows build to install.');
        const { buildAsset, manifest } = release;
        if (pending.has(gameId)) throw new Error('An installation is already in progress.');
        return new Promise<InstalledGame>((resolve, reject) => {
          let step = 0;
          const progress: DownloadProgress = {
            taskId: crypto.randomUUID(), gameId, version: release.version, releaseTag: release.tagName,
            phase: 'queued', bytesReceived: 0, totalBytes: buildAsset.size, percent: 0, speedBytesPerSec: 0,
          };
          const timer = window.setInterval(() => {
            step += 1;
            const percent = Math.min(step * 10, 100);
            const phase = step < 10 ? 'downloading' : step === 10 ? 'verifying' : step === 11 ? 'extracting' : 'completed';
            if (phase === 'completed') {
              window.clearInterval(timer);
              pending.delete(gameId);
              const installPath = data.settings.installRootDir + '\\' + gameId;
              const previous = data.installedGames[gameId];
              const installed: InstalledGame = {
                gameId, version: release.version, releaseTag: release.tagName, installPath, manifest,
                executablePath: installPath + '\\' + manifest.executable, executableRelativePath: manifest.executable,
                installedAt: now(), sizeBytes: buildAsset.size, playTimeSeconds: previous?.playTimeSeconds ?? 0,
                lastPlayedAt: previous?.lastPlayedAt,
              };
              data.installedGames = { ...data.installedGames, [gameId]: installed };
              resolve(installed);
            }
            publishProgress({
              ...progress, phase, percent, bytesReceived: Math.round(buildAsset.size * percent / 100),
              speedBytesPerSec: phase === 'downloading' ? Math.round(buildAsset.size / 2.8) : 0,
            });
          }, 280);
          pending.set(gameId, () => {
            window.clearInterval(timer);
            pending.delete(gameId);
            publishProgress({ ...progress, phase: 'cancelled' });
            reject(new Error('Installation cancelled.'));
          });
          publishProgress(progress);
        });
      },
      async cancelDownload(id) { pending.get(id)?.(); },
      async launchGame(id) {
        const existing = data.runningGames.find((session) => session.gameId === id);
        if (existing) return existing;
        const installed = data.installedGames[id];
        if (!installed) throw new Error('Install the game before starting it.');
        const session = { gameId: id, pid: Date.now(), startedAt: now(), executablePath: installed.executablePath };
        data.runningGames = [...data.runningGames, session];
        running.emit(data.runningGames);
        return session;
      },
      async stopGame(id) {
        const session = data.runningGames.find((item) => item.gameId === id);
        const installed = data.installedGames[id];
        if (session && installed) {
          data.installedGames = {
            ...data.installedGames, [id]: {
              ...installed, lastPlayedAt: now(),
              playTimeSeconds: installed.playTimeSeconds + Math.max(0, Math.floor((Date.now() - Date.parse(session.startedAt)) / 1000)),
            },
          };
        }
        data.runningGames = data.runningGames.filter((item) => item.gameId !== id);
        running.emit(data.runningGames);
      },
      async uninstallGame(id) {
        if (data.runningGames.some((session) => session.gameId === id)) throw new Error('Stop the game before removing it.');
        data.installedGames = Object.fromEntries(Object.entries(data.installedGames).filter(([key]) => key !== id));
      },
      async openInstallFolder() { return { ok: false, error: 'Open install folders in the Friday Builds desktop app.' }; },
    },
    settings: {
      async get() { return data.settings; },
      async update(patch) {
        data.settings = { ...data.settings, ...patch };
        return data.settings;
      },
      async setLocalProjectFolder(gameId, folderPath) {
        const localProjectFolders = { ...data.settings.localProjectFolders };
        if (folderPath) localProjectFolders[gameId] = folderPath;
        else delete localProjectFolders[gameId];
        data.settings = { ...data.settings, localProjectFolders };
        return data.settings;
      },
    },
    updater: {
      async getState() { return data.launcherUpdate; },
      async checkForUpdates() {
        data.launcherUpdate = { phase: 'up-to-date', currentVersion: data.appVersion, checkedAt: now() };
        launcherUpdate.emit(data.launcherUpdate);
        return data.launcherUpdate;
      },
      async downloadAndInstall() { return requireDesktop('Launcher updates'); },
    },
    events: {
      onDownloadProgress: downloads.subscribe,
      onRunningGamesChanged: running.subscribe,
      onSyncStatusChanged: sync.subscribe,
      onConfigUpdated: config.subscribe,
      onLauncherUpdateChanged: launcherUpdate.subscribe,
    },
  };
}

function mergeDevelopers(
  existing: JamConfigDocument['developers'], added: JamConfigDocument['developers'],
) {
  return [...new Map([...existing, ...added].map((developer) => [developer.id, developer])).values()];
}

let preview: FridayBuildsApi | undefined;

export function getClient(): FridayBuildsApi {
  if (window.fridayBuilds !== undefined) return window.fridayBuilds;
  return preview ??= createPreviewApi();
}

export function isPreview() {
  return window.fridayBuilds === undefined;
}
