import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InstalledGamesStore } from '@main/services/storage/installedGamesStore';
import { SettingsStore } from '@main/services/storage/settingsStore';
import type { InstalledGame } from '@shared/types/domain';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'friday-builds-storage-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function installedGame(gameId: string): InstalledGame {
  return {
    gameId,
    version: '1.0.0',
    releaseTag: 'v1.0.0',
    installPath: join(root, 'games', gameId),
    executablePath: join(root, 'games', gameId, 'game.exe'),
    executableRelativePath: 'game.exe',
    manifest: { schemaVersion: 1, gameId, name: gameId, version: '1.0.0', executable: 'game.exe', platform: 'win32' },
    installedAt: '2026-06-04T12:00:00.000Z',
    playTimeSeconds: 0,
    sizeBytes: 4096,
  };
}

describe('SettingsStore', () => {
  it('supplies defaults and atomically persists concurrent changes and local folders', async () => {
    const dataDir = join(root, 'nested', 'user-data');
    const installDir = join(root, 'games');
    const settings = new SettingsStore(dataDir, installDir);
    expect(await settings.get()).toMatchObject({ installRootDir: installDir, syncIntervalMinutes: 15, demoModeEnabled: false });
    await Promise.all([
      settings.update({ syncIntervalMinutes: 30 }),
      settings.setLocalProjectFolder('signal-drift', join(root, 'drift')),
      settings.setLocalProjectFolder('ember-courier', join(root, 'courier')),
    ]);
    const reloaded = new SettingsStore(dataDir, installDir);
    expect(await reloaded.get()).toMatchObject({
      syncIntervalMinutes: 30,
      localProjectFolders: { 'signal-drift': join(root, 'drift'), 'ember-courier': join(root, 'courier') },
    });
    await reloaded.setLocalProjectFolder('signal-drift', null);
    expect((await reloaded.get()).localProjectFolders).toEqual({ 'ember-courier': join(root, 'courier') });
    expect(await readdir(dataDir)).toEqual(['settings.json']);
  });

  it('recovers from corrupt data and rejects an invalid update without replacing valid settings', async () => {
    const file = join(root, 'settings.json');
    const settings = new SettingsStore(root, join(root, 'games'));
    await writeFile(file, '{invalid');
    expect((await settings.get()).installRootDir).toBe(join(root, 'games'));
    await settings.update({ syncIntervalMinutes: 22 });
    const initial = await readFile(file, 'utf8');
    await expect(settings.update({ syncIntervalMinutes: 0 })).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe(initial);
    expect(await readdir(root)).toEqual(['settings.json']);
  });
});

describe('InstalledGamesStore', () => {
  it('persists independent installs, replacements, and parallel play durations', async () => {
    const installed = new InstalledGamesStore(root);
    expect(await installed.getMap()).toEqual({});
    const drift = installedGame('signal-drift');
    const ember = installedGame('ember-courier');
    await Promise.all([installed.upsert(drift), installed.upsert(ember)]);
    await Promise.all([
      installed.recordPlaySession(drift.gameId, 13),
      installed.recordPlaySession(drift.gameId, 17),
    ]);
    const reloaded = new InstalledGamesStore(root);
    expect(await reloaded.getMap()).toMatchObject({ 'signal-drift': { playTimeSeconds: 30 }, 'ember-courier': ember });
    const played = await reloaded.get(drift.gameId);
    expect(played?.lastPlayedAt).toEqual(expect.any(String));
    if (!played) throw new Error('Expected to find the installed game.');
    await reloaded.upsert({ ...played, version: '1.1.0', releaseTag: 'v1.1.0' });
    expect(await installed.get(drift.gameId)).toMatchObject({ version: '1.1.0', playTimeSeconds: 30 });
    await reloaded.remove(ember.gameId);
    expect(await installed.get(ember.gameId)).toBeNull();
    expect(await installed.list()).toHaveLength(1);
    expect(await readdir(root)).toEqual(['installed-games.json']);
  });

  it('recovers from a corrupt registry and preserves valid entries alongside invalid records', async () => {
    const path = join(root, 'installed-games.json');
    const installed = new InstalledGamesStore(root);
    await writeFile(path, 'broken');
    expect(await installed.list()).toEqual([]);
    const drift = installedGame('signal-drift');
    await writeFile(path, JSON.stringify([drift, { gameId: 'broken' }]));
    expect(await installed.list()).toEqual([drift]);
    await expect(installed.recordPlaySession(drift.gameId, -1)).rejects.toThrow('non-negative');
    expect(await installed.get(drift.gameId)).toEqual(drift);
  });
});
