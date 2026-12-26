import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoreServices } from '@main/services';
import { AuthService } from '@main/services/github/authService';
import { GitHubClient } from '@main/services/github/githubClient';
import { JamService } from '@main/services/jam/jamService';
import { MemorySecretStore } from '@main/services/storage/memorySecretStore';
import { MetadataCacheStore } from '@main/services/storage/metadataCacheStore';
import { SettingsStore } from '@main/services/storage/settingsStore';
import { SAMPLE_FIXTURE_FILES as fixtures } from '@shared/constants/fixtures';
import { jamConfigDocumentSchema } from '@shared/schemas';
import type { CreateJamInput, JamConfigDocument, ReleaseManifest } from '@shared/types/domain';

const pat = 'github_pat_jam_unit_test';
const ref = { owner: 'jam-team', repo: 'config', branch: 'main', filePath: 'friday-builds.json' };
const jamInput: CreateJamInput = {
  title: 'After Midnight',
  theme: 'Last Bus',
  description: 'Make a short game about a missed connection.',
  rules: ['Ship a playable Windows build.'],
  startsAt: '2026-06-05T12:00:00.000Z',
  deadlineAt: '2026-06-07T12:00:00.000Z',
  recommendedEngines: ['Godot'],
  developers: [
    { id: 'dan', githubUsername: 'dan-dev', displayName: 'Dan', accentColor: '#1a5694' },
    { id: 'sam', githubUsername: 'sam-dev', displayName: 'Sam', accentColor: '#ac741f' },
  ],
  setAsActive: true,
};

let root: string;
let userDataDir: string;
let fixturesDir: string;
let installDir: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'friday-builds-jam-'));
  userDataDir = join(root, 'user-data');
  fixturesDir = join(root, 'fixtures');
  installDir = join(root, 'games');
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function core() {
  return createCoreServices({
    userDataDir, defaultInstallRootDir: installDir, fixturesDir, secretStore: new MemorySecretStore(),
  });
}

async function fixtureArchive(gameId: string, version: string, zipName: string, manifestName: string) {
  await mkdir(fixturesDir, { recursive: true });
  const manifest: ReleaseManifest = {
    schemaVersion: 1, gameId, version, name: gameId, executable: 'bin/sample.exe', platform: 'win32',
  };
  const zip = new JSZip();
  zip.file('friday-builds.manifest.json', JSON.stringify(manifest));
  zip.file(manifest.executable, 'sample test executable');
  const archive = await zip.generateAsync({ type: 'nodebuffer' });
  const sha256 = createHash('sha256').update(archive).digest('hex');
  await Promise.all([
    writeFile(join(fixturesDir, zipName), archive),
    writeFile(join(fixturesDir, manifestName), JSON.stringify({ ...manifest, sha256 })),
  ]);
  return { size: archive.length, sha256 };
}

