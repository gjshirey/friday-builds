import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LOCAL_BUILD_PROTOCOL } from '@shared/constants/fixtures';
import type { IJamBackendService, ISettingsStore } from '@shared/contracts/services';
import { deployGameBuildInputSchema, jamConfigDocumentSchema, registerGameInputSchema } from '@shared/schemas';
import type {
  AddCommentInput,
  AddDevlogInput,
  AppSettings,
  CastGameVoteInput,
  ConfigRepoRef,
  CreateJamInput,
  DeployGameBuildInput,
  GameProject,
  HostLobbyInput,
  JamConfigDocument,
  LobbySession,
  RegisterGameInput,
  ReleaseInfo,
  RepoDiscoveryResult,
  SuggestThemeInput,
  SyncStatus,
  ToggleCommentReactionInput,
  UpdateGameInput,
  UpdateJamInput,
} from '@shared/types/domain';
import { compareVersions, normalizeVersion } from '@shared/utils/semver';
import { inspectBuildSource, packageBuildSource } from '../distribution/buildPackager';
import type { AuthService } from '../github/authService';
import { GitHubApiError, latestBuild, VERSIONED_RELEASE_TAG } from '../github/githubClient';
import type { GitHubClient } from '../github/githubClient';
import { SerialQueue } from '../storage/atomicJsonStore';
import type { MetadataCacheStore } from '../storage/metadataCacheStore';
import * as mutation from './jamMutations';

type CachedRemote = Awaited<ReturnType<MetadataCacheStore['getGitHub']>>;
type RemoteContext = { source: 'github'; key: string; ref: ConfigRepoRef; token: string; settings: AppSettings };
type Context = RemoteContext | { source: 'demo'; settings: AppSettings };
type Mutation = (config: JamConfigDocument, now: string, context: Context) => Promise<GameProject | undefined | void> | void;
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
    votes: [],
    themeNominations: [],
    lobbies: [],
    comments: [],
  };
}

