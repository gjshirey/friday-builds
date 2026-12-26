import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IInstalledGamesStore, ISettingsStore } from '@shared/contracts/services';
import { SAMPLE_FIXTURE_FILES } from '@shared/constants/fixtures';
import { releaseManifestSchema } from '@shared/schemas';
import type { AppSettings, GameProject, InstalledGame, ReleaseInfo } from '@shared/types/domain';
import { BuildDistributionService } from '@main/services/distribution/buildDistributionService';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const fixturesDir = path.join(repo, 'fixtures', 'sample-game', 'dist');
const game: GameProject = {
  id: 'signal-drift', jamId: 'sample', title: 'Signal Drift', slug: 'signal-drift',
  tagline: '', description: '', developerId: 'sample-dev', repoOwner: 'sample',
  repoName: 'signal-drift', repoUrl: 'https://github.com/sample/signal-drift',
  defaultBranch: 'main', engine: 'HTML5 / Canvas', status: 'playable', screenshots: [],
  tags: [], devlogs: [], createdAt: '2026-01-01', updatedAt: '2026-01-01',
};

async function fixtureRelease(manifestFilename: string, archiveFilename: string): Promise<ReleaseInfo> {
  const manifest = releaseManifestSchema.parse(JSON.parse(await readFile(path.join(fixturesDir, manifestFilename), 'utf8')));
  return {
    id: manifest.version, tagName: `v${manifest.version}`, version: manifest.version, name: manifest.name,
    body: manifest.notes ?? '', publishedAt: '2026-01-01', htmlUrl: game.repoUrl,
    prerelease: false, manifestAsset: null, manifest,
    buildAsset: {
      id: archiveFilename, name: archiveFilename, size: (await stat(path.join(fixturesDir, archiveFilename))).size,
      contentType: 'application/zip', downloadUrl: `fixture://${archiveFilename}`,
    },
  };
}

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

describe('sample build workflow', () => {
  let root: string;
  let service: BuildDistributionService;
  let installedGamesStore: IInstalledGamesStore;
  let v1: ReleaseInfo;
  let v11: ReleaseInfo;

  beforeAll(async () => {
    await promisify(execFile)(process.execPath, [path.join(repo, 'scripts', 'build-fixtures.mjs')], { cwd: repo });
    [v1, v11] = await Promise.all([
      fixtureRelease(SAMPLE_FIXTURE_FILES.SIGNAL_DRIFT_V1_MANIFEST, SAMPLE_FIXTURE_FILES.SIGNAL_DRIFT_V1_ZIP),
      fixtureRelease(SAMPLE_FIXTURE_FILES.SIGNAL_DRIFT_V1_1_MANIFEST, SAMPLE_FIXTURE_FILES.SIGNAL_DRIFT_V1_1_ZIP),
    ]);
  });

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'friday workflow & '));
    const settings: AppSettings = {
      installRootDir: path.join(root, 'games'), configRepo: null, githubOAuthClientId: '',
      autoCheckReleasesOnLaunch: true, syncIntervalMinutes: 15, localProjectFolders: {},
      launchMinimizesLauncher: false, demoModeEnabled: true,
    };
    const settingsStore: ISettingsStore = {
      get: async () => settings,
      update: async (patch) => ({ ...settings, ...patch }),
      setLocalProjectFolder: async () => settings,
    };
    installedGamesStore = memoryStore();
    service = new BuildDistributionService({ fixturesDir, installedGamesStore, settingsStore });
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

  it.runIf(process.platform === 'win32')('installs, headlessly launches, updates and uninstalls Signal Drift', async () => {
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
    const original = await readFile(path.join(first.installPath, 'game.html'), 'utf8');
    const upsert = vi.spyOn(installedGamesStore, 'upsert').mockRejectedValueOnce(new Error('Store unavailable'));
    try {
      await expect(service.installGame(game, v11)).rejects.toThrow('Store unavailable');
      await expect(installedGamesStore.get(game.id)).resolves.toEqual(first);
      await expect(readFile(path.join(first.installPath, 'game.html'), 'utf8')).resolves.toBe(original);
    } finally {
      upsert.mockRestore();
    }
    await expect(service.installGame(game, v11)).resolves.toMatchObject({ version: '1.1.0' });
  });

  it.runIf(process.platform === 'win32')('launches Ember Courier headlessly', async () => {
    vi.stubEnv('FRIDAY_BUILDS_HEADLESS', '1');
    const ember = { ...game, id: 'ember-courier', title: 'Ember Courier' };
    const release = await fixtureRelease(
      SAMPLE_FIXTURE_FILES.EMBER_COURIER_V1_MANIFEST, SAMPLE_FIXTURE_FILES.EMBER_COURIER_V1_ZIP,
    );
    const installed = await service.installGame(ember, release);
    try {
      await service.launchGame(ember.id);
      await vi.waitFor(() => expect(service.getRunningGames()).toEqual([]), { timeout: 10_000 });
      await expect(receiptFor(installed)).resolves.toMatchObject({ gameId: 'ember-courier', version: '1.0.0' });
    } finally {
      await service.stopGame(ember.id);
    }
  });
});