describe('JamService demo mode', () => {
  it('seeds both jams, manages the lifecycle and keeps archived games and local folders across reload', async () => {
    const { jamService: jam, settingsStore } = core();
    const changed = vi.fn();
    const stop = jam.onConfigUpdated(changed);
    const seed = await jam.getConfig();
    expect(seed.activeJamId).toBe('jam-12');
    expect(seed.jams).toEqual([
      expect.objectContaining({ number: 12, title: 'Signal Horizon', theme: 'Lost Transmissions', status: 'active' }),
      expect.objectContaining({ number: 11, title: 'Clockwork Echoes', theme: 'One Minute Loop', status: 'archived' }),
    ]);
    expect(seed.games.map((game) => game.id)).toEqual(['signal-drift', 'ember-courier', 'rust-orbit', 'glass-harbor']);
    expect(await jam.discoverRepo('alexchen-dev', 'signal-drift')).toMatchObject({
      exists: true, latestRelease: { tagName: 'v1.0.0' }, recentCommits: expect.arrayContaining([expect.objectContaining({ author: 'Alex Chen' })]),
    });
    expect(await jam.discoverRepo('unknown', 'project')).toMatchObject({ exists: false });
    await settingsStore.update({ demoModeEnabled: false });
    expect(await jam.discoverRepo('mayapatel-dev', 'ember-courier')).toMatchObject({
      exists: true, latestRelease: { version: '1.0.0' },
    });

    const created = await jam.createJam(jamInput);
    const id = created.activeJamId;
    if (!id) throw new Error('Expected an active jam.');
    expect(created.jams.find((entry) => entry.id === id)?.developers).toEqual(jamInput.developers);
    expect(created.developers).toEqual(expect.arrayContaining(jamInput.developers));
    await jam.updateJam({ jamId: id, description: 'One night at the bus stop.' });
    await Promise.all([
      jam.registerGame({ jamId: id, title: 'Fare Dodger', developerId: 'dan', tagline: '', description: '', repoOwner: 'dan-dev', repoName: 'fare-dodger', engine: 'Godot' }),
      jam.registerGame({ jamId: id, title: 'Platform Seven', developerId: 'sam', tagline: '', description: '', repoOwner: 'sam-dev', repoName: 'platform-seven', engine: 'Unity' }),
    ]);
    await jam.updateGame({ gameId: 'fare-dodger', status: 'playable', tags: ['Puzzle'] });
    await jam.addDevlog({ gameId: 'fare-dodger', authorId: 'dan', title: 'First run', body: 'The ticket scanner now works.' });
    await settingsStore.setLocalProjectFolder('fare-dodger', join(root, 'fare-project'));
    await jam.publishSampleUpdate('signal-drift');
    await jam.publishSampleUpdate('signal-drift');
    const archived = await jam.archiveJam(id);
    expect(archived.activeJamId).toBeNull();
    expect(archived.jams.find((entry) => entry.id === id)).toMatchObject({
      archivedAt: expect.any(String), description: 'One night at the bus stop.',
      status: 'archived', gameIds: ['fare-dodger', 'platform-seven'],
    });
    expect(archived.games.map((game) => game.id)).toEqual([
      'signal-drift', 'ember-courier', 'rust-orbit', 'glass-harbor', 'fare-dodger', 'platform-seven',
    ]);
    expect(archived.games.find((game) => game.id === 'fare-dodger')).toMatchObject({
      status: 'playable', tags: ['Puzzle'], localFolderPath: join(root, 'fare-project'), devlogs: [{ title: 'First run' }],
    });
    expect(archived.games.find((game) => game.id === 'signal-drift')).toMatchObject({
      latestRelease: { tagName: 'v1.1.0', buildAsset: { downloadUrl: 'fixture://signal-drift-win64-v1.1.0.zip' } },
      releases: [{ tagName: 'v1.1.0' }, { tagName: 'v1.0.0' }],
    });
    expect(changed).toHaveBeenLastCalledWith(archived);
    stop();
    changed.mockClear();
    expect((await jam.syncAll()).syncStatus.source).toBe('demo');
    expect(changed).not.toHaveBeenCalled();
    const reopened = core();
    expect(await reopened.jamService.getConfig()).toEqual(archived);
    await expect(reopened.jamService.registerGame({
      jamId: id, title: 'Third game', developerId: 'dan', tagline: '', description: '', repoOwner: 'dan-dev', repoName: 'third-game', engine: 'Godot',
    })).rejects.toThrow('Choose an active or upcoming jam');
  });

  it('enriches both sample archives and a published update from real fixture bytes', async () => {
    // The demo can start before generated fixtures exist and refresh them on the next launch.
    const initial = core();
    expect((await initial.jamService.getConfig()).games[0].latestRelease?.buildAsset?.size).toBe(0);
    const [drift, ember, update] = await Promise.all([
      fixtureArchive('signal-drift', '1.0.0', fixtures.SIGNAL_DRIFT_V1_ZIP, fixtures.SIGNAL_DRIFT_V1_MANIFEST),
      fixtureArchive('ember-courier', '1.0.0', fixtures.EMBER_COURIER_V1_ZIP, fixtures.EMBER_COURIER_V1_MANIFEST),
      fixtureArchive('signal-drift', '1.1.0', fixtures.SIGNAL_DRIFT_V1_1_ZIP, fixtures.SIGNAL_DRIFT_V1_1_MANIFEST),
    ]);
    const { jamService } = core();
    const { games } = await jamService.getConfig();
    expect(games[0].latestRelease).toMatchObject({
      buildAsset: drift, manifestAsset: { downloadUrl: 'fixture://signal-drift-v1.0.0.manifest.json' },
      manifest: { executable: 'bin/sample.exe', sha256: drift.sha256 },
    });
    expect(games[1].latestRelease).toMatchObject({
      buildAsset: ember, manifestAsset: { downloadUrl: 'fixture://ember-courier-v1.0.0.manifest.json' },
      manifest: { sha256: ember.sha256 },
    });
    await jamService.publishSampleUpdate('signal-drift');
    expect((await jamService.refreshGameActivity('signal-drift')).latestRelease).toMatchObject({
      version: '1.1.0', buildAsset: update, manifest: { sha256: update.sha256 },
    });
  });
});

