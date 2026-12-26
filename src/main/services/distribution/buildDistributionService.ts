import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { GameLaunchOptions, IBuildDistributionService, IInstalledGamesStore, ISettingsStore } from '@shared/contracts/services';
import type { DownloadProgress, GameProject, ReleaseInfo, RunningGameSession } from '@shared/types/domain';
import { DownloadManager } from './downloadManager';
import { GameInstaller } from './gameInstaller';
import { GameLauncher } from './gameLauncher';
import { isSafeGameId } from './installPaths';

interface DistributionOptions {
  settingsStore: ISettingsStore;
  installedGamesStore: IInstalledGamesStore;
  localBuildsDir?: string;
}

interface DownloadTask {
  controller: AbortController;
  progress: DownloadProgress;
}

export class BuildDistributionService implements IBuildDistributionService {
  private readonly installer: GameInstaller;
  private readonly launcher: GameLauncher;
  private readonly operations = new Set<string>();
  private readonly downloads = new Map<string, DownloadTask>();
  private readonly events = new EventEmitter();

  constructor({ settingsStore, installedGamesStore, localBuildsDir }: DistributionOptions) {
    this.installer = new GameInstaller(settingsStore, installedGamesStore, new DownloadManager(localBuildsDir));
    this.launcher = new GameLauncher(installedGamesStore);
  }

  async installGame(game: GameProject, release: ReleaseInfo, authHeaders?: Record<string, string>) {
    return this.withExclusiveGame(game.id, async (key) => {
      const task: DownloadTask = {
        controller: new AbortController(),
        progress: {
          taskId: randomUUID(),
          gameId: game.id,
          releaseTag: release.tagName,
          version: release.version,
          phase: 'queued',
          bytesReceived: 0,
          totalBytes: release.buildAsset?.size ?? 0,
          percent: 0,
          speedBytesPerSec: 0,
        },
      };
      this.downloads.set(key, task);
      const report = (update: Partial<DownloadProgress>) => {
        task.progress = { ...task.progress, ...update };
        this.events.emit('progress', task.progress);
      };
      try {
        report({});
        const installed = await this.installer.installGame(game, release, authHeaders, task.controller.signal, report);
        this.downloads.delete(key);
        report({ phase: 'completed', percent: 100, speedBytesPerSec: 0 });
        return installed;
      } catch (error) {
        this.downloads.delete(key);
        const cancelled = task.controller.signal.aborted
          && error instanceof Error && error.name === 'AbortError';
        report(cancelled
          ? { phase: 'cancelled', speedBytesPerSec: 0 }
          : { phase: 'failed', speedBytesPerSec: 0, error: error instanceof Error ? error.message : 'Installation failed' });
        throw error;
      }
    });
  }

  async cancelDownload(gameId: string): Promise<void> {
    this.downloads.get(gameId.toLowerCase())?.controller.abort();
  }

  launchGame(gameId: string, options?: GameLaunchOptions): Promise<RunningGameSession> {
    return this.withExclusiveGame(gameId, () => this.launcher.launchGame(gameId, options));
  }

  stopGame(gameId: string): Promise<void> {
    return this.launcher.stopGame(gameId);
  }

  uninstallGame(gameId: string): Promise<void> {
    return this.withExclusiveGame(gameId, () => this.installer.uninstallGame(gameId));
  }

  getActiveDownloads(): DownloadProgress[] {
    return [...this.downloads.values()].map(({ progress }) => progress);
  }

  getRunningGames(): RunningGameSession[] {
    return this.launcher.getRunningGames();
  }

  onDownloadProgress(callback: (progress: DownloadProgress) => void): () => void {
    this.events.on('progress', callback);
    return () => this.events.off('progress', callback);
  }

  onRunningGamesChanged(callback: (sessions: RunningGameSession[]) => void): () => void {
    return this.launcher.onRunningGamesChanged(callback);
  }

  private async withExclusiveGame<T>(gameId: string, operation: (key: string) => Promise<T>): Promise<T> {
    if (!isSafeGameId(gameId)) throw new Error('Invalid game ID');
    const key = gameId.toLowerCase();
    if (this.operations.has(key)) throw new Error('Another operation is in progress for this game');
    if (this.launcher.isRunning(gameId)) throw new Error('Close the game before continuing');
    this.operations.add(key);
    try {
      return await operation(key);
    } finally {
      this.operations.delete(key);
    }
  }
}
