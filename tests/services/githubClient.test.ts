import { describe, expect, it, vi } from 'vitest';
import { GitHubApiError, GitHubClient, latestBuild } from '@main/services/github/githubClient';
import type { ConfigRepoRef, ReleaseManifest } from '@shared/types/domain';

const token = 'unit-test-token';
const repoPath = '/repos/alexchen-dev/signal-drift';
const digest = 'a'.repeat(64);
const manifest: ReleaseManifest = {
  schemaVersion: 1, gameId: 'signal-drift', name: 'Signal Drift', version: '1.0.0',
  executable: 'bin/SignalDrift.exe', platform: 'win32', sha256: digest,
};

function asset(id: number, name: string) {
  return {
    id,
    name,
    state: 'uploaded',
    size: 4096,
    content_type: name.endsWith('.zip') ? 'application/zip' : 'application/json',
    browser_download_url: `https://github.com/alexchen-dev/signal-drift/releases/download/v1.0.0/${name}`,
  };
}

function release(tag: string, assets: ReturnType<typeof asset>[]) {
  return {
    id: tag,
    tag_name: tag,
    draft: false,
    prerelease: tag.includes('beta'),
    name: null,
    body: null,
    published_at: '2026-06-04T12:00:00.000Z',
    html_url: `https://github.com/alexchen-dev/signal-drift/releases/tag/${tag}`,
    assets,
  };
}

