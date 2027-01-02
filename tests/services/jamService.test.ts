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
import { jamConfigDocumentSchema } from '@shared/schemas';
import type { CreateJamInput, JamConfigDocument } from '@shared/types/domain';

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
let installDir: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'friday-builds-jam-'));
  userDataDir = join(root, 'user-data');
  installDir = join(root, 'games');
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function core() {
  return createCoreServices({
    userDataDir, defaultInstallRootDir: installDir, secretStore: new MemorySecretStore(),
  });
}

function testConfig(): JamConfigDocument {
  const now = '2026-06-05T12:00:00.000Z';
  const dev = { id: 'dan', githubUsername: 'dan-dev', displayName: 'Dan', accentColor: '#1a5694' };
  return {
    schemaVersion: 1,
    communityName: 'Friday Builds',
    updatedAt: now,
    activeJamId: 'jam-12',
    developers: [dev],
    jams: [{
      id: 'jam-12', number: 12, title: 'Week 12', theme: 'Lost Transmissions', description: '',
      rules: [], startsAt: now, deadlineAt: '2026-06-12T12:00:00.000Z', status: 'active',
      recommendedEngines: [], developers: [dev], gameIds: ['after-hours'], createdAt: now, updatedAt: now,
    }],
    games: [{
      id: 'after-hours', jamId: 'jam-12', title: 'After Hours', slug: 'after-hours', tagline: '',
      description: '', developerId: 'dan', repoOwner: 'dan-dev', repoName: 'after-hours',
      repoUrl: 'https://github.com/dan-dev/after-hours', defaultBranch: 'main', engine: 'Godot',
      status: 'playable', screenshots: [], tags: [], devlogs: [], createdAt: now, updatedAt: now,
    }],
    votes: [],
    themeNominations: [],
    lobbies: [],
    comments: [],
  };
}

