import { mkdir, mkdtemp, realpath, rename, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import type { IInstalledGamesStore, ISettingsStore } from '@shared/contracts/services';
import type { DownloadProgress, GameProject, InstalledGame, ReleaseInfo } from '@shared/types/domain';
import type { DownloadManager } from './downloadManager';
import { isSafeGameId, resolveWithin, statIfPresent } from './installPaths';
import { extractSafeZip } from './safeZipExtractor';

type ReportProgress = (update: Partial<DownloadProgress>) => void;

async function removeEmptyDirectory(directory: string) {
  await rmdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code ?? '')) throw error;
  });
}

async function cleanup(directory: string) {
  await rm(directory, { recursive: true, force: true }).catch((error: unknown) => {
    console.error('Could not remove build transaction directory', error);
  });
}

export class GameInstaller {
  constructor(
    private readonly settings: ISettingsStore,
    private readonly installed: IInstalledGamesStore,
    private readonly downloader: DownloadManager,
  ) {}

  async installGame(
    game: GameProject,
    release: ReleaseInfo,
    headers: Record<string, string> | undefined,
    signal: AbortSignal,
    report: ReportProgress,
  ): Promise<InstalledGame> {
    const asset = release.buildAsset;
    if (!asset) throw new Error('This release has no Windows build');
    const assetHash = asset.sha256?.toLowerCase();
    const manifestHash = release.manifest?.sha256?.toLowerCase();
    if (assetHash && manifestHash && assetHash !== manifestHash) {
      throw new Error('Release SHA-256 checksums disagree');
    }

    const { configured, gameDir, current } = await this.getInstallPaths(game.id, true);
    const transaction = await mkdtemp(path.join(gameDir, '.install-'));
    const archive = path.join(transaction, 'release.zip');
    const staging = path.join(transaction, 'build');
    const previous = path.join(transaction, 'previous');
    let retainTransaction = false;
    try {
      report({ phase: 'downloading', totalBytes: asset.size });
      const { sha256 } = await this.downloader.download({
        url: asset.downloadUrl,
        destination: archive,
        expectedSha256: assetHash ?? manifestHash,
        headers,
        signal,
        onProgress: report,
        onVerifying: () => report({ phase: 'verifying' }),
      });
      report({ phase: 'extracting' });
      const { manifest, sizeBytes } = await extractSafeZip(archive, staging, { signal });
      if (manifest.gameId !== game.id || manifest.version !== release.version) {
        throw new Error('Build manifest does not match the requested game and version');
      }

      const existing = await this.installed.get(game.id);
      const record: InstalledGame = {
        gameId: game.id,
        version: manifest.version,
        releaseTag: release.tagName,
        installPath: current,
        executablePath: resolveWithin(current, manifest.executable),
        executableRelativePath: manifest.executable,
        manifest,
        installedAt: new Date().toISOString(),
        lastPlayedAt: existing?.lastPlayedAt,
        playTimeSeconds: existing?.playTimeSeconds ?? 0,
        sizeBytes,
        archiveSha256: sha256,
      };
      const previousDirectory = await this.hasCurrentDirectory(current);
      if (previousDirectory && (!existing || !this.matchesInstallPath(existing.installPath, current, configured, game.id))) {
        throw new Error('A directory already occupies this game install path');
      }
      signal.throwIfAborted();

      if (previousDirectory) await rename(current, previous);
      let promoted = false;
      try {
        await rename(staging, current);
        promoted = true;
        await this.installed.upsert(record);
      } catch (error) {
        try {
          if (promoted) await rename(current, staging);
          if (previousDirectory) await rename(previous, current);
        } catch (rollbackError) {
          retainTransaction = true;
          throw new AggregateError([error, rollbackError], 'Install failed and the previous build could not be restored');
        }
        throw error;
      }
      return record;
    } finally {
      if (!retainTransaction) await cleanup(transaction);
    }
  }

  async uninstallGame(gameId: string): Promise<void> {
    const existing = await this.installed.get(gameId);
    if (!existing) return;
    const { configured, gameDir, current } = await this.getInstallPaths(gameId, false);
    if (!this.matchesInstallPath(existing.installPath, current, configured, gameId)) {
      throw new Error('Installed game path is outside its expected directory');
    }
    if (!(await this.hasCurrentDirectory(current))) {
      await this.installed.remove(gameId);
      return;
    }

    const transaction = await mkdtemp(path.join(path.dirname(gameDir), '.uninstall-'));
    const removed = path.join(transaction, 'build');
    let moved = false;
    let retainTransaction = false;
    try {
      await rename(current, removed);
      moved = true;
      await this.installed.remove(gameId);
    } catch (error) {
      if (moved) {
        try {
          await rename(removed, current);
        } catch (rollbackError) {
          retainTransaction = true;
          throw new AggregateError([error, rollbackError], 'Uninstall failed and the build could not be restored');
        }
      }
      throw error;
    } finally {
      if (!retainTransaction) await cleanup(transaction);
    }
    await removeEmptyDirectory(gameDir);
  }

  private async getInstallPaths(gameId: string, create: boolean) {
    if (!isSafeGameId(gameId)) throw new Error('Invalid game ID');
    const configured = path.resolve((await this.settings.get()).installRootDir);
    if (create) await mkdir(configured, { recursive: true });
    const root = await statIfPresent(configured) ? await realpath(configured) : configured;
    const gameDir = resolveWithin(root, gameId);
    if (create) await mkdir(gameDir, { recursive: true });
    const directory = await statIfPresent(gameDir);
    if (directory && !directory.isDirectory()) throw new Error('Invalid game install directory');
    return { configured, gameDir, current: resolveWithin(gameDir, 'current') };
  }

  private async hasCurrentDirectory(current: string) {
    const directory = await statIfPresent(current);
    if (directory && !directory.isDirectory()) throw new Error('Invalid current build directory');
    return directory !== null;
  }

  private matchesInstallPath(installPath: string, current: string, configured: string, gameId: string) {
    const recorded = path.resolve(installPath);
    return recorded === current || recorded === path.join(configured, gameId, 'current');
  }
}