describe('GitHubClient', () => {
  it('discovers a repository and maps branch-specific commits', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        full_name: 'alexchen-dev/signal-drift', description: null, default_branch: 'trunk',
        html_url: 'https://github.com/alexchen-dev/signal-drift',
      }))
      .mockResolvedValueOnce(Response.json([{
        sha: 'abcdef12345',
        html_url: 'https://github.com/alexchen-dev/signal-drift/commit/abcdef12345',
        commit: { message: 'Add radio scanner\n\nWith a lock indicator', author: { name: 'Alex Chen', date: '2026-06-03T12:00:00.000Z' } },
      }]))
      .mockResolvedValueOnce(Response.json({ message: 'Git Repository is empty.' }, { status: 409 }));
    const client = new GitHubClient(fetchImpl);
    expect(await client.getRepository('alexchen-dev', 'signal-drift', token)).toEqual({
      fullName: 'alexchen-dev/signal-drift', description: '', defaultBranch: 'trunk',
      htmlUrl: 'https://github.com/alexchen-dev/signal-drift',
    });
    expect(await client.listRecentCommits('alexchen-dev', 'signal-drift', 'next/release', 4, token)).toEqual([{
      sha: 'abcdef12345', shortSha: 'abcdef1', message: 'Add radio scanner\n\nWith a lock indicator',
      author: 'Alex Chen', date: '2026-06-03T12:00:00.000Z',
      url: 'https://github.com/alexchen-dev/signal-drift/commit/abcdef12345',
    }]);
    const request = new URL(String(fetchImpl.mock.calls[1][0]));
    expect(request.pathname).toBe(`${repoPath}/commits`);
    expect(request.searchParams.get('sha')).toBe('next/release');
    expect(request.searchParams.get('per_page')).toBe('4');
    expect(new Headers(fetchImpl.mock.calls[1][1]?.headers).get('Authorization')).toBe(`Bearer ${token}`);
    expect(await client.listRecentCommits('alexchen-dev', 'signal-drift')).toEqual([]);
  });

  it('paginates releases, picks a Windows build and downloads its validated manifest without forwarding credentials', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === `${repoPath}/releases` && url.searchParams.get('page') === '1') {
        return Response.json([
          release('v2.0.0-beta.1', [asset(10, 'signal-drift-beta-win64.zip')]),
          { ...release('v3.0.0', [asset(11, 'future-win64.zip')]), draft: true },
        ], { headers: { link: `<https://api.github.com${repoPath}/releases?page=2>; rel="next"` } });
      }
      if (url.pathname === `${repoPath}/releases`) {
        return Response.json([release('v1.0.0', [
          asset(1, 'signal-drift-linux-x64.zip'),
          asset(2, 'signal-drift.zip'),
          asset(3, 'signal-drift-windows-arm64.zip'),
          asset(4, 'signal-drift-win64.zip'),
          asset(5, 'Friday-Builds.Manifest.json'),
        ])]);
      }
      if (url.pathname.endsWith('/assets/5')) {
        expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${token}`);
        expect(new Headers(init?.headers).get('Accept')).toBe('application/octet-stream');
        expect(init?.redirect).toBe('manual');
        return new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/signed' } });
      }
      expect(url.host).toBe('release-assets.githubusercontent.com');
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      return Response.json(manifest);
    });
    const releases = await new GitHubClient(fetchImpl).listReleases('alexchen-dev', 'signal-drift', token);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(releases.map((entry) => entry.version)).toEqual(['2.0.0-beta.1', '1.0.0']);
    expect(latestBuild(releases)).toMatchObject({
      name: 'v1.0.0',
      body: '',
      buildAsset: {
        id: 4, name: 'signal-drift-win64.zip', sha256: digest,
        downloadUrl: `https://api.github.com${repoPath}/releases/assets/4`,
      },
      manifestAsset: { id: 5 },
      manifest,
    });
  });

  it('leaves invalid manifests unset and uses public browser URLs for public archives', async () => {
    const linuxOnly = release('v2.0.0', [asset(8, 'signal-drift-linux.zip')]);
    const publicRelease = release('v1.0.0', [asset(9, 'signal-drift-win.zip'), asset(10, 'friday-builds.manifest.json')]);
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([publicRelease, linuxOnly]))
      .mockResolvedValueOnce(Response.json({ ...manifest, executable: '../bad.exe' }));
    const releases = await new GitHubClient(fetchImpl).listReleases('alexchen-dev', 'signal-drift');
    expect(releases[0].buildAsset).toBeNull();
    expect(latestBuild(releases)).toMatchObject({
      buildAsset: { downloadUrl: publicRelease.assets[0].browser_download_url },
      manifest: null,
    });
    expect(String(fetchImpl.mock.calls[1][0])).toBe(publicRelease.assets[1].browser_download_url);
    expect(new Headers(fetchImpl.mock.calls[1][1]?.headers).has('Authorization')).toBe(false);
  });

  it('reads and conditionally revalidates GitHub Contents and writes UTF-8 JSON with a revision', async () => {
    const ref: ConfigRepoRef = { owner: 'jammers', repo: 'config', branch: 'work/main', filePath: 'config files/friday-builds.json' };
    const content = JSON.stringify({ name: 'Écho Friday' });
    const encoded = Buffer.from(content).toString('base64');
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ encoding: 'base64', content: encoded, sha: 'old-sha' }, { headers: { etag: '"rev-1"' } }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
      .mockResolvedValueOnce(Response.json({ content: { sha: 'new-sha' } }));
    const client = new GitHubClient(fetchImpl);
    const file = await client.getConfigFile(ref, token);
    expect(file).toEqual({ notModified: false, sha: 'old-sha', etag: '"rev-1"', contentJson: content });
    expect(await client.getConfigFile(ref, token, file.etag)).toEqual({ notModified: true, etag: '"rev-1"' });
    expect(new Headers(fetchImpl.mock.calls[1][1]?.headers).get('If-None-Match')).toBe('"rev-1"');
    expect(new URL(String(fetchImpl.mock.calls[0][0])).searchParams.get('ref')).toBe('work/main');
    expect(String(fetchImpl.mock.calls[0][0])).toContain('/contents/config%20files/friday-builds.json');
    expect(await client.putConfigFile(ref, content, 'Update jam', 'old-sha', token)).toEqual({ sha: 'new-sha' });
    const write = fetchImpl.mock.calls[2][1];
    expect(write?.method).toBe('PUT');
    expect(JSON.parse(String(write?.body))).toEqual({ branch: 'work/main', sha: 'old-sha', content: encoded, message: 'Update jam' });
  });

  it('reports rate limits and connection errors with safe, actionable messages', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ message: 'API rate limit exceeded.' }, {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-limit': '5000', 'x-ratelimit-reset': '1000', 'retry-after': '45' },
      }))
      .mockRejectedValueOnce(new Error(token))
      .mockResolvedValueOnce(Response.json({ message: token }, { status: 404 }));
    const client = new GitHubClient(fetchImpl);
    await expect(client.getRepository('alexchen-dev', 'signal-drift')).rejects.toMatchObject({
      name: 'GitHubApiError',
      status: 403,
      message: expect.stringContaining('rate limit'),
      rateLimit: { limit: 5000, remaining: 0, resetAt: '1970-01-01T00:16:40.000Z', retryAfterSeconds: 45 },
    });
    await expect(client.getRepository('alexchen-dev', 'signal-drift')).rejects.toBeInstanceOf(GitHubApiError);
    await expect(client.getRepository('alexchen-dev', 'signal-drift')).rejects.toThrow('Check its location and your access');
  });
});
