import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IInstalledGamesStore, ISettingsStore } from '@shared/contracts/services';
import { LOCAL_BUILD_PROTOCOL } from '@shared/constants/fixtures';
import type { AppSettings, GameProject, InstalledGame, ReleaseInfo } from '@shared/types/domain';
import { BuildDistributionService } from '@main/services/distribution/buildDistributionService';
import { packageBuildSource } from '@main/services/distribution/buildPackager';

const game: GameProject = {
  id: 'test-game', jamId: 'week-1', title: 'Test Game', slug: 'test-game',
  tagline: '', description: '', developerId: 'dev-1', repoOwner: 'local',
  repoName: 'test-game', repoUrl: 'local-build://test-game',
  defaultBranch: 'main', engine: 'HTML5', status: 'playable', screenshots: [],
  tags: [], devlogs: [], createdAt: '2026-01-01', updatedAt: '2026-01-01',
};

function memoryStore(): IInstalledGamesStore {
  const records = new Map<string, InstalledGame>();
  return {
    list: async () => [...records.values()],
    getMap: async () => Object.fromEntries(records),
    get: async (id) => records.get(id) ?? null,
    upsert: async (record) => { records.set(record.gameId, record); },
    remove: async (id) => { records.delete(id); },
    recordPlaySession: async (id, seconds) => {
      const record = records.get(id);
      if (record) records.set(id, {
        ...record, playTimeSeconds: record.playTimeSeconds + seconds, lastPlayedAt: new Date().toISOString(),
      });
    },
  };
}

describe('build distribution workflow', () => {
  let root: string;
  let localBuildsDir: string;
  let service: BuildDistributionService;
  let installedGamesStore: IInstalledGamesStore;
  let v1: ReleaseInfo;
  let v11: ReleaseInfo;

  async function buildTempRelease(version: string, htmlBody: string): Promise<ReleaseInfo> {
    const sourceDir = path.join(root, `src-${version}`);
    await mkdir(sourceDir, { recursive: true });
    await writeFile(path.join(sourceDir, 'index.html'), htmlBody);
    const built = await packageBuildSource({
      sourcePath: sourceDir,
      targetDir: localBuildsDir,
      executableRelativePath: 'index.html',
      gameId: game.id,
      title: game.title,
      version,
      engine: 'HTML5',
    });
    return {
      id: version, tagName: `v${version}`, version, name: `${game.title} v${version}`,
      body: '', publishedAt: '2026-01-01', htmlUrl: '', prerelease: false, manifestAsset: null,
      manifest: built.manifest,
      buildAsset: {
        id: built.zipFileName, name: built.zipFileName, size: built.zipSize,
        contentType: 'application/zip', downloadUrl: `${LOCAL_BUILD_PROTOCOL}${built.zipFileName}`,
        sha256: built.sha256,
      },
    };
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'friday workflow & '));
    localBuildsDir = path.join(root, 'local-builds');
    const settings: AppSettings = {
      installRootDir: path.join(root, 'games'), configRepo: null, launcherRepo: null, githubOAuthClientId: '',
      autoCheckReleasesOnLaunch: true, syncIntervalMinutes: 15, localProjectFolders: {},
      launchMinimizesLauncher: false, soundEffectsEnabled: true, demoModeEnabled: false,
    };
    const settingsStore: ISettingsStore = {
      get: async () => settings,
      update: async (patch) => ({ ...settings, ...patch }),
      setLocalProjectFolder: async () => settings,
    };
    installedGamesStore = memoryStore();
    service = new BuildDistributionService({ localBuildsDir, installedGamesStore, settingsStore });
    [v1, v11] = await Promise.all([
      buildTempRelease('1.0.0', '<title>Test Game v1.0.0</title>'),
      buildTempRelease('1.1.0', '<title>Test Game v1.1.0</title>'),
    ]);
  });

  afterEach(async () => {
    await service.stopGame(game.id);
    vi.unstubAllEnvs();
    await rm(root, { force: true, recursive: true });
  });

  async function receiptFor(record: InstalledGame) {
    return JSON.parse(await readFile(path.join(record.installPath, 'last-launch.json'), 'utf8')) as {
      gameId: string; version: string; launchedAt: string;
    };
  }

  it.runIf(process.platform === 'win32')('installs, headlessly launches, updates and uninstalls a packaged build', async () => {
    vi.stubEnv('FRIDAY_BUILDS_HEADLESS', '1');
    const report = vi.fn();
    const running = vi.fn();
    const unsubscribeProgress = service.onDownloadProgress(report);
    const unsubscribeRunning = service.onRunningGamesChanged(running);
    try {
      const first = await service.installGame(game, v1);
      expect(first).toMatchObject({ version: '1.0.0', archiveSha256: v1.manifest?.sha256 });
      const session = await service.launchGame(game.id);
      expect(session.pid).toBeGreaterThan(0);
      await expect(service.uninstallGame(game.id)).rejects.toThrow(/close the game/i);
      await vi.waitFor(() => expect(service.getRunningGames()).toEqual([]), { timeout: 10_000 });
      await expect(receiptFor(first)).resolves.toMatchObject({
        gameId: game.id, version: '1.0.0', launchedAt: expect.any(String),
      });
      expect(running.mock.calls.map(([sessions]) => sessions.length)).toEqual([1, 0]);

      await installedGamesStore.recordPlaySession(game.id, 31);
      const previous = await installedGamesStore.get(game.id);
      const update = await service.installGame(game, v11);
      expect(update).toMatchObject({
        version: '1.1.0', installPath: first.installPath, archiveSha256: v11.manifest?.sha256,
        playTimeSeconds: previous?.playTimeSeconds, lastPlayedAt: previous?.lastPlayedAt,
      });
      expect(update.playTimeSeconds).toBeGreaterThanOrEqual(31);
      await expect(access(path.join(update.installPath, 'last-launch.json'))).rejects.toMatchObject({ code: 'ENOENT' });
      await service.launchGame(game.id);
      await vi.waitFor(() => expect(service.getRunningGames()).toEqual([]), { timeout: 10_000 });
      await expect(receiptFor(update)).resolves.toMatchObject({ gameId: game.id, version: '1.1.0' });
      expect(report.mock.calls.map(([progress]) => progress.phase)).toEqual(expect.arrayContaining([
        'queued', 'downloading', 'verifying', 'extracting', 'completed',
      ]));
      expect(service.getActiveDownloads()).toEqual([]);

      await service.uninstallGame(game.id);
      await expect(installedGamesStore.get(game.id)).resolves.toBeNull();
      await expect(access(path.dirname(first.installPath))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      unsubscribeProgress();
      unsubscribeRunning();
    }
  });

  it('restores the previous build when the installed game record could not be updated', async () => {
    const first = await service.installGame(game, v1);
    const original = await readFile(path.join(first.installPath, 'index.html'), 'utf8');
    const upsert = vi.spyOn(installedGamesStore, 'upsert').mockRejectedValueOnce(new Error('Store unavailable'));
    try {
      await expect(service.installGame(game, v11)).rejects.toThrow('Store unavailable');
      await expect(installedGamesStore.get(game.id)).resolves.toEqual(first);
      await expect(readFile(path.join(first.installPath, 'index.html'), 'utf8')).resolves.toBe(original);
    } finally {
      upsert.mockRestore();
    }
    await expect(service.installGame(game, v11)).resolves.toMatchObject({ version: '1.1.0' });
  });
});
