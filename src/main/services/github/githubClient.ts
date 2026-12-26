import { openAsBlob } from 'node:fs';
import { MANIFEST_FILENAME } from '@shared/constants/fixtures';
import { releaseManifestSchema } from '@shared/schemas';
import type {
  AuthUser,
  CommitSummary,
  ConfigRepoRef,
  ReleaseAsset,
  ReleaseInfo,
  ReleaseManifest,
} from '@shared/types/domain';
import { compareVersions, normalizeVersion } from '@shared/utils/semver';

const API_ORIGIN = 'https://api.github.com';
const API_ACCEPT = 'application/vnd.github+json';
const DOWNLOAD_ACCEPT = 'application/octet-stream';
const REQUEST_TIMEOUT_MS = 15_000;

interface GitHubRateLimit {
  limit?: number;
  remaining?: number;
  resetAt?: string;
  retryAfterSeconds?: number;
}

function numericHeader(headers: Headers, name: string): number | undefined {
  const value = headers.get(name);
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}

export class GitHubApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly rateLimit: GitHubRateLimit = {},
  ) {
    super(message);
    this.name = 'GitHubApiError';
  }

  static async fromResponse(response: Response): Promise<GitHubApiError> {
    const { headers, status } = response;
    const reset = numericHeader(headers, 'x-ratelimit-reset');
    const rateLimit = {
      limit: numericHeader(headers, 'x-ratelimit-limit'),
      remaining: numericHeader(headers, 'x-ratelimit-remaining'),
      resetAt: reset !== undefined && reset <= 8.64e12 ? new Date(reset * 1000).toISOString() : undefined,
      retryAfterSeconds: numericHeader(headers, 'retry-after'),
    };
    const body = await response.json().catch(() => null) as { message?: unknown } | null;
    const rateLimited = status === 429 || (status === 403 && (
      rateLimit.remaining === 0 || rateLimit.retryAfterSeconds !== undefined
      || (typeof body?.message === 'string' && /rate limit/i.test(body.message))
    ));
    let message = `GitHub could not complete the request (HTTP ${status}).`;
    if (rateLimited) {
      message = 'GitHub’s API rate limit was reached. Try again later.';
    } else if (status === 401) {
      message = 'GitHub rejected the credentials. Check your token or sign in again.';
    } else if (status === 403) {
      message = 'GitHub denied access. Check your account and repository permissions.';
    } else if (status === 404) {
      message = 'GitHub could not find the requested resource. Check its location and your access.';
    } else if (status === 409) {
      message = 'The GitHub repository is in a conflicting state. Sync and try again.';
    } else if (status === 422) {
      message = 'GitHub rejected the requested changes. Sync and check the repository settings.';
    }
    return new GitHubApiError(message, status, rateLimit);
  }
}

interface GitHubUser {
  login: string;
  name: string | null;
  avatar_url?: string;
  html_url?: string;
}

interface GitHubRepo {
  full_name: string;
  description: string | null;
  default_branch: string;
  html_url: string;
}

interface GitHubCommit {
  sha: string;
  html_url: string;
  author: { login: string } | null;
  commit: {
    message: string;
    author: { name: string; date: string } | null;
    committer?: { name: string; date: string } | null;
  };
}

interface GitHubAsset {
  id: number;
  name: string;
  size: number;
  content_type: string;
  browser_download_url: string;
  digest?: string | null;
  state?: string;
}

interface GitHubRelease {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  published_at: string | null;
  created_at: string;
  html_url: string;
  prerelease: boolean;
  draft: boolean;
  assets: GitHubAsset[];
}

interface CreateReleaseParams {
  tagName: string;
  name: string;
  body: string;
  zipPath: string;
  zipFileName: string;
  manifest: ReleaseManifest;
  manifestJson: string;
  manifestFileName: string;
}

export const VERSIONED_RELEASE_TAG = /^(.+?)-v(\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?)$/i;

export type ConfigFileResult =
  | { notModified: true; etag?: string }
  | { notModified: false; contentJson: string; sha: string; etag?: string };

function repoPath(owner: string, repo: string): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

function contentsPath(ref: ConfigRepoRef): string {
  const filePath = ref.filePath.split('/').map(encodeURIComponent).join('/');
  return `${repoPath(ref.owner, ref.repo)}/contents/${filePath}`;
}

