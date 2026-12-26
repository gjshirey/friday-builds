/// <reference lib="dom" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FridayBuildsApi } from '@shared/ipc/channels';
import type { DownloadPhase, RunningGameSession } from '@shared/types/domain';
import type {} from '../../src/renderer/global';
import { installState } from '../../src/renderer/state/presentation';

describe('renderer IPC client', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubGlobal('window', { setInterval, clearInterval, setTimeout });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uses the desktop bridge even when its bootstrap rejects', async () => {
    const { getClient, isPreview } = await import('../../src/renderer/api/client');
    const preview = getClient();
    const native: FridayBuildsApi = {
      ...preview, app: { ...preview.app, getBootstrap: async () => { throw new Error('Desktop connection unavailable'); } },
    };
    vi.stubGlobal('window', { fridayBuilds: native });

    expect(getClient()).toBe(native);
    expect(isPreview()).toBe(false);
    await expect(getClient().app.getBootstrap()).rejects.toThrow('Desktop connection unavailable');
  });

  it('cancels a demo transfer, retries cleanly, and installs the published update', async () => {
    const api = (await import('../../src/renderer/api/client')).getClient();
    const id = 'signal-drift';
    const phases: DownloadPhase[] = [];
    const unsubscribe = api.events.onDownloadProgress((progress) => phases.push(progress.phase));

    const cancelled = expect(api.library.installGame({ gameId: id })).rejects.toThrow('Installation cancelled');
    await vi.advanceTimersByTimeAsync(300);
    await api.library.cancelDownload(id);
    await cancelled;
    expect(phases).toEqual(['queued', 'downloading', 'cancelled']);
    expect((await api.app.getBootstrap()).activeDownloads).toHaveLength(0);
    expect(await api.library.listInstalled()).toEqual([]);

    const firstInstall = api.library.installGame({ gameId: id, releaseTag: 'v1.0.0' });
    await vi.runAllTimersAsync();
    expect((await firstInstall).version).toBe('1.0.0');
    expect(phases.slice(-3)).toEqual(['verifying', 'extracting', 'completed']);

    await api.jam.publishSampleUpdate(id);
    const beforeUpdate = await api.app.getBootstrap();
    const game = beforeUpdate.config.games.find(({ id: gameId }) => gameId === id);
    expect(game).toBeDefined();
    expect(installState(beforeUpdate, game!)).toBe('update-available');
    const update = api.library.installGame({ gameId: id, releaseTag: 'v1.1.0' });
    await vi.runAllTimersAsync();
    expect((await update).version).toBe('1.1.0');
    expect(await api.library.listInstalled()).toHaveLength(1);
    unsubscribe();
  });

  it('keeps an archived jam’s game installed and available to play', async () => {
    const api = (await import('../../src/renderer/api/client')).getClient();
    const id = 'signal-drift';
    const install = api.library.installGame({ gameId: id });
    await vi.runAllTimersAsync();
    await install;

    const config = await api.jam.getConfig();
    const jamId = config.activeJamId;
    expect(jamId).toBeTruthy();
    const archived = await api.jam.archiveJam(jamId!);

    expect(archived.activeJamId).toBeNull();
    expect(archived.jams.find((jam) => jam.id === jamId)?.status).toBe('archived');
    expect(archived.games.some((game) => game.id === id)).toBe(true);
    expect((await api.library.listInstalled())[0]?.gameId).toBe(id);

    const events: RunningGameSession[][] = [];
    api.events.onRunningGamesChanged((sessions) => events.push(sessions));
    await api.library.launchGame(id);
    await api.library.stopGame(id);
    expect(events).toEqual([[expect.objectContaining({ gameId: id })], []]);

    await api.library.uninstallGame(id);
    expect(await api.library.listInstalled()).toEqual([]);
    expect((await api.jam.getConfig()).games.some((game) => game.id === id)).toBe(true);
  });
});