describe('JamService local mode', () => {
  it('starts empty with and without demo mode, then retains archived games and local folders across reload', async () => {
    const { jamService: jam, settingsStore, authService } = core();
    const changed = vi.fn();
    const stop = jam.onConfigUpdated(changed);
    expect((await settingsStore.get()).demoModeEnabled).toBe(false);
    const cleanSlate = { activeJamId: null, developers: [], jams: [], games: [], votes: [], themeNominations: [] };
    expect(await jam.getConfig()).toMatchObject(cleanSlate);
    await authService.enableDemoMode();
    expect(await jam.getConfig()).toMatchObject(cleanSlate);
    expect(await jam.discoverRepo('unknown', 'project')).toMatchObject({ exists: false });
    await settingsStore.update({ demoModeEnabled: false });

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
    expect(await jam.discoverRepo('dan-dev', 'fare-dodger')).toMatchObject({ exists: true, latestRelease: null });
    const archived = await jam.archiveJam(id);
    expect(archived.activeJamId).toBeNull();
    expect(archived.jams.find((entry) => entry.id === id)).toMatchObject({
      archivedAt: expect.any(String), description: 'One night at the bus stop.',
      status: 'archived', gameIds: ['fare-dodger', 'platform-seven'],
    });
    expect(archived.games.map((game) => game.id)).toEqual(['fare-dodger', 'platform-seven']);
    expect(archived.games.find((game) => game.id === 'fare-dodger')).toMatchObject({
      status: 'playable', tags: ['Puzzle'], localFolderPath: join(root, 'fare-project'), devlogs: [{ title: 'First run' }],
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

  it('validates, upserts and persists four-category votes and theme nominations', async () => {
    const { jamService: jam } = core();
    const { activeJamId: jamId } = await jam.createJam(jamInput);
    await jam.registerGame({ jamId: jamId!, title: 'After Hours', developerId: 'dan', tagline: '', description: '',
      repoOwner: 'dan-dev', repoName: 'after-hours', engine: 'Godot' });
    const vote = { jamId: jamId!, gameId: 'after-hours', scores: { overall: 4, theme: 5, fun: 4, art: 3 } };
    await expect(jam.castGameVote({ ...vote, scores: { ...vote.scores, art: 6 } })).rejects.toThrow();
    await expect(jam.castGameVote({ ...vote, gameId: 'missing' })).rejects.toThrow('Game not found');
    await jam.castGameVote(vote);
    await jam.castGameVote({ ...vote, scores: { ...vote.scores, art: 5 }, comment: 'New artwork looks great.' });
    const reopened = core().jamService;
    expect((await reopened.getConfig()).votes).toEqual([expect.objectContaining({
      voterId: 'local-player', voterName: 'Local Player', comment: 'New artwork looks great.',
      scores: { overall: 4, theme: 5, fun: 4, art: 5 }, updatedAt: expect.any(String),
    })]);
    const { themeNominations: [nomination] } = await reopened.suggestTheme({ title: 'Echo Valley', pitch: 'Play with echoes.' });
    expect(nomination).toMatchObject({ pitch: 'Play with echoes.', proposedBy: 'Local Player', voterIds: ['local-player'] });
    expect((await reopened.toggleThemeVote(nomination.id)).themeNominations[0].voterIds).toEqual([]);
    expect((await reopened.toggleThemeVote(nomination.id)).themeNominations[0].voterIds).toEqual(['local-player']);
    expect((await core().jamService.getConfig()).themeNominations).toEqual([nomination]);
    expect((await reopened.removeThemeNomination(nomination.id)).themeNominations).toEqual([]);
    expect((await core().jamService.getConfig()).themeNominations).toEqual([]);
  });

  it('reveals blind voting results and opens/closes live lobbies', async () => {
    const { jamService: jam } = core();
    const { activeJamId: jamId } = await jam.createJam(jamInput);
    await jam.registerGame({
      jamId: jamId!, title: 'Arena Dash', developerId: 'dan', tagline: '', description: '',
      repoOwner: 'dan-dev', repoName: 'arena-dash', engine: 'HTML5 Canvas 2D',
    });

    expect((await jam.getConfig()).jams[0].votingRevealed).toBeUndefined();
    const revealed = await jam.revealJamResults(jamId!);
    expect(revealed.jams[0].votingRevealed).toBe(true);

    const opened = await jam.openLobby({
      gameId: 'arena-dash',
      mode: 'direct-ip',
      address: '100.64.0.12',
      port: 7777,
      note: 'Playtest lobby!',
    });
    expect(opened.lobby).toMatchObject({
      gameId: 'arena-dash',
      mode: 'direct-ip',
      address: '100.64.0.12',
      port: 7777,
      note: 'Playtest lobby!',
    });
    expect(opened.config.lobbies).toHaveLength(1);

    const closed = await jam.closeLobby(opened.lobby.id);
    expect(closed.lobbies).toEqual([]);

    // Comment board: post week + game comment, react, toggle off, delete
    const withWeekComment = await jam.addComment({ jamId: jamId!, body: 'Good luck everyone!' });
    expect(withWeekComment.comments).toHaveLength(1);
    const commentId = withWeekComment.comments[0].id;
    expect(withWeekComment.comments[0]).toMatchObject({ jamId: jamId!, body: 'Good luck everyone!', authorId: 'local-player' });
    expect(withWeekComment.comments[0].gameId).toBeUndefined();

    const withGameComment = await jam.addComment({ jamId: jamId!, gameId: 'arena-dash', body: 'Beat Floor 3!' });
    expect(withGameComment.comments).toHaveLength(2);
    expect(withGameComment.comments[0].gameId).toBe('arena-dash');

    const reacted = await jam.toggleCommentReaction({ commentId, reaction: 'fire' });
    expect(reacted.comments.find((c) => c.id === commentId)?.reactions.fire).toEqual(['local-player']);
    const unreacted = await jam.toggleCommentReaction({ commentId, reaction: 'fire' });
    expect(unreacted.comments.find((c) => c.id === commentId)?.reactions.fire).toBeUndefined();

    const afterDelete = await jam.deleteComment(commentId);
    expect(afterDelete.comments.map((c) => c.id)).not.toContain(commentId);
  });
});

function githubHarness(initial: JamConfigDocument | null) {
  let document = initial;
  let revision = 0;
  let offline = false;
  let conflict = false;
  const sentEtags: (string | null)[] = [];
  const writtenShas: (string | undefined)[] = [];
  const posts: Array<{ repository: string; tag_name: string; name: string; body: string; draft: boolean; prerelease: boolean }> = [];
  const uploads: Array<{ name: string; bytes: Buffer; content_type: string; id: number; releaseId: number }> = [];
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    if (offline) throw new Error('Network offline');
    const { pathname, hostname, searchParams } = new URL(String(input));
    if (hostname === 'uploads.github.com') {
      const headers = new Headers(init?.headers);
      expect(init?.method).toBe('POST');
      expect(init?.redirect).toBe('error');
      expect(headers.get('authorization')).toBe(`Bearer ${pat}`);
      const bytes = Buffer.from(await (init?.body as Blob).arrayBuffer());
      const uploaded = { name: searchParams.get('name')!, bytes, content_type: headers.get('content-type')!,
        id: 1000 + uploads.length, releaseId: Number(pathname.split('/').at(-2)) };
      uploads.push(uploaded);
      return Response.json({ ...uploaded, bytes: undefined, size: bytes.length, state: 'uploaded' }, { status: 201 });
    }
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
    if (pathname.endsWith('/releases') && init?.method === 'POST') {
      expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${pat}`);
      const payload = JSON.parse(String(init.body)) as Omit<(typeof posts)[number], 'repository'>;
      const repository = pathname.slice(0, -'/releases'.length);
      const id = 100 + posts.length;
      posts.push({ ...payload, repository });
      return Response.json({
        ...payload, id, assets: [], published_at: '2026-06-06T12:00:00.000Z',
        html_url: `https://github.com${repository.slice('/repos'.length)}/releases/tag/${payload.tag_name}`,
        upload_url: `https://uploads.github.com${repository}/releases/${id}/assets{?name,label}`,
      }, { status: 201 });
    }
    if (pathname === '/repos/jam-team/config/releases') {
      return Response.json(posts.flatMap(({ repository, ...release }, index) => repository === '/repos/jam-team/config' ? [{
        ...release, id: 100 + index, published_at: '2026-06-06T12:00:00.000Z', html_url: 'https://github.com/jam-team/config/releases',
        assets: uploads.filter(({ releaseId }) => releaseId === 100 + index).map(({ bytes, ...asset }) => ({ ...asset, size: bytes.length })),
      }] : []));
    }
    if (pathname.includes('/releases/assets/')) {
      const id = Number(pathname.split('/').at(-1));
      const asset = uploads.find((item) => item.id === id);
      return asset ? new Response(new Uint8Array(asset.bytes)) : Response.json({}, { status: 404 });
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
    const jam = new JamService(settings, auth, github, new MetadataCacheStore(userDataDir), join(userDataDir, 'local-builds'));
    return { settings, auth, jam };
  };
  return {
    services,
    fetchImpl,
    sentEtags,
    writtenShas,
    posts,
    uploads,
    getDocument: () => document,
    goOffline: () => { offline = true; },
    conflictNextWrite: () => { conflict = true; },
  };
}

describe('JamService GitHub sync', () => {
  it('syncs cleanly on a brand-new shared repository before friday-builds.json exists', async () => {
    const server = githubHarness(null);
    const { settings, auth, jam } = server.services();
    await settings.update({ configRepo: ref });
    await auth.signInWithPat(pat);
    const synced = await jam.syncAll(true);
    expect(synced.syncStatus).toMatchObject({ state: 'success', source: 'github' });
    expect(synced.config).toMatchObject({ activeJamId: null, jams: [], games: [], votes: [], themeNominations: [] });
  });

  it('publishes a ZIP and checksum manifest to the shared repo and tracks each game through sync and voting', async () => {
    const server = githubHarness(null);
    const { settings, auth, jam } = server.services();
    await settings.update({ configRepo: ref });
    await auth.signInWithPat(pat);
    const { activeJamId: jamId } = await jam.createJam({ ...jamInput, developers: [] });
    const sourcePath = join(root, 'Game Export');
    await mkdir(sourcePath);
    await writeFile(join(sourcePath, 'index.html'), '<title>After Hours</title>');
    const input = { jamId: jamId!, title: 'After Hours', version: 'v1.0.0', sourcePath, executableRelativePath: 'index.html' };
    const deployed = await jam.deployGameBuild({ ...input, releaseNotes: 'First public build' });
    expect(server.posts[0]).toEqual({ repository: '/repos/jam-team/config', tag_name: 'after-hours-v1.0.0',
      name: 'After Hours v1.0.0', body: 'First public build', draft: false, prerelease: false });
    const [zip, manifest] = server.uploads;
    expect(zip).toMatchObject({ name: 'after-hours-win64-v1.0.0.zip', content_type: 'application/zip' });
    expect(manifest).toMatchObject({ name: 'after-hours-v1.0.0.manifest.json', content_type: 'application/json' });
    const checksum = createHash('sha256').update(zip.bytes).digest('hex');
    expect(JSON.parse(manifest.bytes.toString())).toMatchObject({ version: '1.0.0', sha256: checksum, executable: 'LaunchGame.cmd' });
    expect((await JSZip.loadAsync(zip.bytes)).file('LaunchGame.cmd')).not.toBeNull();
    expect(deployed.release).toMatchObject({ version: '1.0.0', tagName: 'after-hours-v1.0.0', buildAsset: { size: zip.bytes.length, sha256: checksum } });
    expect(server.getDocument()?.games[0]).toMatchObject({ status: 'playable', latestRelease: deployed.release });
    expect(deployed.config.developers).toMatchObject([{ id: 'gh-jamming-user', displayName: 'Jammer' }]);

    await jam.deployGameBuild({ ...input, title: 'Other Game', version: '2.0.0' });
    const synced = await jam.syncAll(true);
    expect(synced.config.games.map((game) => [game.id, game.latestRelease?.tagName, game.releases?.length])).toEqual([
      ['after-hours', 'after-hours-v1.0.0', 1], ['other-game', 'other-game-v2.0.0', 1],
    ]);

    const scores = { overall: 4, theme: 5, fun: 4, art: 3 };
    await jam.castGameVote({ jamId: jamId!, gameId: deployed.game.id, scores });
    const nomination = (await jam.suggestTheme({ title: 'Echo Valley', pitch: '' })).themeNominations[0];
    expect(server.getDocument()?.votes).toMatchObject([{ voterId: 'gh-jamming-user', voterName: 'Jammer', scores }]);
    expect(nomination.voterIds).toEqual(['gh-jamming-user']);
    await auth.signInWithPat('github_pat_other_test');
    await jam.castGameVote({ jamId: jamId!, gameId: deployed.game.id, scores: { ...scores, art: 5 } });
    const voted = await jam.toggleThemeVote(nomination.id);
    expect(voted.votes.map(({ voterId }) => voterId)).toEqual(['gh-jamming-user', 'gh-other-user']);
    expect(voted.themeNominations[0].voterIds).toEqual(['gh-jamming-user', 'gh-other-user']);
    expect(server.getDocument()?.themeNominations).toEqual(voted.themeNominations);
  });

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

    // Lightweight background poll sends If-None-Match and makes zero per-game commit/release calls on 304 Not Modified
    server.fetchImpl.mockClear();
    const polled = await reopened.jam.pollRemote();
    expect(polled.config).toEqual(synced.config);
    expect(server.fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(server.fetchImpl.mock.calls[0][0])).toContain('/contents/friday-builds.json');
  });

  it('rejects conflicting edits and isolates private cache entries between accounts', async () => {
    const config = testConfig();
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
    const config = testConfig();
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
      'https://release-assets.githubusercontent.com/build', 'local-build://game.zip', 'invalid',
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