function githubHarness(initial: JamConfigDocument | null) {
  let document = initial;
  let revision = 0;
  let offline = false;
  let conflict = false;
  const sentEtags: (string | null)[] = [];
  const writtenShas: (string | undefined)[] = [];
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    if (offline) throw new Error('Network offline');
    const { pathname } = new URL(String(input));
    if (pathname === '/user') {
      const token = new Headers(init?.headers).get('Authorization');
      return Response.json({ login: token === `Bearer ${pat}` ? 'jamming-user' : 'other-user', name: 'Jammer' });
    }
    if (pathname === '/repos/jam-team/config/contents/friday-builds.json') {
      if (init?.method === 'PUT') {
        const { content, sha } = JSON.parse(String(init.body)) as { content: string; sha?: string };
        writtenShas.push(sha);
        if (conflict || (document && sha !== `sha-${revision}`)) return Response.json({}, { status: 409 });
        document = jamConfigDocumentSchema.parse(JSON.parse(Buffer.from(content, 'base64').toString()));
        revision += 1;
        return Response.json({ content: { sha: `sha-${revision}` } });
      }
      const etag = new Headers(init?.headers).get('If-None-Match');
      sentEtags.push(etag);
      if (!document) return Response.json({}, { status: 404 });
      if (etag === `"ref-${revision}"`) return new Response(null, { status: 304 });
      return Response.json({
        encoding: 'base64', content: Buffer.from(JSON.stringify(document)).toString('base64'), sha: `sha-${revision}`,
      }, { headers: { etag: `"ref-${revision}"` } });
    }
    if (pathname.endsWith('/commits')) {
      return Response.json([{
        sha: 'abc1234abcd', html_url: 'https://github.com/dan-dev/after-hours/commit/abc1234abcd',
        commit: { message: 'Add night bus', author: { name: 'Dan', date: '2026-06-06T12:00:00.000Z' } },
      }]);
    }
    if (pathname.endsWith('/releases')) {
      return Response.json([{
        id: 10, tag_name: 'v1.0.0', name: 'Playable', body: '', published_at: '2026-06-06T12:00:00.000Z',
        html_url: 'https://github.com/dan-dev/after-hours/releases/tag/v1.0.0', prerelease: false, draft: false,
        assets: [{ id: 100, name: 'after-hours-win64.zip', size: 123, content_type: 'application/zip' }],
      }]);
    }
    if (pathname === '/repos/jam-team/config' || pathname === '/repos/dan-dev/after-hours') {
      const fullName = pathname.slice('/repos/'.length);
      return Response.json({ full_name: fullName, description: 'A jam repository', default_branch: 'trunk', html_url: `https://github.com/${fullName}` });
    }
    return Response.json({}, { status: 404 });
  });
  const secrets = new MemorySecretStore();
  const services = () => {
    const settings = new SettingsStore(userDataDir, installDir);
    const github = new GitHubClient(fetchImpl);
    const auth = new AuthService(userDataDir, settings, secrets, github, fetchImpl);
    const jam = new JamService(settings, auth, github, new MetadataCacheStore(userDataDir), fixturesDir);
    return { settings, auth, jam };
  };
  return {
    services,
    fetchImpl,
    sentEtags,
    writtenShas,
    getDocument: () => document,
    goOffline: () => { offline = true; },
    conflictNextWrite: () => { conflict = true; },
  };
}

