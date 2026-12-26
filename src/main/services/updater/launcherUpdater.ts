import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, rm } from 'node:fs/promises';
import type { IAuthService, ILauncherUpdaterService, ISettingsStore } from '@shared/contracts/services';
import type { LauncherUpdateState } from '@shared/types/domain';
import { compareVersions, isNewerVersion, normalizeVersion } from '@shared/utils/semver';
import { DownloadManager } from '../distribution/downloadManager';
import { isSafePathComponent, resolveWithin } from '../distribution/installPaths';

const API_ORIGIN = 'https://api.github.com';
const API_HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'FridayBuilds/0.1.0',
};

interface GitHubReleaseAsset {
  id: number;
  name: string;
  size: number;
  url: string;
  browser_download_url: string;
  digest?: string | null;
}

interface GitHubReleaseRecord {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  html_url: string;
  assets: GitHubReleaseAsset[];
}

interface PendingInstaller {
  version: string;
  fileName: string;
  downloadUrl: string;
  expectedSha256?: string;
  size: number;
}

export interface LauncherUpdaterOptions {
  currentVersion: string;
  updatesDir: string;
  settingsStore: ISettingsStore;
  authService: Pick<IAuthService, 'getToken'>;
  fetchImpl?: typeof fetch;
  downloadManager?: DownloadManager;
  launchInstaller?: (installerPath: string) => Promise<void> | void;
  onQuitForInstall?: () => void;
}

function scoreInstallerAsset(name: string): number {
  const lower = name.toLowerCase();
  if (!lower.endsWith('.exe')) return 0;
  if (lower.includes('uninstaller')) return 0;
  if (lower.includes('setup')) return 3;
  if (lower.includes('installer')) return 2;
  return 1;
}

function parseSha256Text(raw: string): string | undefined {
  const match = /\b([a-f0-9]{64})\b/i.exec(raw);
  return match?.[1].toLowerCase();
}

