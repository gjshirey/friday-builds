import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IAuthService, ISettingsStore } from '@shared/contracts/services';
import type { AppSettings, LauncherUpdateState } from '@shared/types/domain';
import { LauncherUpdaterService } from '@main/services/updater/launcherUpdater';

const installerPayload = Buffer.from('MZ-fake-nsis-installer-payload');
const installerSha = createHash('sha256').update(installerPayload).digest('hex');

describe('LauncherUpdaterService', () => {
  let root: string;
  let updatesDir: string;
  let server: Server | undefined;

  const baseSettings: AppSettings = {
    installRootDir: 'C:\\Games',
    configRepo: null,
    launcherRepo: { owner: 'gjshirey', repo: 'friday-builds' },
    githubOAuthClientId: '',
    autoCheckReleasesOnLaunch: true,
    syncIntervalMinutes: 15,
    localProjectFolders: {},
    launchMinimizesLauncher: false,
    soundEffectsEnabled: true,
    demoModeEnabled: false,
  };

  function makeStores(token: string | null = null): { settingsStore: ISettingsStore; authService: Pick<IAuthService, 'getToken'> } {
    return {
      settingsStore: {
        get: async () => baseSettings,
        update: async (patch) => ({ ...baseSettings, ...patch }),
        setLocalProjectFolder: async () => baseSettings,
      },
      authService: {
        getToken: async () => token,
      },
    };
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'friday-updater-'));
    updatesDir = path.join(root, 'updates');
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => {
        server!.close(() => resolve());
        server!.closeAllConnections();
      });
      server = undefined;
    }
    await rm(root, { recursive: true, force: true });
  });

  it('reports up-to-date when no releases exist yet (404)', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('Not Found', { status: 404 }));
    const updater = new LauncherUpdaterService({
      currentVersion: '0.1.0',
      updatesDir,
      ...makeStores(),
      fetchImpl,
    });
    const state = await updater.checkForUpdates();
    expect(state).toMatchObject({ phase: 'up-to-date', currentVersion: '0.1.0' });
  });

  it('detects a newer release, verifies SHA-256, downloads, launches installer, and quits', async () => {
    server = createServer((req, res) => {
      if (req.url === '/download') {
        res.writeHead(200, { 'Content-Length': installerPayload.length });
        res.end(installerPayload);
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const downloadUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/download`;

    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes('/releases?')) {
        return Response.json([
          {
            id: 1,
            tag_name: 'v0.2.0',
            name: 'Friday Builds v0.2.0',
            body: 'Added auto-updates.',
            draft: false,
            prerelease: false,
            published_at: '2026-12-26T12:00:00Z',
            html_url: 'https://github.com/gjshirey/friday-builds/releases/tag/v0.2.0',
            assets: [
              {
                id: 10,
                name: 'Friday Builds-Setup-0.2.0.exe',
                size: installerPayload.length,
                url: downloadUrl,
                browser_download_url: downloadUrl,
                digest: `sha256:${installerSha}`,
              },
            ],
          },
        ]);
      }
      return new Response('Not Found', { status: 404 });
    });

    const launchInstaller = vi.fn();
    const onQuitForInstall = vi.fn();
    const states: LauncherUpdateState['phase'][] = [];

    const updater = new LauncherUpdaterService({
      currentVersion: '0.1.0',
      updatesDir,
      ...makeStores('ghp_private_token'),
      fetchImpl,
      launchInstaller,
      onQuitForInstall,
    });
    updater.onStateChanged((s) => states.push(s.phase));

    const checked = await updater.checkForUpdates();
    expect(checked).toMatchObject({
      phase: 'available',
      currentVersion: '0.1.0',
      latestVersion: '0.2.0',
      installerName: 'Friday Builds-Setup-0.2.0.exe',
    });

    await updater.downloadAndInstall();
    expect(launchInstaller).toHaveBeenCalledTimes(1);
    const launchedPath = launchInstaller.mock.calls[0][0] as string;
    expect(launchedPath.startsWith(updatesDir)).toBe(true);
    expect(launchedPath.endsWith('.exe')).toBe(true);
    expect(await readFile(launchedPath)).toEqual(installerPayload);
    expect(onQuitForInstall).toHaveBeenCalledTimes(1);
    expect(states).toEqual(expect.arrayContaining(['checking', 'available', 'downloading', 'ready']));
  });

  it('rejects a corrupted installer download when SHA-256 does not match', async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Length': installerPayload.length });
      res.end(installerPayload);
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const downloadUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/bad`;

    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json([
      {
        id: 2,
        tag_name: 'v0.3.0',
        name: 'Friday Builds v0.3.0',
        body: '',
        draft: false,
        prerelease: false,
        published_at: '2026-12-26T12:00:00Z',
        html_url: 'https://github.com/gjshirey/friday-builds/releases/tag/v0.3.0',
        assets: [
          {
            id: 20,
            name: 'Friday Builds-Setup-0.3.0.exe',
            size: installerPayload.length,
            url: downloadUrl,
            browser_download_url: downloadUrl,
            digest: `sha256:${'f'.repeat(64)}`,
          },
        ],
      },
    ]));

    const launchInstaller = vi.fn();
    const updater = new LauncherUpdaterService({
      currentVersion: '0.1.0',
      updatesDir,
      ...makeStores(),
      fetchImpl,
      launchInstaller,
    });
    await updater.checkForUpdates();
    await expect(updater.downloadAndInstall()).rejects.toThrow(/checksum mismatch/i);
    expect(launchInstaller).not.toHaveBeenCalled();
    expect(updater.getState().phase).toBe('error');
  });

  it('refuses launcher updates pointing to untrusted non-GitHub hosts', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json([
      {
        id: 3,
        tag_name: 'v0.4.0',
        name: 'Friday Builds v0.4.0',
        body: '',
        draft: false,
        prerelease: false,
        published_at: '2026-12-26T12:00:00Z',
        html_url: 'https://github.com/gjshirey/friday-builds/releases/tag/v0.4.0',
        assets: [
          {
            id: 30,
            name: 'Friday Builds-Setup-0.4.0.exe',
            size: installerPayload.length,
            url: 'https://evil.example.com/setup.exe',
            browser_download_url: 'https://evil.example.com/setup.exe',
            digest: `sha256:${installerSha}`,
          },
        ],
      },
    ]));
    const updater = new LauncherUpdaterService({
      currentVersion: '0.3.0',
      updatesDir,
      ...makeStores(),
      fetchImpl,
    });
    const state = await updater.checkForUpdates();
    expect(state.phase).toBe('error');
    expect(state.error).toMatch(/untrusted download URL/i);
  });

  it('cleans up stale installer binaries and partial downloads on startup', async () => {
    const { mkdir, readdir, writeFile } = await import('node:fs/promises');
    await mkdir(updatesDir, { recursive: true });
    await writeFile(path.join(updatesDir, 'Friday-Builds-Setup-0.2.0.exe'), 'old');
    await writeFile(path.join(updatesDir, 'Friday-Builds-Setup-0.4.0.exe'), 'current');
    await writeFile(path.join(updatesDir, 'Friday-Builds-Setup-0.5.0.exe'), 'newer');
    await writeFile(path.join(updatesDir, 'Friday-Builds-Setup-0.4.0.exe.abc.part'), 'partial');

    const updater = new LauncherUpdaterService({
      currentVersion: '0.4.0',
      updatesDir,
      ...makeStores(),
    });
    await updater.cleanupStaleUpdates();
    expect(await readdir(updatesDir)).toEqual(['Friday-Builds-Setup-0.5.0.exe']);
  });
});