function assetPath(repository: string, asset: GitHubAsset): string {
  return `${repository}/releases/assets/${asset.id}`;
}

function zipScore(asset: GitHubAsset): number {
  const name = asset.name.toLowerCase();
  if (!name.endsWith('.zip') || /^(?:source|source[-_. ]code)\.zip$/.test(name)) return 0;
  const windows = /(?:^|[^a-z0-9])(?:windows(?:[-_. ]?(?:x64|x86|32|64|arm64))?|win(?:32|64)?)(?=[^a-z0-9]|$)/.test(name);
  if (!windows && /(?:^|[^a-z0-9])(?:macos|mac|osx|darwin|linux|ubuntu|android|ios|webgl|html5|web)(?=[^a-z0-9]|$)/.test(name)) {
    return 0;
  }
  if (/(?:arm64|aarch64)/.test(name)) return windows ? 1 : 0;
  if (/(?:win64|windows64|x86[-_]64|x64|amd64)/.test(name)) return windows ? 5 : 3;
  return windows ? 4 : 2;
}

function mapAsset(asset: GitHubAsset, downloadUrl: string): ReleaseAsset {
  const sha256 = /^sha256:([a-f0-9]{64})$/i.exec(asset.digest ?? '')?.[1];
  return { id: asset.id, name: asset.name, size: asset.size, contentType: asset.content_type, downloadUrl, ...(sha256 ? { sha256 } : {}) };
}

export function latestBuild(releases: ReleaseInfo[]): ReleaseInfo | null {
  return releases.find((release) => release.buildAsset && !release.prerelease)
    ?? releases.find((release) => release.buildAsset)
    ?? releases[0]
    ?? null;
}

export class GitHubClient {
  constructor(private readonly fetchImpl: typeof fetch = globalThis.fetch) {}

  async getAuthenticatedUser(token: string): Promise<{ user: AuthUser; scopes: string[] }> {
    const response = await this.request('/user', token);
    const data = await this.json<GitHubUser>(response);
    if (typeof data?.login !== 'string' || !data.login) {
      throw new GitHubApiError('GitHub did not return a valid user profile.', response.status);
    }
    const scopes = (response.headers.get('x-oauth-scopes') ?? '').split(',').map((scope) => scope.trim()).filter(Boolean);
    return {
      user: {
        login: data.login,
        name: data.name || data.login,
        avatarUrl: data.avatar_url || undefined,
        profileUrl: data.html_url || undefined,
      },
      scopes,
    };
  }

  async getRepository(owner: string, repo: string, token?: string) {
    const response = await this.request(repoPath(owner, repo), token);
    const data = await this.json<GitHubRepo>(response);
    return {
      fullName: data.full_name,
      description: data.description ?? '',
      defaultBranch: data.default_branch,
      htmlUrl: data.html_url,
    };
  }

  async listRecentCommits(owner: string, repo: string, branch?: string, limit = 8, token?: string): Promise<CommitSummary[]> {
    const params = new URLSearchParams({ per_page: String(Math.min(Math.max(Math.trunc(limit), 1), 100)) });
    if (branch) params.set('sha', branch);
    const response = await this.request(`${repoPath(owner, repo)}/commits?${params}`, token, {}, [409]);
    if (response.status === 409) return [];
    const commits = await this.json<GitHubCommit[]>(response);
    return commits.map(({ sha, html_url, author, commit }) => ({
      sha,
      shortSha: sha.slice(0, 7),
      message: commit.message,
      author: commit.author?.name || author?.login || commit.committer?.name || 'Unknown',
      date: commit.author?.date || commit.committer?.date || '',
      url: html_url,
    }));
  }

  async listReleases(owner: string, repo: string, token?: string): Promise<ReleaseInfo[]> {
    const repository = repoPath(owner, repo);
    const releases: ReleaseInfo[] = [];
    let page = 1;
    let hasNext: boolean;
    do {
      const response = await this.request(`${repository}/releases?per_page=100&page=${page}`, token);
      const entries = await this.json<GitHubRelease[]>(response);
      for (const entry of entries) {
        if (!entry.draft) releases.push(await this.mapRelease(repository, entry, token));
      }
      hasNext = /;\s*rel="next"/.test(response.headers.get('link') ?? '');
      page += 1;
    } while (hasNext);
    return releases.sort((a, b) => compareVersions(b.version, a.version) || b.publishedAt.localeCompare(a.publishedAt));
  }