function defaultLaunchInstaller(installerPath: string): void {
  const child = spawn(installerPath, [], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
}

export class LauncherUpdaterService implements ILauncherUpdaterService {
  private readonly events = new EventEmitter();
  private readonly fetchImpl: typeof fetch;
  private readonly downloader: DownloadManager;
  private readonly launchInstaller: (installerPath: string) => Promise<void> | void;
  private readonly onQuitForInstall?: () => void;
  private state: LauncherUpdateState;
  private pendingInstaller: PendingInstaller | null = null;
  private busy = false;

  constructor(private readonly options: LauncherUpdaterOptions) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.downloader = options.downloadManager ?? new DownloadManager();
    this.launchInstaller = options.launchInstaller ?? defaultLaunchInstaller;
    this.onQuitForInstall = options.onQuitForInstall;
    this.state = {
      phase: 'idle',
      currentVersion: normalizeVersion(options.currentVersion),
    };
  }

  getState(): LauncherUpdateState {
    return { ...this.state };
  }

  onStateChanged(callback: (state: LauncherUpdateState) => void): () => void {
    this.events.on('state', callback);
    return () => this.events.off('state', callback);
  }

  async checkForUpdates(): Promise<LauncherUpdateState> {
    if (this.busy) return this.getState();
    this.busy = true;
    const checkedAt = new Date().toISOString();
    this.setState({
      phase: 'checking',
      currentVersion: this.state.currentVersion,
      checkedAt,
    });

    try {
      const settings = await this.options.settingsStore.get();
      const repo = settings.launcherRepo;
      if (!repo) {
        this.pendingInstaller = null;
        return this.setState({ phase: 'up-to-date', currentVersion: this.state.currentVersion, checkedAt });
      }
      const token = await this.options.authService.getToken();
      const headers: Record<string, string> = { ...API_HEADERS };
      if (token) headers.Authorization = `Bearer ${token}`;

      const url = `${API_ORIGIN}/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/releases?per_page=10`;
      const response = await this.fetchImpl(url, { headers, signal: AbortSignal.timeout(15_000), redirect: 'error' });

      if (response.status === 404) {
        this.pendingInstaller = null;
        return this.setState({ phase: 'up-to-date', currentVersion: this.state.currentVersion, checkedAt });
      }
      if (!response.ok) {
        throw new Error(`Could not check for launcher updates (GitHub HTTP ${response.status}).`);
      }

      const releases = (await response.json()) as GitHubReleaseRecord[];
      const candidates = releases
        .filter((release) => !release.draft && !release.prerelease)
        .map((release) => {
          const installer = [...(release.assets ?? [])]
            .sort((a, b) => scoreInstallerAsset(b.name) - scoreInstallerAsset(a.name))
            .find((asset) => scoreInstallerAsset(asset.name) > 0);
          return installer ? { release, installer, version: normalizeVersion(release.tag_name) } : null;
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) => compareVersions(b.version, a.version));

      const best = candidates[0];
      if (!best || !isNewerVersion(best.version, this.state.currentVersion)) {
        this.pendingInstaller = null;
        return this.setState({ phase: 'up-to-date', currentVersion: this.state.currentVersion, checkedAt });
      }

      const shaAsset = best.release.assets.find((asset) => {
        const lower = asset.name.toLowerCase();
        return lower === `${best.installer.name.toLowerCase()}.sha256` || lower === 'checksums.txt' || lower.endsWith('.sha256');
      });
      let expectedSha256 = /^sha256:([a-f0-9]{64})$/i.exec(best.installer.digest ?? '')?.[1]?.toLowerCase();
      if (!expectedSha256 && shaAsset) {
        expectedSha256 = await this.fetchSha256Asset(shaAsset.url, token);
      }

      const downloadUrl = token ? best.installer.url : best.installer.browser_download_url;
      this.pendingInstaller = {
        version: best.version,
        fileName: best.installer.name,
        downloadUrl,
        expectedSha256,
        size: best.installer.size,
      };

      return this.setState({
        phase: 'available',
        currentVersion: this.state.currentVersion,
        latestVersion: best.version,
        releaseName: best.release.name || `Friday Builds v${best.version}`,
        releaseNotes: best.release.body || '',
        releaseUrl: best.release.html_url,
        publishedAt: best.release.published_at ?? undefined,
        installerName: best.installer.name,
        installerSize: best.installer.size,
        checkedAt,
      });
    } catch (error) {
      this.pendingInstaller = null;
      return this.setState({
        phase: 'error',
        currentVersion: this.state.currentVersion,
        checkedAt,
        error: error instanceof Error ? error.message : 'Could not check for launcher updates.',
      });
    } finally {
      this.busy = false;
    }
  }

  async downloadAndInstall(): Promise<void> {
    if (!this.pendingInstaller) {
      const checked = await this.checkForUpdates();
      if (checked.phase !== 'available' || !this.pendingInstaller) {
        if (checked.phase === 'error') throw new Error(checked.error ?? 'Could not check for launcher updates.');
        throw new Error('Friday Builds is already up to date.');
      }
    }
    if (this.busy) throw new Error('A launcher update is already in progress.');
    this.busy = true;
    const installer = this.pendingInstaller;
    const safeName = `Friday-Builds-Setup-${installer.version.replace(/[^0-9A-Za-z._-]/g, '_')}.exe`;
    if (!isSafePathComponent(safeName) || !safeName.toLowerCase().endsWith('.exe')) {
      this.busy = false;
      throw new Error('Invalid launcher installer filename.');
    }

    try {
      await mkdir(this.options.updatesDir, { recursive: true });
      const destination = resolveWithin(this.options.updatesDir, safeName);
      await rm(destination, { force: true });

      const token = await this.options.authService.getToken();
      const headers: Record<string, string> = { Accept: 'application/octet-stream', 'User-Agent': API_HEADERS['User-Agent'] };
      if (token && (installer.downloadUrl.startsWith('https://api.github.com/') || installer.downloadUrl.startsWith('https://github.com/'))) {
        headers.Authorization = `Bearer ${token}`;
      }

      this.setState({ ...this.state, phase: 'downloading', downloadPercent: 0, error: undefined });
      await this.downloader.download({
        url: installer.downloadUrl,
        destination,
        expectedSha256: installer.expectedSha256,
        headers,
        onProgress: ({ percent }) => {
          this.setState({ ...this.state, phase: 'downloading', downloadPercent: Math.round(percent) });
        },
      });

      this.setState({
        ...this.state,
        phase: 'ready',
        downloadPercent: 100,
        downloadedInstallerPath: destination,
      });

      await this.launchInstaller(destination);
      this.onQuitForInstall?.();
    } catch (error) {
      this.setState({
        ...this.state,
        phase: 'error',
        error: error instanceof Error ? error.message : 'Launcher update failed.',
      });
      throw error;
    } finally {
      this.busy = false;
    }
  }

  private async fetchSha256Asset(assetUrl: string, token: string | null): Promise<string | undefined> {
    try {
      const headers: Record<string, string> = {
        Accept: 'application/octet-stream',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': API_HEADERS['User-Agent'],
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      let response = await this.fetchImpl(assetUrl, { headers, signal: AbortSignal.timeout(10_000), redirect: 'manual' });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) return undefined;
        const nextUrl = new URL(location, assetUrl);
        if (nextUrl.protocol !== 'https:') return undefined;
        response = await this.fetchImpl(nextUrl.href, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
      }
      if (!response.ok) return undefined;
      return parseSha256Text(await response.text());
    } catch {
      return undefined;
    }
  }

  private setState(next: LauncherUpdateState): LauncherUpdateState {
    this.state = next;
    this.events.emit('state', { ...next });
    return this.getState();
  }
}
