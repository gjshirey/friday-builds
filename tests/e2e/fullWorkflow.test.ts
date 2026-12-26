import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, expect, it, vi } from 'vitest';
import { createCoreServices } from '@main/services';
import { BuildDistributionService } from '@main/services/distribution/buildDistributionService';
import { MemorySecretStore } from '@main/services/storage/memorySecretStore';
import { isNewerVersion } from '@shared/utils/semver';
import type { DownloadProgress, InstalledGame } from '@shared/types/domain';

const tempDirs: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

async function launchHeadlessly(distribution: BuildDistributionService, game: InstalledGame) {
  vi.stubEnv('FRIDAY_BUILDS_HEADLESS', '1');
  const finished = new Promise<void>((resolve) => {
    const unsubscribe = distribution.onRunningGamesChanged((sessions) => {
      if (!sessions.length) {
        unsubscribe();
        resolve();
      }
    });
  });
  expect(await distribution.launchGame(game.gameId)).toMatchObject({ gameId: game.gameId, executablePath: game.executablePath });
  await finished;
  const receipt = JSON.parse(await readFile(path.join(game.installPath, 'last-launch.json'), 'utf8')) as {
    gameId: string; version: string; launchedAt: string;
  };
  expect(receipt).toMatchObject({ gameId: game.gameId, version: game.version });
  expect(Number.isFinite(Date.parse(receipt.launchedAt))).toBe(true);
}

it('deploys, installs, launches and updates a local HTML5 game from a clean slate', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'friday-builds-e2e-'));
  tempDirs.push(root);
  const fixturesDir = path.join(root, 'fixtures');
  const options = {
    userDataDir: path.join(root, 'userData'), defaultInstallRootDir: path.join(root, 'games'), fixturesDir,
    secretStore: new MemorySecretStore(),
  };
  const core = createCoreServices(options);
  const distribution = new BuildDistributionService({ ...core, fixturesDir });
  expect(await core.jamService.getConfig()).toMatchObject({ activeJamId: null, developers: [], jams: [], games: [] });

  const { activeJamId } = await core.jamService.createJam({
    title: 'Neon Foundry', theme: 'Zero Gravity Postal Service', description: '', rules: [],
    startsAt: '2026-06-05T12:00:00.000Z', deadlineAt: '2026-06-07T12:00:00.000Z',
    recommendedEngines: [], developers: [], setAsActive: true,
  });
  const source = path.join(root, 'parcel-orbit-html5');
  await mkdir(source);
  await writeFile(path.join(source, 'index.html'), '<title>Parcel Orbit</title>');
  const input = { jamId: activeJamId!, title: 'Parcel Orbit', engine: 'HTML5', executableRelativePath: 'index.html' };
  expect(await core.jamService.inspectBuildSource(source)).toMatchObject({
    suggestedTitle: 'Parcel Orbit', executables: [{ relativePath: input.executableRelativePath, kind: 'html', recommended: true }],
  });

  const first = await core.jamService.deployGameBuild({ ...input, sourcePath: source, version: 'v1.0.0' });
  const developer = { id: 'local-player', displayName: 'Local Player' };
  expect(first.config.developers).toMatchObject([developer]);
  expect(first.config.jams[0].developers).toMatchObject([developer]);
  expect(first.game).toMatchObject({ status: 'playable', developerId: 'local-player' });
  expect(first.release).toMatchObject({
    version: '1.0.0', tagName: 'v1.0.0', manifest: { executable: 'LaunchGame.cmd' },
    buildAsset: { downloadUrl: 'local-build://parcel-orbit-win64-v1.0.0.zip', sha256: expect.stringMatching(/^[a-f0-9]{64}$/) },
  });

  const phases: DownloadProgress['phase'][] = [];
  const unsubscribe = distribution.onDownloadProgress(({ phase }) => phases.push(phase));
  const installed = await distribution.installGame(first.game, first.release);
  unsubscribe();
  expect(phases).toEqual(expect.arrayContaining(['downloading', 'verifying', 'extracting', 'completed']));
  expect(installed.executableRelativePath).toBe('LaunchGame.cmd');
  expect(installed.archiveSha256).toBe(first.release.buildAsset!.sha256);
  if (process.platform === 'win32') await launchHeadlessly(distribution, installed);

  const archive = new JSZip().file('game-export/index.html', '<title>Parcel Orbit: New Docks</title>');
  const sourceZip = path.join(root, 'parcel-orbit-v1.1.0.zip');
  await writeFile(sourceZip, await archive.generateAsync({ type: 'nodebuffer' }));
  const updated = await core.jamService.deployGameBuild({ ...input, sourcePath: sourceZip, version: '1.1.0', existingGameId: first.game.id });
  expect(updated.config.developers).toHaveLength(1);
  expect(updated.config.jams[0].gameIds).toEqual([first.game.id]);
  expect(updated.game.releases?.map(({ version }) => version)).toEqual(['1.1.0', '1.0.0']);
  expect(isNewerVersion(updated.release.version, installed.version)).toBe(true);
  const installedUpdate = await distribution.installGame(updated.game, updated.release);
  expect(await readFile(path.join(installedUpdate.installPath, 'index.html'), 'utf8')).toContain('New Docks');
  if (process.platform === 'win32') await launchHeadlessly(distribution, installedUpdate);
  const reopened = createCoreServices(options);
  expect((await reopened.jamService.getConfig()).games).toEqual([updated.game]);
  await expect(reopened.jamService.deployGameBuild({ ...input, sourcePath: sourceZip, version: '1.1.0', existingGameId: first.game.id }))
    .rejects.toThrow('already published');

  const archived = await reopened.jamService.archiveJam(activeJamId!);
  expect(archived).toMatchObject({ activeJamId: null, jams: [{ status: 'archived' }], games: [{ id: first.game.id }] });
  expect(await reopened.installedGamesStore.get(first.game.id)).toMatchObject({ version: '1.1.0' });
  await distribution.uninstallGame(first.game.id);
  expect(await reopened.installedGamesStore.get(first.game.id)).toBeNull();
}, 15_000);
