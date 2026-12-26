/// <reference lib="dom" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { FridayBuildsApi } from '@shared/ipc/channels';
import type { DownloadPhase, RunningGameSession } from '@shared/types/domain';
import type {} from '../../src/renderer/global';
import { installState } from '../../src/renderer/state/presentation';

function pickFiles(files: File[]) {
  const input = Object.assign(new EventTarget(), {
    files,
    click() { input.dispatchEvent(new Event(files.length ? 'change' : 'cancel')); },
  });
  vi.stubGlobal('document', { createElement: () => input });
}

async function createWeek(api: FridayBuildsApi) {
  const config = await api.jam.createJam({
    title: 'First Friday', theme: 'Lost and Found', description: '', rules: [],
    startsAt: '2026-12-25T12:00:00Z', deadlineAt: '2027-01-01T12:00:00Z',
    recommendedEngines: [], developers: [], setAsActive: true,
  });
  return config.jams[0];
}

async function chooseFolder(api: FridayBuildsApi) {
  const file = new File(['build data'], 'Lost.exe');
  Object.defineProperty(file, 'webkitRelativePath', { value: 'Lost-and-Found/Lost.exe' });
  pickFiles([file]);
  return (await api.app.selectFolder())!;
}

async function publishFolder(api: FridayBuildsApi, jamId: string) {
  return api.deploy.publishBuild({
    jamId, title: 'Search Party', version: '1.0.0',
    sourcePath: await chooseFolder(api), executableRelativePath: 'Lost.exe',
  });
}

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

  it('starts with an empty and signed-out launcher, then creates the first week', async () => {
    const api = (await import('../../src/renderer/api/client')).getClient();
    const bootstrap = await api.app.getBootstrap();
    expect(bootstrap.auth).toMatchObject({ authenticated: false, user: null });
    expect(bootstrap.settings.demoModeEnabled).toBe(false);
    expect(bootstrap.config).toMatchObject({
      activeJamId: null, developers: [], jams: [], games: [], votes: [], themeNominations: [],
    });
    const jam = await createWeek(api);
    expect(jam).toMatchObject({ number: 1, theme: 'Lost and Found', status: 'active' });
    expect((await api.jam.getConfig()).activeJamId).toBe(jam.id);
  });

  it('inspects a picked ZIP, recommends a playable file, and publishes a build to the week', async () => {
    vi.useRealTimers();
    const api = (await import('../../src/renderer/api/client')).getClient();
    const { id: jamId } = await createWeek(api);
    pickFiles([]);
    await expect(api.app.selectZipFile()).resolves.toBeNull();
    const zip = new JSZip();
    zip.file('index.html', '<title>Search Party</title>');
    zip.file('tools/start.cmd', '@echo off');
    const contents = await zip.generateAsync({ type: 'arraybuffer' });
    pickFiles([new File([contents], 'Search-Party.zip', { type: 'application/zip' })]);
    const path = (await api.app.selectZipFile())!;
    const inspected = await api.deploy.inspectSource(path);
    expect(inspected).toMatchObject({
      sourceType: 'zip', suggestedTitle: 'Search Party', fileCount: 2, totalBytes: contents.byteLength,
      executables: [
        { kind: 'html', relativePath: 'index.html', recommended: true },
        { kind: 'script', relativePath: 'tools/start.cmd', recommended: false },
      ],
    });
    const input = { jamId, title: inspected.suggestedTitle, version: '1.0.0', sourcePath: path, executableRelativePath: 'index.html' };
    await expect(api.deploy.publishBuild({ ...input, executableRelativePath: 'missing.exe' })).rejects.toThrow('playable file');
    const { config, game, release } = await api.deploy.publishBuild(input);
    expect(release).toMatchObject({ version: '1.0.0', manifest: { executable: 'index.html', gameId: game.id } });
    expect(config.games).toEqual([game]);
    expect(config.jams[0].gameIds).toEqual([game.id]);
  });

  it('cancels a transfer, retries cleanly, and installs the published update', async () => {
    const api = (await import('../../src/renderer/api/client')).getClient();
    const { id: jamId } = await createWeek(api);
    const { game: { id, title }, release } = await publishFolder(api, jamId);
    const phases: DownloadPhase[] = [];
    const unsubscribe = api.events.onDownloadProgress((progress) => phases.push(progress.phase));

    const cancelled = expect(api.library.installGame({ gameId: id })).rejects.toThrow('Installation cancelled');
    await vi.advanceTimersByTimeAsync(300);
    await api.library.cancelDownload(id);
    await cancelled;
    expect(phases).toEqual(['queued', 'downloading', 'cancelled']);
    expect((await api.app.getBootstrap()).activeDownloads).toHaveLength(0);
    expect(await api.library.listInstalled()).toEqual([]);

    const firstInstall = api.library.installGame({ gameId: id, releaseTag: release.tagName });
    await vi.runAllTimersAsync();
    expect((await firstInstall).version).toBe('1.0.0');
    expect(phases.slice(-3)).toEqual(['verifying', 'extracting', 'completed']);

    const published = await api.deploy.publishBuild({
      jamId, existingGameId: id, title, version: '1.1.0', releaseNotes: 'New level.',
      sourcePath: await chooseFolder(api), executableRelativePath: 'Lost.exe',
    });
    expect(published.config.games).toHaveLength(1);
    expect(published.game.releases?.map((build) => build.version)).toEqual(['1.1.0', '1.0.0']);
    const beforeUpdate = await api.app.getBootstrap();
    const game = beforeUpdate.config.games.find(({ id: gameId }) => gameId === id);
    expect(game).toBeDefined();
    expect(installState(beforeUpdate, game!)).toBe('update-available');
    const update = api.library.installGame({ gameId: id, releaseTag: published.release.tagName });
    await vi.runAllTimersAsync();
    expect((await update).version).toBe('1.1.0');
    expect(await api.library.listInstalled()).toHaveLength(1);
    unsubscribe();
  });

  it('saves a four-category ballot and replaces the same player’s previous ratings', async () => {
    const api = (await import('../../src/renderer/api/client')).getClient();
    const { id: jamId } = await createWeek(api);
    const { game: { id: gameId } } = await publishFolder(api, jamId);
    const scores = { overall: 4, theme: 5, fun: 4, art: 3 };
    const initial = await api.voting.castGameVote({ jamId, gameId, scores, comment: 'Loved the soundtrack.' });
    expect(initial.votes).toEqual([expect.objectContaining({ jamId, gameId, scores, comment: 'Loved the soundtrack.' })]);
    const updated = await api.voting.castGameVote({ jamId, gameId, scores: { ...scores, overall: 5 } });
    expect(updated.votes).toEqual([expect.objectContaining({ voterId: initial.votes[0].voterId, scores: { ...scores, overall: 5 } })]);
    await expect(api.voting.castGameVote({ jamId, gameId, scores: { ...scores, fun: 6 } })).rejects.toThrow();
    expect((await api.jam.getConfig()).votes).toEqual(updated.votes);
  });

  it('pitches a theme, toggles its upvote, and removes the nomination', async () => {
    const api = (await import('../../src/renderer/api/client')).getClient();
    const suggested = await api.voting.suggestTheme({ title: 'Tiny Worlds', pitch: 'Build on a smaller scale.' });
    const [nomination] = suggested.themeNominations;
    expect(nomination).toMatchObject({ title: 'Tiny Worlds', pitch: 'Build on a smaller scale.', voterIds: ['local-player'] });
    const undone = await api.voting.toggleThemeVote(nomination.id);
    expect(undone.themeNominations[0].voterIds).toEqual([]);
    const revoted = await api.voting.toggleThemeVote(nomination.id);
    expect(revoted.themeNominations[0].voterIds).toEqual(['local-player']);
    expect((await api.voting.removeThemeNomination(nomination.id)).themeNominations).toEqual([]);
  });

  it('keeps an archived jam’s game installed and available to play', async () => {
    const api = (await import('../../src/renderer/api/client')).getClient();
    const { id: jamId } = await createWeek(api);
    const { game: { id } } = await publishFolder(api, jamId);
    const install = api.library.installGame({ gameId: id });
    await vi.runAllTimersAsync();
    await install;

    const archived = await api.jam.archiveJam(jamId);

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
