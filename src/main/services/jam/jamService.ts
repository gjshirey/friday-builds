import type { IJamBackendService, ISettingsStore } from '@shared/contracts/services';
import { jamConfigDocumentSchema, registerGameInputSchema } from '@shared/schemas';
import type {
  AddDevlogInput,
  AppSettings,
  ConfigRepoRef,
  CreateJamInput,
  GameProject,
  JamConfigDocument,
  RegisterGameInput,
  RepoDiscoveryResult,
  SyncStatus,
  UpdateGameInput,
  UpdateJamInput,
} from '@shared/types/domain';
import type { AuthService } from '../github/authService';
import { GitHubApiError, latestBuild } from '../github/githubClient';
import type { GitHubClient } from '../github/githubClient';
import { SerialQueue } from '../storage/atomicJsonStore';
import type { MetadataCacheStore } from '../storage/metadataCacheStore';
import * as mutation from './jamMutations';
import { createSampleJamData, createSampleV11Release, refreshSampleAssets } from './sampleJamData';

type CachedRemote = Awaited<ReturnType<MetadataCacheStore['getGitHub']>>;
type RemoteContext = { source: 'github'; key: string; ref: ConfigRepoRef; token?: string; settings: AppSettings };
type Context = RemoteContext | { source: 'demo'; settings: AppSettings };
type Mutation = (config: JamConfigDocument, now: string, context: Context) => Promise<GameProject | undefined> | void;
type SyncResult = Awaited<ReturnType<IJamBackendService['syncAll']>>;

function emptyConfig(): JamConfigDocument {
  return {
    schemaVersion: 1,
    communityName: 'Friday Builds',
    updatedAt: new Date().toISOString(),
    activeJamId: null,
    developers: [],
    jams: [],
    games: [],
  };
}

