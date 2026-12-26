import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog } from 'electron';
import { ElectronSecretStore } from './ipc/electronSecretStore';
import { registerIpcHandlers } from './ipc/registerIpcHandlers';
import { createCoreServices } from './services';
import { BuildDistributionService } from './services/distribution/buildDistributionService';
import { StarterKitService } from './services/kits/starterKitService';
import { LauncherUpdaterService } from './services/updater/launcherUpdater';

let window: BrowserWindow | null = null;

async function start() {
  const root = app.getAppPath();
  const userDataDir = app.getPath('userData');
  const devUrl = app.isPackaged ? undefined : process.env.FRIDAY_BUILDS_DEV_URL;
  const productionPage = path.join(root, 'dist', 'index.html');
  const allowed = new URL(devUrl ?? pathToFileURL(productionPage).href);
  if (devUrl && (!['http:', 'https:'].includes(allowed.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(allowed.hostname)
    || allowed.username || allowed.password)) {
    throw new Error('The development renderer must use a local HTTP or HTTPS URL');
  }
  const isRendererUrl = (input: string) => {
    try {
      const candidate = new URL(input);
      candidate.hash = allowed.hash;
      return candidate.href === allowed.href;
    } catch {
      return false;
    }
  };

  const defaultInstallRootDir = path.join(userDataDir, 'games');
  const localBuildsDir = path.join(userDataDir, 'local-builds');
  const starterKitsDir = app.isPackaged
    ? path.join(process.resourcesPath, 'starter-kits')
    : path.join(root, 'starter-kits');
  await Promise.all([defaultInstallRootDir, localBuildsDir].map((directory) => mkdir(directory, { recursive: true })));
  const core = createCoreServices({
    userDataDir,
    defaultInstallRootDir,
    defaultConfigRepo: { owner: 'gjshirey', repo: 'friday-builds-jams', branch: 'main', filePath: 'friday-builds.json' },
    localBuildsDir,
    secretStore: new ElectronSecretStore(userDataDir),
  });
  const distribution = new BuildDistributionService(core);
  const starterKits = new StarterKitService(starterKitsDir);
  const updater = new LauncherUpdaterService({
    currentVersion: app.getVersion(),
    updatesDir: path.join(userDataDir, 'updates'),
    settingsStore: core.settingsStore,
    authService: core.authService,
    onQuitForInstall: () => app.quit(),
  });
  const unregister = registerIpcHandlers({ ...core, distribution, starterKits, updater, getWindow: () => window, isRendererUrl });
  app.once('will-quit', unregister);

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.on('will-navigate', (event, url) => {
      if (!isRendererUrl(url)) event.preventDefault();
    });
  });

  async function createWindow() {
    const launcher = new BrowserWindow({
      icon: path.join(root, 'assets', 'icon.ico'),
      width: 1440,
      height: 900,
      minWidth: 840,
      minHeight: 600,
      frame: false,
      backgroundColor: '#0b0d11',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    window = launcher;
    launcher.on('closed', () => { if (window === launcher) window = null; });
    const contents = launcher.webContents;
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.on('will-frame-navigate', (event) => {
      if (!event.isMainFrame || !isRendererUrl(event.url)) event.preventDefault();
    });
    contents.on('will-redirect', (event) => {
      if (!event.isMainFrame || !isRendererUrl(event.url)) event.preventDefault();
    });
    contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    contents.session.setPermissionCheckHandler(() => false);
    if (devUrl) await launcher.loadURL(allowed.href);
    else await launcher.loadFile(productionPage);
  }

  await createWindow();
  void updater.cleanupStaleUpdates();
  void core.settingsStore.get().then(async (settings) => {
    if (settings.autoCheckReleasesOnLaunch) {
      await Promise.allSettled([core.jamService.syncAll(), updater.checkForUpdates()]);
    }
  }).catch((error: unknown) => console.error('Could not sync releases at startup', error));
  const syncTimer = setInterval(() => {
    if (!window || window.isDestroyed()) return;
    void core.authService.getSession().then((session) => {
      if (session.authenticated && session.mode === 'github') {
        return core.jamService.pollRemote();
      }
    }).catch(() => undefined);
  }, 120_000);
  syncTimer.unref();
  app.once('will-quit', () => clearInterval(syncTimer));
  app.on('activate', () => {
    if (!window) void createWindow().catch(reportStartupFailure);
  });
}

function reportStartupFailure(error: unknown) {
  console.error('Friday Builds could not start', error);
  dialog.showErrorBox('Friday Builds', 'The launcher could not start. Check the application logs for details.');
  app.quit();
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  void app.whenReady().then(start).catch(reportStartupFailure);
} else {
  app.quit();
}