describe('JamService GitHub sync', () => {
  it('commits the lifecycle with Contents API revisions and enriches synced repository activity', async () => {
    const server = githubHarness(null);
    const { settings, auth, jam } = server.services();
    await settings.update({ configRepo: ref });
    await auth.signInWithPat(pat);
    const statuses = vi.fn();
    jam.onSyncStatusChanged(statuses);
    const result = await jam.createJam(jamInput);
    const jamId = result.activeJamId;
    if (!jamId) throw new Error('Expected an active jam.');
    await jam.updateJam({ jamId, theme: 'A bus that never stops' });
    const discovery = await jam.discoverRepo('dan-dev', 'after-hours');
    expect(discovery).toMatchObject({ exists: true, defaultBranch: 'trunk', latestRelease: { tagName: 'v1.0.0' } });
    expect(await jam.discoverRepo('sam-dev', 'missing')).toMatchObject({ exists: false });
    const registered = await jam.registerGame({ jamId, title: 'After Hours', developerId: 'dan', tagline: '', description: '', repoOwner: 'dan-dev', repoName: 'after-hours', engine: 'Godot' });
    expect(registered.games[0]).toMatchObject({ defaultBranch: 'trunk', latestRelease: { tagName: 'v1.0.0' } });
    await settings.setLocalProjectFolder('after-hours', join(root, 'local'));
    await jam.updateGame({ gameId: 'after-hours', status: 'released' });
    await jam.addDevlog({ gameId: 'after-hours', authorId: 'dan', title: 'New route', body: 'The last bus is ready.' });
    await jam.archiveJam(jamId);
    expect(server.writtenShas).toEqual([undefined, 'sha-1', 'sha-2', 'sha-3', 'sha-4', 'sha-5']);
    const remote = server.getDocument();
    expect(remote).toMatchObject({
      activeJamId: null, jams: [{ status: 'archived', theme: 'A bus that never stops' }],
      games: [{ id: 'after-hours', status: 'released', devlogs: [{ title: 'New route' }] }],
    });
    expect(remote?.games[0]).not.toHaveProperty('localFolderPath');
    expect(remote?.games[0]).not.toHaveProperty('latestRelease');
    const synced = await jam.syncAll(true);
    expect(synced.syncStatus).toMatchObject({ state: 'success', source: 'github' });
    expect(statuses).toHaveBeenCalledWith(expect.objectContaining({ state: 'syncing', source: 'github' }));
    expect(synced.config.games[0]).toMatchObject({
      localFolderPath: join(root, 'local'),
      latestRelease: { tagName: 'v1.0.0' },
      recentCommits: [{ message: 'Add night bus' }],
    });
    expect(await jam.refreshGameActivity('after-hours')).toEqual(synced.config.games[0]);
    const callCount = server.fetchImpl.mock.calls.length;
    expect(await jam.syncAll()).toEqual(synced);
    expect(server.fetchImpl).toHaveBeenCalledTimes(callCount);
    const reopened = server.services();
    expect(await reopened.jam.getConfig()).toEqual(synced.config);
    expect(await reopened.jam.syncAll(true)).toMatchObject({ config: synced.config, syncStatus: { state: 'success' } });
    expect(server.sentEtags.at(-1)).toBe('"ref-6"');
    expect(await readFile(join(userDataDir, 'metadata-cache.json'), 'utf8')).not.toContain(pat);
  });

  it('rejects conflicting edits and isolates private cache entries between accounts', async () => {
    const config = await core().jamService.getConfig();
    const server = githubHarness(config);
    const { settings, auth, jam } = server.services();
    await settings.update({ configRepo: ref });
    await auth.signInWithPat(pat);
    const initial = await jam.syncAll(true);
    expect(initial.syncStatus.source).toBe('github');
    server.conflictNextWrite();
    await expect(jam.updateJam({ jamId: 'jam-12', theme: 'Conflict' })).rejects.toThrow('conflicting state');
    expect((await jam.getConfig()).jams[0].theme).toBe('Lost Transmissions');
    await auth.signInWithPat('github_pat_other_test');
    server.goOffline();
    expect((await jam.syncAll(true)).config.games).toEqual([]);

    await auth.signOut();
    const signedOut = await jam.syncAll(true);
    expect(signedOut.config.games).toEqual([]);
    const cached = await new MetadataCacheStore(userDataDir).getGitHub(JSON.stringify([
      'jamming-user', ref.owner, ref.repo, ref.branch, ref.filePath,
    ]));
    expect(cached?.activity).toEqual(initial.config);
  });

  it('returns the previous config when GitHub is offline and signs only GitHub HTTPS downloads', async () => {
    const config = await core().jamService.getConfig();
    const server = githubHarness(config);
    const { settings, auth, jam } = server.services();
    await settings.update({ configRepo: ref });
    expect(await jam.getDownloadAuthHeaders('https://github.com/build')).toEqual({});
    await auth.signInWithPat(pat);
    for (const host of ['github.com', 'api.github.com']) {
      expect(await jam.getDownloadAuthHeaders(`https://${host}/build`)).toEqual({
        Authorization: `Bearer ${pat}`, Accept: 'application/octet-stream',
      });
    }
    for (const url of [
      'https://github.com.example.test/build', 'https://github.com@example.test/build',
      'https://user@api.github.com/build', 'http://api.github.com/build', 'https://api.github.com:1337/build',
      'https://release-assets.githubusercontent.com/build', 'fixture://signal-drift-win64-v1.0.0.zip', 'invalid',
    ]) {
      expect(await jam.getDownloadAuthHeaders(url)).toEqual({});
    }
    const synced = await jam.syncAll(true);
    server.goOffline();
    await expect(jam.archiveJam('jam-12')).rejects.toThrow('Could not reach GitHub');
    expect(server.writtenShas).toEqual([]);
    const reopened = server.services();
    expect(await reopened.jam.syncAll(true)).toEqual({
      config: synced.config,
      syncStatus: { state: 'error', source: 'cache', lastSyncedAt: synced.syncStatus.lastSyncedAt, error: expect.stringContaining('connection') },
    });
    expect(reopened.jam.getSyncStatus().state).toBe('error');
    await reopened.auth.enableDemoMode();
    expect(await reopened.jam.getDownloadAuthHeaders('https://github.com/build')).toEqual({});
    expect((await reopened.jam.syncAll(true)).syncStatus.source).toBe('demo');
  });
});