function repoUrl(owner: string, repo: string): string {
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

function localFolders(config: JamConfigDocument, folders: AppSettings['localProjectFolders'] = {}): JamConfigDocument {
  return {
    ...config,
    games: config.games.map((game) => {
      const { localFolderPath: _stored, ...project } = game;
      if (Object.hasOwn(folders, game.id)) {
        return { ...project, localFolderPath: folders[game.id] };
      }
      return project;
    }),
  };
}

function sameRepository(a: GameProject, b: GameProject) {
  return a.repoOwner.toLowerCase() === b.repoOwner.toLowerCase()
    && a.repoName.toLowerCase() === b.repoName.toLowerCase()
    && a.defaultBranch === b.defaultBranch;
}

function withCachedActivity(config: JamConfigDocument, activity?: JamConfigDocument): JamConfigDocument {
  if (!activity) return config;
  const games = new Map(activity.games.map((game) => [game.id, game]));
  return {
    ...config,
    games: config.games.map((game) => {
      const previous = games.get(game.id);
      if (!previous || !sameRepository(game, previous)) return game;
      return {
        ...game,
        recentCommits: previous.recentCommits ?? game.recentCommits,
        latestRelease: previous.latestRelease === undefined ? game.latestRelease : previous.latestRelease,
        releases: previous.releases ?? game.releases,
      };
    }),
  };
}

function message(error: unknown) {
  return error instanceof GitHubApiError ? error.message : 'Could not sync the Friday Builds config.';
}

function notify<T>(listeners: Set<(value: T) => void>, value: T): void {
  for (const listener of listeners) {
    try {
      listener(structuredClone(value));
    } catch {
      console.error('A Friday Builds update listener failed.');
    }
  }
}

export class JamService implements IJamBackendService {
  private readonly operations = new SerialQueue();
  private readonly syncListeners = new Set<(status: SyncStatus) => void>();
  private readonly configListeners = new Set<(config: JamConfigDocument) => void>();
  private syncStatus: SyncStatus = { state: 'idle', lastSyncedAt: null, source: 'demo' };
  private checkedSampleAssets = false;

  constructor(
    private readonly settings: ISettingsStore,
    private readonly auth: Pick<AuthService, 'getGitHubCredentials'>,
    private readonly github: Pick<GitHubClient, 'getRepository' | 'listRecentCommits' | 'listReleases' | 'getConfigFile' | 'putConfigFile'>,
    private readonly cache: MetadataCacheStore,
    private readonly fixturesDir: string,
  ) {}

  getConfig(): Promise<JamConfigDocument> {
    return this.operations.run(async () => {
      const context = await this.getContext();
      if (context.source === 'demo') {
        const demo = await this.loadDemo();
        this.setSyncStatus(demo.syncStatus);
        return localFolders(demo.config, context.settings.localProjectFolders);
      }

      const cached = await this.cache.getGitHub(context.key);
      if (cached) {
        this.setSyncStatus(cached.syncStatus);
        return localFolders(cached.activity, context.settings.localProjectFolders);
      }
      return (await this.sync(context, false)).config;
    });
  }

  getSyncStatus(): SyncStatus {
    return { ...this.syncStatus };
  }

  syncAll(force = false): Promise<SyncResult> {
    return this.operations.run(async () => this.sync(await this.getContext(), force));
  }

  createJam(input: CreateJamInput): Promise<JamConfigDocument> {
    return this.mutate('Create jam', (config, now) => mutation.createJam(config, input, now));
  }

  updateJam(input: UpdateJamInput): Promise<JamConfigDocument> {
    return this.mutate('Update jam', (config, now) => mutation.updateJam(config, input, now));
  }

  archiveJam(jamId: string): Promise<JamConfigDocument> {
    return this.mutate('Archive jam', (config, now) => mutation.archiveJam(config, jamId, now));
  }

  registerGame(rawInput: RegisterGameInput): Promise<JamConfigDocument> {
    return this.mutate('Register game', async (config, now, context) => {
      const input = registerGameInputSchema.parse(rawInput);
      let url = repoUrl(input.repoOwner, input.repoName);
      let branch = input.defaultBranch ?? 'main';
      if (context.source === 'github') {
        const repo = await this.github.getRepository(input.repoOwner, input.repoName, context.token);
        url = repo.htmlUrl;
        branch = input.defaultBranch ?? repo.defaultBranch;
      }
      const game = mutation.registerGame(config, input, url, branch, now);
      if (context.source === 'github') return (await this.gameActivity(game, context.token)).game;
    });
  }

  updateGame(input: UpdateGameInput): Promise<JamConfigDocument> {
    return this.mutate('Update game', (config, now) => mutation.updateGame(config, input, now));
  }

  addDevlog(input: AddDevlogInput): Promise<JamConfigDocument> {
    return this.mutate('Add devlog', (config, now) => mutation.addDevlog(config, input, now));
  }

  refreshGameActivity(gameId: string): Promise<GameProject> {
    return this.operations.run(async () => {
      const context = await this.getContext();
      if (context.source === 'demo') {
        const { config } = await this.loadDemo(true);
        return mutation.getGame(this.publishConfig(config, context.settings), gameId);
      }

      let cached = await this.cache.getGitHub(context.key);
      if (!cached) {
        await this.sync(context, true);
        cached = await this.cache.getGitHub(context.key);
      }
      if (!cached) throw new Error('Sync the GitHub config before refreshing game activity.');
      const current = mutation.getGame(cached.activity, gameId);
      const { game, error } = await this.gameActivity(current, context.token);
      if (error) throw new Error(error);
      cached.activity.games = cached.activity.games.map((entry) => entry.id === gameId ? game : entry);
      await this.cache.saveGitHub(context.key, cached, cached.etag);
      return mutation.getGame(this.publishConfig(cached.activity, context.settings), gameId);
    });
  }

  async discoverRepo(repoOwner: string, repoName: string): Promise<RepoDiscoveryResult> {
    const missing: RepoDiscoveryResult = {
      exists: false,
      fullName: `${repoOwner}/${repoName}`,
      description: '',
      defaultBranch: 'main',
      htmlUrl: repoUrl(repoOwner, repoName),
      latestRelease: null,
      recentCommits: [],
    };
    const settings = await this.settings.get();
    if (settings.demoModeEnabled || !settings.configRepo) {
      const config = await this.getConfig();
      const game = config.games.find((entry) =>
        `${entry.repoOwner}/${entry.repoName}`.toLowerCase() === missing.fullName.toLowerCase(),
      );
      if (game) {
        return {
          exists: true,
          fullName: `${game.repoOwner}/${game.repoName}`,
          description: game.description,
          defaultBranch: game.defaultBranch,
          htmlUrl: game.repoUrl,
          latestRelease: game.latestRelease ?? null,
          recentCommits: game.recentCommits ?? [],
        };
      }
      if (settings.demoModeEnabled) return missing;
    }

    const token = (await this.auth.getGitHubCredentials())?.token;
    let repo;
    try {
      repo = await this.github.getRepository(repoOwner, repoName, token);
    } catch (error) {
      if (error instanceof GitHubApiError && error.status === 404) return missing;
      throw error;
    }
    const [recentCommits, releases] = await Promise.all([
      this.github.listRecentCommits(repoOwner, repoName, repo.defaultBranch, undefined, token),
      this.github.listReleases(repoOwner, repoName, token),
    ]);
    return { ...repo, exists: true, latestRelease: latestBuild(releases), recentCommits };
  }

  publishSampleUpdate(gameId: string): Promise<JamConfigDocument> {
    return this.mutate('Publish sample update', async (config, now, context) => {
      if (context.source !== 'demo') throw new Error('Switch to the local sample jam to publish a fixture update.');
      const game = mutation.getGame(config, gameId);
      const existing = game.releases?.find((release) => release.tagName === 'v1.1.0');
      const release = await createSampleV11Release(gameId, this.fixturesDir);
      if (existing) release.publishedAt = existing.publishedAt;
      game.releases = [release, ...(game.releases ?? []).filter((entry) => entry.tagName !== release.tagName)];
      game.latestRelease = release;
      game.updatedAt = now;
      return undefined;
    });
  }

  async getDownloadAuthHeaders(url: string): Promise<Record<string, string>> {
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return {};
    }
    if (target.username || target.password
      || (target.origin !== 'https://github.com' && target.origin !== 'https://api.github.com')) return {};
    const credentials = await this.auth.getGitHubCredentials();
    return credentials ? { Authorization: `Bearer ${credentials.token}`, Accept: 'application/octet-stream' } : {};
  }

  onSyncStatusChanged(callback: (status: SyncStatus) => void): () => void {
    this.syncListeners.add(callback);
    return () => this.syncListeners.delete(callback);
  }

  onConfigUpdated(callback: (config: JamConfigDocument) => void): () => void {
    this.configListeners.add(callback);
    return () => this.configListeners.delete(callback);
  }

  private async getContext(): Promise<Context> {
    const settings = await this.settings.get();
    const ref = settings.configRepo;
    if (settings.demoModeEnabled || !ref) return { source: 'demo', settings };
    const credentials = await this.auth.getGitHubCredentials();
    const key = JSON.stringify([
      credentials?.login.toLowerCase() ?? null,
      ref.owner.toLowerCase(),
      ref.repo.toLowerCase(),
      ref.branch,
      ref.filePath,
    ]);
    return { source: 'github', key, ref, token: credentials?.token, settings };
  }

  private async loadDemo(force = false) {
    const cached = await this.cache.getDemo();
    if (cached) {
      if ((force || !this.checkedSampleAssets) && await refreshSampleAssets(cached.config, this.fixturesDir)) {
        await this.cache.saveDemo(cached.config, cached.syncStatus);
      }
      this.checkedSampleAssets = true;
      return cached;
    }
    const config = await createSampleJamData(this.fixturesDir);
    const syncStatus: SyncStatus = { state: 'success', lastSyncedAt: new Date().toISOString(), source: 'demo' };
    await this.cache.saveDemo(config, syncStatus);
    this.checkedSampleAssets = true;
    return { config, syncStatus };
  }

  private async sync(context: Context, force: boolean): Promise<SyncResult> {
    if (context.source === 'demo') {
      const demo = await this.loadDemo(force);
      const syncStatus: SyncStatus = { state: 'success', lastSyncedAt: new Date().toISOString(), source: 'demo' };
      await this.cache.saveDemo(demo.config, syncStatus);
      return this.finishSync(demo.config, syncStatus, context.settings);
    }

    const cached = await this.cache.getGitHub(context.key);
    const lastSyncedAt = cached?.syncStatus.lastSyncedAt ?? null;
    if (!force && cached?.syncStatus.state === 'success' && lastSyncedAt
      && Date.now() - Date.parse(lastSyncedAt) < context.settings.syncIntervalMinutes * 60_000) {
      return this.finishSync(cached.activity, cached.syncStatus, context.settings);
    }

    this.setSyncStatus({ state: 'syncing', source: 'github', lastSyncedAt });
    let remote;
    try {
      remote = await this.readRemote(context, cached);
    } catch (error) {
      const syncStatus: SyncStatus = { state: 'error', source: 'cache', lastSyncedAt, error: message(error) };
      if (cached) await this.cache.saveGitHub(context.key, { ...cached, syncStatus }, cached.etag);
      return this.finishSync(cached?.activity ?? emptyConfig(), syncStatus, context.settings);
    }

    const activity = withCachedActivity(remote.config, cached?.activity);
    let activityError: string | undefined;
    for (let index = 0; index < activity.games.length; index += 4) {
      const batch = await Promise.all(activity.games.slice(index, index + 4).map((game) => this.gameActivity(game, context.token)));
      activity.games.splice(index, batch.length, ...batch.map((entry) => entry.game));
      activityError ??= batch.find((entry) => entry.error)?.error;
    }
    const syncStatus: SyncStatus = activityError
      ? { state: 'error', source: 'github', lastSyncedAt, error: activityError }
      : { state: 'success', source: 'github', lastSyncedAt: new Date().toISOString() };
    await this.cache.saveGitHub(context.key, { ...remote, activity, syncStatus }, remote.etag);
    return this.finishSync(activity, syncStatus, context.settings);
  }

  private async readRemote(context: RemoteContext, cached: CachedRemote) {
    const file = await this.github.getConfigFile(context.ref, context.token, cached?.etag);
    if (file.notModified) {
      if (!cached) throw new GitHubApiError('GitHub returned an unchanged config without a local copy.', 304);
      return { config: cached.config, sha: cached.sha, etag: file.etag };
    }
    try {
      const config = jamConfigDocumentSchema.parse(JSON.parse(file.contentJson));
      return { config, sha: file.sha, etag: file.etag };
    } catch {
      throw new GitHubApiError('The GitHub config file is invalid. Check its JSON and Friday Builds schema.', 200);
    }
  }

  private async readRemoteForMutation(context: RemoteContext, cached: CachedRemote) {
    try {
      return await this.readRemote(context, cached);
    } catch (error) {
      if (cached || !(error instanceof GitHubApiError) || error.status !== 404) throw error;
      await this.github.getRepository(context.ref.owner, context.ref.repo, context.token);
      return { config: emptyConfig(), sha: undefined };
    }
  }

  private async gameActivity(game: GameProject, token?: string): Promise<{ game: GameProject; error?: string }> {
    const [commits, releases] = await Promise.allSettled([
      this.github.listRecentCommits(game.repoOwner, game.repoName, game.defaultBranch, undefined, token),
      this.github.listReleases(game.repoOwner, game.repoName, token),
    ]);
    const updated = { ...game };
    if (commits.status === 'fulfilled') updated.recentCommits = commits.value;
    if (releases.status === 'fulfilled') {
      updated.releases = releases.value;
      updated.latestRelease = latestBuild(releases.value);
    }
    const failure = [commits, releases].find((result) => result.status === 'rejected');
    return {
      game: updated,
      error: failure ? `Could not refresh ${game.repoOwner}/${game.repoName}. ${message(failure.reason)}` : undefined,
    };
  }

  private mutate(commitMessage: string, operation: Mutation): Promise<JamConfigDocument> {
    return this.operations.run(async () => {
      const context = await this.getContext();
      const now = new Date().toISOString();
      if (context.source === 'demo') {
        const { config, syncStatus } = await this.loadDemo();
        await operation(config, now, context);
        const validated = jamConfigDocumentSchema.parse({ ...config, updatedAt: now });
        await this.cache.saveDemo(validated, syncStatus);
        this.setSyncStatus(syncStatus);
        return this.publishConfig(validated, context.settings);
      }

      if (!context.token) throw new Error('Sign in to GitHub before editing the shared jam config.');
      const cached = await this.cache.getGitHub(context.key);
      const remote = await this.readRemoteForMutation(context, cached);
      // The Contents API checks this revision, so a concurrent edit cannot be overwritten.
      const enriched = await operation(remote.config, now, context);
      const config = jamConfigDocumentSchema.parse({ ...localFolders(remote.config), updatedAt: now });
      const { sha } = await this.github.putConfigFile(
        context.ref, `${JSON.stringify(config, null, 2)}\n`, `Friday Builds: ${commitMessage}`, remote.sha, context.token,
      );
      const activity = withCachedActivity(config, cached?.activity);
      if (enriched) activity.games = activity.games.map((game) => game.id === enriched.id ? enriched : game);
      const syncStatus: SyncStatus = { state: 'idle', lastSyncedAt: cached?.syncStatus.lastSyncedAt ?? null, source: 'github' };
      await this.cache.saveGitHub(context.key, { config, activity, sha, syncStatus });
      return this.finishSync(activity, syncStatus, context.settings).config;
    });
  }

  private setSyncStatus(status: SyncStatus): void {
    const previous = this.syncStatus;
    if (status.state === previous.state && status.source === previous.source
      && status.lastSyncedAt === previous.lastSyncedAt && status.error === previous.error) return;
    this.syncStatus = status;
    notify(this.syncListeners, status);
  }

  private publishConfig(config: JamConfigDocument, settings: AppSettings): JamConfigDocument {
    const view = localFolders(config, settings.localProjectFolders);
    notify(this.configListeners, view);
    return view;
  }

  private finishSync(config: JamConfigDocument, status: SyncStatus, settings: AppSettings): SyncResult {
    this.setSyncStatus(status);
    return { config: this.publishConfig(config, settings), syncStatus: this.getSyncStatus() };
  }
}
