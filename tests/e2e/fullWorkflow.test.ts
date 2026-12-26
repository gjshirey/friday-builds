import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCoreServices } from '@main/services';
import { BuildDistributionService } from '@main/services/distribution/buildDistributionService';
import { MemorySecretStore } from '@main/services/storage/memorySecretStore';
import { isNewerVersion } from '@shared/utils/semver';
import type { DownloadProgress } from '@shared/types/domain';

const fixturesDir = path.resolve(process.cwd(), 'fixtures/sample-game/dist');
const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'friday-builds-e2e-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Friday Builds complete integrated workflow (Services + Distribution)', () => {
  it('runs the full Definition of Done: create jam -> register 2 devs/repos -> discover -> install -> launch -> detect & install update -> archive jam retaining library', async () => {
    const rootDir = await makeTempDir();
    const userDataDir = path.join(rootDir, 'userData');
    const installRootDir = path.join(rootDir, 'games');
    const secretStore = new MemorySecretStore();

    const core = createCoreServices({
      userDataDir,
      defaultInstallRootDir: installRootDir,
      fixturesDir,
      secretStore,
    });
    const distribution = new BuildDistributionService({
      ...core,
      fixturesDir,
    });

    // 1. Bootstrap in demo mode with bundled sample jam + fixture checksums
    const initialConfig = await core.jamService.getConfig();
    expect(initialConfig.activeJamId).toBe('jam-12');
    expect(initialConfig.games.length).toBeGreaterThanOrEqual(4);

    // 2. Create a new jam with two developers and register two repositories
    const devA = {
      id: 'dev-jordan',
      githubUsername: 'jordan-builds',
      displayName: 'Jordan Vance',
      role: 'Design & Code',
      accentColor: '#e8913a',
    };
    const devB = {
      id: 'dev-sam',
      githubUsername: 'sam-pixels',
      displayName: 'Sam Rivera',
      role: 'Art & Audio',
      accentColor: '#67e8f9',
    };

    const withNewJam = await core.jamService.createJam({
      title: 'Neon Foundry',
      theme: 'Zero Gravity Postal Service',
      description: 'Deliver fragile parcels across an orbital ring in under five minutes.',
      rules: ['Windows ZIP build with friday-builds.manifest.json', 'Original audio or CC0 only'],
      startsAt: new Date(Date.now() - 3600_000).toISOString(),
      deadlineAt: new Date(Date.now() + 72 * 3600_000).toISOString(),
      starterRepoUrl: 'https://github.com/friday-builds/starter-template',
      recommendedEngines: ['Godot', 'Unity', 'Love2D'],
      developers: [devA, devB],
      setAsActive: true,
    });

    const createdJam = withNewJam.jams.find((j) => j.title === 'Neon Foundry');
    expect(createdJam).toBeDefined();
    expect(withNewJam.activeJamId).toBe(createdJam!.id);
    expect(createdJam!.developers).toHaveLength(2);

    const afterReg1 = await core.jamService.registerGame({
      jamId: createdJam!.id,
      title: 'Parcel Orbit',
      tagline: 'Tether packages between spinning docks.',
      description: 'A physics courier game set in low orbit.',
      developerId: devA.id,
      repoOwner: devA.githubUsername,
      repoName: 'parcel-orbit',
      engine: 'Godot',
      status: 'in-progress',
    });
    const afterReg2 = await core.jamService.registerGame({
      jamId: createdJam!.id,
      title: 'Solar Stamp',
      tagline: 'Sort cosmic mail before solar flares hit.',
      description: 'Fast arcade sorting under shifting gravity.',
      developerId: devB.id,
      repoOwner: devB.githubUsername,
      repoName: 'solar-stamp',
      engine: 'Love2D',
      status: 'playable',
    });

    const refreshedJam = afterReg2.jams.find((j) => j.id === createdJam!.id)!;
    expect(refreshedJam.gameIds).toHaveLength(2);
    expect(afterReg1.games.some((g) => g.title === 'Parcel Orbit')).toBe(true);
    expect(afterReg2.games.some((g) => g.title === 'Solar Stamp')).toBe(true);

    // 3. Discover published game build (Signal Drift v1.0.0)
    const discovered = await core.jamService.discoverRepo('alexchen-dev', 'signal-drift');
    expect(discovered.exists).toBe(true);
    expect(discovered.latestRelease?.tagName).toBe('v1.0.0');
    expect(discovered.latestRelease?.buildAsset?.sha256).toMatch(/^[a-f0-9]{64}$/);

    const signalDriftV1 = afterReg2.games.find((g) => g.id === 'signal-drift')!;
    expect(signalDriftV1.latestRelease?.version).toBe('1.0.0');

    // 4. Download & install Signal Drift v1.0.0 with live progress events
    const progressEvents: DownloadProgress[] = [];
    const unsubProgress = distribution.onDownloadProgress((p) => progressEvents.push(p));
    const installedV1 = await distribution.installGame(signalDriftV1, signalDriftV1.latestRelease!);
    unsubProgress();

    expect(installedV1.gameId).toBe('signal-drift');
    expect(installedV1.version).toBe('1.0.0');
    expect(progressEvents.some((p) => p.phase === 'downloading')).toBe(true);
    expect(progressEvents.some((p) => p.phase === 'verifying')).toBe(true);
    expect(progressEvents.some((p) => p.phase === 'extracting')).toBe(true);
    expect(progressEvents.at(-1)?.phase).toBe('completed');

    // 5. Launch installed v1.0.0 build headlessly and verify launch receipt
    const prevHeadless = process.env.FRIDAY_BUILDS_HEADLESS;
    process.env.FRIDAY_BUILDS_HEADLESS = '1';
    try {
      const doneV1 = new Promise<void>((resolve) => {
        const unsub = distribution.onRunningGamesChanged((sessions) => {
          if (sessions.length === 0) {
            unsub();
            resolve();
          }
        });
      });
      await distribution.launchGame('signal-drift');
      await doneV1;

      const receiptV1 = JSON.parse(
        await readFile(path.join(installedV1.installPath, 'last-launch.json'), 'utf8')
      ) as { gameId: string; version: string };
      expect(receiptV1.gameId).toBe('signal-drift');
      expect(receiptV1.version).toBe('1.0.0');

      // 6. Publish newer v1.1.0 release, detect update, install, and launch v1.1.0
      const updatedConfig = await core.jamService.publishSampleUpdate('signal-drift');
      const signalDriftV11 = updatedConfig.games.find((g) => g.id === 'signal-drift')!;
      expect(signalDriftV11.latestRelease?.version).toBe('1.1.0');
      expect(isNewerVersion(signalDriftV11.latestRelease!.version, installedV1.version)).toBe(true);

      const installedV11 = await distribution.installGame(signalDriftV11, signalDriftV11.latestRelease!);
      expect(installedV11.version).toBe('1.1.0');

      const doneV11 = new Promise<void>((resolve) => {
        const unsub = distribution.onRunningGamesChanged((sessions) => {
          if (sessions.length === 0) {
            unsub();
            resolve();
          }
        });
      });
      await distribution.launchGame('signal-drift');
      await doneV11;

      const receiptV11 = JSON.parse(
        await readFile(path.join(installedV11.installPath, 'last-launch.json'), 'utf8')
      ) as { gameId: string; version: string };
      expect(receiptV11.gameId).toBe('signal-drift');
      expect(receiptV11.version).toBe('1.1.0');
    } finally {
      if (prevHeadless === undefined) delete process.env.FRIDAY_BUILDS_HEADLESS;
      else process.env.FRIDAY_BUILDS_HEADLESS = prevHeadless;
    }

    // 7. Archive both Signal Horizon and Neon Foundry while verifying all games stay in permanent library
    const archivedSignalJam = await core.jamService.archiveJam('jam-12');
    expect(archivedSignalJam.jams.find((j) => j.id === 'jam-12')?.status).toBe('archived');
    expect(archivedSignalJam.games.some((g) => g.id === 'signal-drift')).toBe(true);
    expect(archivedSignalJam.games.some((g) => g.id === 'ember-courier')).toBe(true);

    const archivedNewJam = await core.jamService.archiveJam(createdJam!.id);
    expect(archivedNewJam.activeJamId).toBeNull();
    expect(archivedNewJam.jams.find((j) => j.id === createdJam!.id)?.status).toBe('archived');
    expect(archivedNewJam.games.some((g) => g.title === 'Parcel Orbit')).toBe(true);
    expect(archivedNewJam.games.some((g) => g.title === 'Solar Stamp')).toBe(true);

    // Installed game remains tracked & uninstallable after archival
    expect((await core.installedGamesStore.get('signal-drift'))?.version).toBe('1.1.0');
    await distribution.uninstallGame('signal-drift');
    expect(await core.installedGamesStore.get('signal-drift')).toBeNull();
  });
});