function repoUrl(owner: string, repo: string): string {
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

function localRelease(game: GameProject, build: Awaited<ReturnType<typeof packageBuildSource>>, now: string): ReleaseInfo {
  const { version } = build.manifest;
  const tagName = `v${version}`;
  const id = `local-${game.id}-${tagName}`;
  return {
    id, tagName, version, name: `${game.title} ${tagName}`, body: build.manifest.notes ?? '', publishedAt: now,
    htmlUrl: '', prerelease: false, manifest: build.manifest,
    buildAsset: {
      id: `${id}-zip`, name: build.zipFileName, size: build.zipSize, downloadUrl: LOCAL_BUILD_PROTOCOL + build.zipFileName,
      contentType: 'application/zip', sha256: build.sha256,
    },
    manifestAsset: {
      id: `${id}-manifest`, name: build.manifestFileName, size: Buffer.byteLength(build.manifestJson),
      downloadUrl: LOCAL_BUILD_PROTOCOL + build.manifestFileName, contentType: 'application/json',
    },
  };
}

function gameReleases(releases: ReleaseInfo[], game: GameProject, configRepo: ConfigRepoRef | null) {
  const shared = configRepo && game.repoOwner.toLowerCase() === configRepo.owner.toLowerCase()
    && game.repoName.toLowerCase() === configRepo.repo.toLowerCase();
  return releases.filter((release) => {
    if (release.manifest) return release.manifest.gameId === game.id;
    const gameId = VERSIONED_RELEASE_TAG.exec(release.tagName)?.[1];
    return gameId ? gameId === game.id : !shared;
  });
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
        latestRelease: game.latestRelease === undefined ? previous.latestRelease : game.latestRelease,
        releases: game.releases ?? previous.releases,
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

  constructor(
    private readonly settings: ISettingsStore,
    private readonly auth: Pick<AuthService, 'getGitHubCredentials' | 'getSession'>,
    private readonly github: Pick<GitHubClient, 'getRepository' | 'listRecentCommits' | 'listReleases' | 'getConfigFile'
      | 'putConfigFile' | 'createReleaseWithAssets' | 'deleteRelease'>,
    private readonly cache: MetadataCacheStore,
    private readonly localBuildsDir: string,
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
    return this.operations.run(async () => this.sync(await this.getContext(), force, false));
  }

  pollRemote(): Promise<SyncResult> {
    return this.operations.run(async () => this.sync(await this.getContext(), false, true));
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
      if (context.source === 'github') return (await this.gameActivity(game, context.token, context.ref)).game;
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
        const { config } = await this.loadDemo();
        return mutation.getGame(this.publishConfig(config, context.settings), gameId);
      }

      let cached = await this.cache.getGitHub(context.key);
      if (!cached) {
        await this.sync(context, true);
        cached = await this.cache.getGitHub(context.key);
      }
      if (!cached) throw new Error('Sync the GitHub config before refreshing game activity.');
      const current = mutation.getGame(cached.activity, gameId);
      const { game, error } = await this.gameActivity(current, context.token, context.ref);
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

  castGameVote(input: CastGameVoteInput): Promise<JamConfigDocument> {
    return this.mutate('Cast game vote', async (config, now) => {
      mutation.castGameVote(config, input, mutation.voterIdentity((await this.auth.getSession()).user), now);
    });
  }

  suggestTheme(input: SuggestThemeInput): Promise<JamConfigDocument> {
    return this.mutate('Suggest jam theme', async (config, now) => {
      mutation.suggestTheme(config, input, mutation.voterIdentity((await this.auth.getSession()).user), now);
    });
  }

  toggleThemeVote(nominationId: string): Promise<JamConfigDocument> {
    return this.mutate('Vote for jam theme', async (config) => {
      mutation.toggleThemeVote(config, nominationId, mutation.voterIdentity((await this.auth.getSession()).user));
    });
  }

  removeThemeNomination(nominationId: string): Promise<JamConfigDocument> {
    return this.mutate('Remove jam theme nomination', (config) => mutation.removeThemeNomination(config, nominationId));
  }

  revealJamResults(jamId: string): Promise<JamConfigDocument> {
    return this.mutate('Reveal jam results', (config, now) => mutation.revealJamResults(config, jamId, now));
  }

  async openLobby(input: HostLobbyInput): Promise<{ config: JamConfigDocument; lobby: LobbySession }> {
    let created: LobbySession | undefined;
    const config = await this.mutate('Open live lobby', async (document, now) => {
      created = mutation.openLobby(document, input, mutation.voterIdentity((await this.auth.getSession()).user), now);
    });
    return { config, lobby: created! };
  }

  closeLobby(lobbyId: string): Promise<JamConfigDocument> {
    return this.mutate('Close live lobby', (config) => mutation.closeLobby(config, lobbyId));
  }

  addComment(input: AddCommentInput): Promise<JamConfigDocument> {
    return this.mutate('Post comment', async (config, now) => {
      const user = (await this.auth.getSession()).user;
      mutation.addComment(config, input, { ...mutation.voterIdentity(user), avatarUrl: user?.avatarUrl }, now);
    });
  }

  toggleCommentReaction(input: ToggleCommentReactionInput): Promise<JamConfigDocument> {
    return this.mutate('React to comment', async (config) => {
      mutation.toggleCommentReaction(config, input, mutation.voterIdentity((await this.auth.getSession()).user));
    });
  }

  deleteComment(commentId: string): Promise<JamConfigDocument> {
    return this.mutate('Delete comment', async (config) => {
      mutation.deleteComment(config, commentId, mutation.voterIdentity((await this.auth.getSession()).user));
    });
  }

  inspectBuildSource(sourcePath: string) {
    return inspectBuildSource(sourcePath);
  }

  async deployGameBuild(rawInput: DeployGameBuildInput) {
    const input = deployGameBuildInputSchema.parse(rawInput);
    const version = normalizeVersion(input.version);
    if (Boolean(input.repoOwner) !== Boolean(input.repoName)) throw new Error('Enter both the GitHub repository owner and name.');
    let deployed: { game: GameProject; release: ReleaseInfo } | undefined;
    let cleanup: ((error: unknown) => Promise<void>) | undefined;
    const config = await this.mutate('Deploy game build', async (document, now, context) => {
      const { user } = await this.auth.getSession();
      const token = context.source === 'github' ? context.token : (await this.auth.getGitHubCredentials())?.token;
      const ref = context.settings.configRepo;
      const owner = input.repoOwner ?? ref?.owner;
      const name = input.repoName ?? ref?.repo;
      let repository: Parameters<typeof mutation.prepareBuildGame>[4];
      if (token && owner && name) {
        if (!/^[\w-]+$/.test(owner) || !/^(?!\.{1,2}$)[\w.-]+$/.test(name)) {
          throw new Error('Enter a valid GitHub repository owner and name.');
        }
        const shared = ref?.owner.toLowerCase() === owner.toLowerCase() && ref.repo.toLowerCase() === name.toLowerCase();
        const branch = shared ? ref.branch : (await this.github.getRepository(owner, name, token)).defaultBranch;
        repository = { owner, name, url: repoUrl(owner, name), branch, shared };
      }
      const game = mutation.prepareBuildGame(document, input, user, now, repository);
      const tagName = repository?.shared ? `${game.id}-v${version}` : `v${version}`;
      const previous = game.releases ?? (game.latestRelease ? [game.latestRelease] : []);
      if (previous.some((entry) => entry.version === version)) throw new Error('This version is already published. Choose a new version.');

      const staging = repository ? await mkdtemp(path.join(tmpdir(), 'friday-builds-publish-')) : undefined;
      try {
        const build = await packageBuildSource({
          ...input, targetDir: staging ?? this.localBuildsDir, gameId: game.id, engine: game.engine, version,
        });
        let release: ReleaseInfo;
        if (repository && token) {
          const { owner, name } = repository;
          release = await this.github.createReleaseWithAssets(owner, name, {
            ...build, tagName, name: `${game.title} v${version}`, body: input.releaseNotes ?? '',
          }, token);
          cleanup = async (error) => {
            if (error instanceof GitHubApiError && error.status >= 400 && error.status < 500) {
              await this.github.deleteRelease(owner, name, release.id, token);
            }
          };
        } else {
          release = localRelease(game, build, now);
          cleanup = async () => {
            await Promise.all([build.zipPath, path.join(this.localBuildsDir, build.manifestFileName)]
              .map((file) => rm(file, { force: true })));
          };
        }
        game.latestRelease = release;
        game.releases = [release, ...previous];
        if (repository && token && context.source === 'demo') {
          await this.saveDedicatedConfig(document, game, { owner: repository.owner, repo: repository.name,
            branch: repository.branch, filePath: 'friday-builds.json' }, token, now);
          cleanup = undefined;
        }
        deployed = { game, release };
        return game;
      } finally {
        if (staging) await rm(staging, { recursive: true, force: true });
      }
    }, (error) => cleanup?.(error));
    if (!deployed) throw new Error('The build could not be published.');
    return { config, game: mutation.getGame(config, deployed.game.id), release: deployed.release };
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
    if (!credentials) return { source: 'demo', settings };
    const key = JSON.stringify([
      credentials.login.toLowerCase(),
      ref.owner.toLowerCase(),
      ref.repo.toLowerCase(),
      ref.branch,
      ref.filePath,
    ]);
    return { source: 'github', key, ref, token: credentials.token, settings };
  }

  private async loadDemo() {
    const cached = await this.cache.getDemo();
    if (cached) return cached;
    const config = emptyConfig();
    const syncStatus: SyncStatus = { state: 'success', lastSyncedAt: new Date().toISOString(), source: 'demo' };
    await this.cache.saveDemo(config, syncStatus);
    return { config, syncStatus };
  }

  private async sync(context: Context, force: boolean, lightPoll = false): Promise<SyncResult> {
    if (context.source === 'demo') {
      const demo = await this.loadDemo();
      if (lightPoll) return { config: localFolders(demo.config, context.settings.localProjectFolders), syncStatus: this.getSyncStatus() };
      const syncStatus: SyncStatus = { state: 'success', lastSyncedAt: new Date().toISOString(), source: 'demo' };
      await this.cache.saveDemo(demo.config, syncStatus);
      return this.finishSync(demo.config, syncStatus, context.settings);
    }

    const cached = await this.cache.getGitHub(context.key);
    const lastSyncedAt = cached?.syncStatus.lastSyncedAt ?? null;
    if (!force && !lightPoll && cached?.syncStatus.state === 'success' && lastSyncedAt
      && Date.now() - Date.parse(lastSyncedAt) < context.settings.syncIntervalMinutes * 60_000) {
      return this.finishSync(cached.activity, cached.syncStatus, context.settings);
    }

    if (!lightPoll) {
      this.setSyncStatus({ state: 'syncing', source: 'github', lastSyncedAt });
    }
    let remote;
    try {
      remote = await this.readRemote(context, cached);
    } catch (error) {
      if (!cached && error instanceof GitHubApiError && error.status === 404) {
        try {
          await this.github.getRepository(context.ref.owner, context.ref.repo, context.token);
          const syncStatus: SyncStatus = { state: 'success', source: 'github', lastSyncedAt: new Date().toISOString() };
          return this.finishSync(emptyConfig(), syncStatus, context.settings);
        } catch (repoError) {
          const syncStatus: SyncStatus = { state: 'error', source: 'cache', lastSyncedAt, error: message(repoError) };
          return this.finishSync(emptyConfig(), syncStatus, context.settings);
        }
      }
      if (lightPoll && cached) {
        return { config: localFolders(cached.activity, context.settings.localProjectFolders), syncStatus: this.getSyncStatus() };
      }
      const syncStatus: SyncStatus = { state: 'error', source: 'cache', lastSyncedAt, error: message(error) };
      if (cached) await this.cache.saveGitHub(context.key, { ...cached, syncStatus }, cached.etag);
      return this.finishSync(cached?.activity ?? emptyConfig(), syncStatus, context.settings);
    }

    // Lightweight ETag poll: if friday-builds.json returned 304 Not Modified, skip per-game GitHub API fan-out!
    if (lightPoll && remote.notModified && cached) {
      return { config: localFolders(cached.activity, context.settings.localProjectFolders), syncStatus: this.getSyncStatus() };
    }

    const activity = withCachedActivity(remote.config, cached?.activity);
    const previousGames = new Map((cached?.activity.games ?? []).map((game) => [game.id, game]));
    const staleFullRefresh = !lastSyncedAt || (Date.now() - Date.parse(lastSyncedAt) >= context.settings.syncIntervalMinutes * 60_000);
    const shouldRefreshGame = (game: GameProject) => {
      if (force || !lightPoll || staleFullRefresh) return true;
      const previous = previousGames.get(game.id);
      return !previous || !sameRepository(game, previous);
    };

    let activityError: string | undefined;
    const toRefresh = activity.games
      .map((game, index) => ({ game, index }))
      .filter(({ game }) => shouldRefreshGame(game));
    for (let offset = 0; offset < toRefresh.length; offset += 4) {
      const chunk = toRefresh.slice(offset, offset + 4);
      const batch = await Promise.all(chunk.map(({ game }) => this.gameActivity(game, context.token, context.ref)));
      chunk.forEach(({ index }, batchIndex) => {
        activity.games[index] = batch[batchIndex].game;
      });
      activityError ??= batch.find((entry) => entry.error)?.error;
    }
    const syncStatus: SyncStatus = activityError
      ? { state: 'error', source: 'github', lastSyncedAt, error: activityError }
      : { state: 'success', source: 'github', lastSyncedAt: new Date().toISOString() };
    await this.cache.saveGitHub(context.key, { config: remote.config, sha: remote.sha, activity, syncStatus }, remote.etag);
    return this.finishSync(activity, syncStatus, context.settings);
  }

  private async readRemote(context: Pick<RemoteContext, 'ref' | 'token'>, cached: CachedRemote) {
    const file = await this.github.getConfigFile(context.ref, context.token, cached?.etag);
    if (file.notModified) {
      if (!cached) throw new GitHubApiError('GitHub returned an unchanged config without a local copy.', 304);
      return { config: cached.config, sha: cached.sha, etag: file.etag, notModified: true };
    }
    try {
      const config = jamConfigDocumentSchema.parse(JSON.parse(file.contentJson));
      return { config, sha: file.sha, etag: file.etag, notModified: false };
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

  private async saveDedicatedConfig(local: JamConfigDocument, game: GameProject, ref: ConfigRepoRef, token: string, now: string) {
    let config: JamConfigDocument;
    let sha: string | undefined;
    const context = { ref, token };
    try {
      ({ config, sha } = await this.readRemote(context, undefined));
    } catch (error) {
      if (!(error instanceof GitHubApiError) || error.status !== 404) throw error;
      config = emptyConfig();
    }
    const jam = local.jams.find(({ id }) => id === game.jamId)!;
    const sameJam = config.jams.find(({ id, number }) => id === jam.id || number === jam.number);
    const sameGame = config.games.find(({ id }) => id === game.id);
    if ((sameJam && (sameJam.id !== jam.id || sameJam.createdAt !== jam.createdAt))
      || (sameGame && (sameGame.jamId !== jam.id || sameGame.createdAt !== game.createdAt))) {
      throw new GitHubApiError('The repository already has a different jam or game with this ID.', 409);
    }
    const gameIds = [...new Set([...(sameJam?.gameIds ?? []), game.id])];
    config.jams = [...config.jams.filter(({ id }) => id !== jam.id), { ...jam, gameIds }];
    const developers = new Map(config.developers.map((developer) => [developer.id, developer]));
    for (const developer of jam.developers) developers.set(developer.id, developer);
    config.developers = [...developers.values()];
    config.games = [...config.games.filter(({ id }) => id !== game.id), {
      ...game, releases: game.releases?.filter((entry) => !entry.buildAsset?.downloadUrl.startsWith(LOCAL_BUILD_PROTOCOL)),
    }];
    if (local.activeJamId === jam.id && !config.activeJamId) config.activeJamId = jam.id;
    config.updatedAt = now;
    const validated = jamConfigDocumentSchema.parse(localFolders(config));
    await this.github.putConfigFile(ref, `${JSON.stringify(validated, null, 2)}\n`, 'Friday Builds: Deploy game build', sha, token);
  }

  private async gameActivity(game: GameProject, token: string, configRepo: ConfigRepoRef): Promise<{ game: GameProject; error?: string }> {
    if (game.repoUrl.startsWith(LOCAL_BUILD_PROTOCOL)) return { game };
    const [commits, releases] = await Promise.allSettled([
      this.github.listRecentCommits(game.repoOwner, game.repoName, game.defaultBranch, undefined, token),
      this.github.listReleases(game.repoOwner, game.repoName, token),
    ]);
    const updated = { ...game };
    if (commits.status === 'fulfilled') updated.recentCommits = commits.value;
    if (releases.status === 'fulfilled') {
      const discovered = gameReleases(releases.value, game, configRepo);
      const merged = new Map((game.releases ?? []).map((release) => [release.id, release]));
      for (const release of discovered) {
        const previous = merged.get(release.id);
        if (previous?.buildAsset && !release.buildAsset) continue;
        merged.set(release.id, { ...release, manifest: release.manifest ?? previous?.manifest });
      }
      updated.releases = [...merged.values()].sort((a, b) => compareVersions(b.version, a.version) || b.publishedAt.localeCompare(a.publishedAt));
      updated.latestRelease = latestBuild(updated.releases);
    }
    const failure = [commits, releases].find((result) => result.status === 'rejected');
    return {
      game: updated,
      error: failure ? `Could not refresh ${game.repoOwner}/${game.repoName}. ${message(failure.reason)}` : undefined,
    };
  }

  private mutate(commitMessage: string, operation: Mutation, onFailure?: (error: unknown) => Promise<void> | undefined): Promise<JamConfigDocument> {
    return this.operations.run(async () => {
      const context = await this.getContext();
      const now = new Date().toISOString();
      if (context.source === 'demo') {
        const { config, syncStatus } = await this.loadDemo();
        const validated = await this.withWriteCleanup(async () => {
          await operation(config, now, context);
          const validated = jamConfigDocumentSchema.parse({ ...config, updatedAt: now });
          await this.cache.saveDemo(validated, syncStatus);
          return validated;
        }, onFailure);
        this.setSyncStatus(syncStatus);
        return this.publishConfig(validated, context.settings);
      }

      const cached = await this.cache.getGitHub(context.key);
      const remote = await this.readRemoteForMutation(context, cached);
      // The Contents API checks this revision, so a concurrent edit cannot be overwritten.
      const { enriched, config, sha } = await this.withWriteCleanup(async () => {
        const enriched = await operation(remote.config, now, context);
        const config = jamConfigDocumentSchema.parse({ ...localFolders(remote.config), updatedAt: now });
        const { sha } = await this.github.putConfigFile(
          context.ref, `${JSON.stringify(config, null, 2)}\n`, `Friday Builds: ${commitMessage}`, remote.sha, context.token,
        );
        return { enriched, config, sha };
      }, onFailure);
      const activity = withCachedActivity(config, cached?.activity);
      if (enriched) activity.games = activity.games.map((game) => game.id === enriched.id ? enriched : game);
      const syncStatus: SyncStatus = { state: 'idle', lastSyncedAt: cached?.syncStatus.lastSyncedAt ?? null, source: 'github' };
      await this.cache.saveGitHub(context.key, { config, activity, sha, syncStatus });
      return this.finishSync(activity, syncStatus, context.settings).config;
    });
  }

  private async withWriteCleanup<T>(write: () => Promise<T>, cleanup?: (error: unknown) => Promise<void> | undefined): Promise<T> {
    try {
      return await write();
    } catch (error) {
      await cleanup?.(error)?.catch(() => console.error('Could not clean up the unpublished Friday Builds release.'));
      throw error;
    }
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