  async createReleaseWithAssets(owner: string, repo: string, params: CreateReleaseParams, token: string): Promise<ReleaseInfo> {
    const repository = repoPath(owner, repo);
    const zip = await openAsBlob(params.zipPath, { type: 'application/zip' });
    const response = await this.request(`${repository}/releases`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag_name: params.tagName, name: params.name, body: params.body, draft: false, prerelease: false }),
    });
    const release = await this.json<GitHubRelease & { upload_url: string }>(response);
    if (!Number.isSafeInteger(release?.id) || release.tag_name !== params.tagName) {
      throw new GitHubApiError('GitHub did not return the created release.', response.status);
    }
    try {
      const upload = new URL(release.upload_url?.replace(/\{\?name(?:,label)?\}$/, '') ?? '', API_ORIGIN);
      if (!release.upload_url || upload.username || upload.password || upload.hash
        || !['https://uploads.github.com', API_ORIGIN].includes(upload.origin)) {
        throw new GitHubApiError('GitHub returned an invalid release upload URL.', response.status);
      }
      const buildAsset = await this.uploadAsset(upload, params.zipFileName, zip, token);
      const manifestAsset = await this.uploadAsset(upload, params.manifestFileName,
        new Blob([params.manifestJson], { type: 'application/json' }), token);
      const mapped = await this.mapRelease(repository, { ...release, assets: [buildAsset, manifestAsset] }, token, params.manifest);
      if (!mapped.buildAsset || !mapped.manifestAsset
        || (params.manifest.sha256 && mapped.buildAsset.sha256?.toLowerCase() !== params.manifest.sha256)) {
        throw new GitHubApiError('GitHub returned unexpected release assets or checksum.', response.status);
      }
      return mapped;
    } catch (error) {
      await this.deleteRelease(owner, repo, String(release.id), token).catch(() => undefined);
      throw error;
    }
  }

  async deleteRelease(owner: string, repo: string, releaseId: string, token: string): Promise<void> {
    await this.request(`${repoPath(owner, repo)}/releases/${encodeURIComponent(releaseId)}`, token, { method: 'DELETE' });
  }

  async getConfigFile(ref: ConfigRepoRef, token?: string, etag?: string): Promise<ConfigFileResult> {
    const query = new URLSearchParams({ ref: ref.branch });
    const headers = etag ? { 'If-None-Match': etag } : undefined;
    const response = await this.request(`${contentsPath(ref)}?${query}`, token, { headers }, [304]);
    const responseEtag = response.headers.get('etag') ?? undefined;
    if (response.status === 304) return { notModified: true, etag: responseEtag ?? etag };

    const data = await this.json<{ content: string; encoding: string; sha: string }>(response);
    if (data?.encoding !== 'base64' || typeof data.content !== 'string' || !data.sha) {
      throw new GitHubApiError('The GitHub config must be a regular JSON file supported by the Contents API.', response.status);
    }
    return { notModified: false, contentJson: Buffer.from(data.content, 'base64').toString('utf8'), sha: data.sha, etag: responseEtag };
  }

  async putConfigFile(ref: ConfigRepoRef, contentJson: string, commitMessage: string, sha?: string, token?: string): Promise<{ sha: string }> {
    const response = await this.request(contentsPath(ref), token, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: commitMessage,
        content: Buffer.from(contentJson, 'utf8').toString('base64'),
        branch: ref.branch,
        sha,
      }),
    });
    const data = await this.json<{ content: { sha: string } }>(response);
    if (!data?.content?.sha) {
      throw new GitHubApiError('GitHub did not return the updated config file revision.', response.status);
    }
    return { sha: data.content.sha };
  }

  private async uploadAsset(url: URL, name: string, body: Blob, token: string): Promise<GitHubAsset> {
    const target = new URL(url);
    target.searchParams.set('name', name);
    let response: Response;
    try {
      response = await this.fetchImpl(target.href, {
        method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(10 * 60_000),
        headers: {
          Authorization: `Bearer ${token}`, Accept: API_ACCEPT, 'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': body.type, 'Content-Length': String(body.size),
        },
      });
    } catch {
      throw new GitHubApiError('Could not upload the release asset. Check your connection and try again.', 0);
    }
    if (!response.ok) throw await GitHubApiError.fromResponse(response);
    const asset = await this.json<GitHubAsset>(response);
    if (!Number.isSafeInteger(asset?.id) || asset.name !== name || asset.size !== body.size
      || (asset.state && asset.state !== 'uploaded')) {
      throw new GitHubApiError('GitHub did not confirm the uploaded release asset.', response.status);
    }
    return asset;
  }

  private async mapRelease(repository: string, release: GitHubRelease, token?: string, uploadedManifest?: ReleaseManifest): Promise<ReleaseInfo> {
    const assets = release.assets.filter((asset) => !asset.state || asset.state === 'uploaded');
    const zip = assets.reduce<GitHubAsset | null>(
      (best, asset) => zipScore(asset) > (best ? zipScore(best) : 0) ? asset : best,
      null,
    );
    const packagedManifest = zip?.name.replace(/-win64(-v\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?)\.zip$/i, '$1.manifest.json');
    const standaloneManifest = assets.find((asset) => asset !== zip && asset.name === packagedManifest)
      ?? assets.find((asset) => asset.name.toLowerCase() === MANIFEST_FILENAME);
    const toReleaseAsset = (asset: GitHubAsset) => mapAsset(
      asset,
      token ? `${API_ORIGIN}${assetPath(repository, asset)}` : asset.browser_download_url,
    );
    const buildAsset = zip ? toReleaseAsset(zip) : null;
    const manifestAsset = standaloneManifest ? toReleaseAsset(standaloneManifest) : null;
    const manifest = uploadedManifest ?? (standaloneManifest ? await this.loadManifest(repository, standaloneManifest, token) : null);
    if (buildAsset && !buildAsset.sha256 && manifest?.sha256) buildAsset.sha256 = manifest.sha256;

    return {
      id: String(release.id),
      tagName: release.tag_name,
      version: uploadedManifest?.version ?? VERSIONED_RELEASE_TAG.exec(release.tag_name)?.[2] ?? normalizeVersion(release.tag_name),
      name: release.name ?? release.tag_name,
      body: release.body ?? '',
      publishedAt: release.published_at ?? release.created_at,
      htmlUrl: release.html_url,
      prerelease: release.prerelease,
      buildAsset,
      manifestAsset,
      manifest,
    };
  }

  private async loadManifest(repository: string, asset: GitHubAsset, token?: string) {
    // The archive's embedded manifest is still available if the optional external one is invalid.
    try {
      let url = new URL(token ? `${API_ORIGIN}${assetPath(repository, asset)}` : asset.browser_download_url);
      const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      for (let redirects = 0; redirects <= 5; redirects += 1) {
        if (url.protocol !== 'https:' || url.username || url.password) return null;
        const headers = new Headers({ Accept: DOWNLOAD_ACCEPT });
        if (token && url.origin === API_ORIGIN) headers.set('Authorization', `Bearer ${token}`);
        const response = await this.fetchImpl(url.toString(), { headers, redirect: 'manual', signal });
        const location = response.headers.get('location');
        if (response.status >= 300 && response.status < 400 && location) {
          url = new URL(location, url);
          continue;
        }
        if (!response.ok) return null;
        const manifest = releaseManifestSchema.safeParse(await response.json());
        return manifest.success ? manifest.data : null;
      }
    } catch {
      return null;
    }
    return null;
  }

  private async json<T>(response: Response): Promise<T> {
    try {
      return await response.json() as T;
    } catch {
      throw new GitHubApiError('GitHub returned an invalid API response.', response.status);
    }
  }

  private async request(path: string, token?: string, init: RequestInit = {}, allowed: number[] = []): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('Accept', API_ACCEPT);
    headers.set('X-GitHub-Api-Version', '2022-11-28');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    let response: Response;
    try {
      response = await this.fetchImpl(`${API_ORIGIN}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new GitHubApiError('Could not reach GitHub. Check your connection and try again.', 0);
    }
    if (!response.ok && !allowed.includes(response.status)) throw await GitHubApiError.fromResponse(response);
    return response;
  }
}
