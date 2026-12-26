import type { FridayBuildsApi } from '@shared/ipc/channels';
import type { DownloadProgress, GameProject, InstalledGame, Jam, JamConfigDocument, RunningGameSession, SyncStatus } from '@shared/types/domain';
import { slugify } from '@shared/utils/semver';
import { createPreviewData, demoSession, sampleRelease } from './preview-data';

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
  const pending = new Map<string, () => void>();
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
  function setDemo(enabled: boolean) {
    data.settings = { ...data.settings, demoModeEnabled: enabled };
    data.auth = { ...demoSession, mode: enabled ? 'demo' : 'github' };
    return data.auth;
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
      async selectFolder() { return requireDesktop('The folder picker'); },
    },
    auth: {
      async getSession() { return data.auth; },
      async signInWithPat() { return requireDesktop('GitHub sign-in'); },
      async startDeviceFlow() { return requireDesktop('GitHub device sign-in'); },
      async pollDeviceFlow() { return requireDesktop('GitHub device sign-in'); },
      async enableDemoMode() { return setDemo(true); },
      async signOut() { return setDemo(false); },
    },
    jam: {
      async getConfig() { return data.config; },
      async syncAll() {
        data.syncStatus = { ...data.syncStatus, state: 'syncing' };
        sync.emit(data.syncStatus);
        await delay(350);
        data.syncStatus = { state: 'success', source: data.settings.demoModeEnabled ? 'demo' : 'cache', lastSyncedAt: now() };
        sync.emit(data.syncStatus);
        return { config: data.config, syncStatus: data.syncStatus };
      },
      async createJam({ setAsActive, ...input }) {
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
      async publishSampleUpdate(id) {
        if (!data.settings.demoModeEnabled || id !== 'signal-drift') throw new Error('The sample update is available for Signal Drift in Demo Mode.');
        const game = getGame(id);
        const latestRelease = sampleRelease(id, '1.1.0');
        return replaceGame({ ...game, latestRelease, releases: [latestRelease, ...(game.releases ?? []).filter((item) => item.tagName !== latestRelease.tagName)], updatedAt: now() });
      },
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
    events: {
      onDownloadProgress: downloads.subscribe,
      onRunningGamesChanged: running.subscribe,
      onSyncStatusChanged: sync.subscribe,
      onConfigUpdated: config.subscribe,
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
