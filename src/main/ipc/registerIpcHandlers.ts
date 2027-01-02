import { stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { app, dialog, ipcMain, nativeImage, shell, type BrowserWindow } from 'electron';
import { z } from 'zod';
import type { IBuildDistributionService, ILauncherUpdaterService, IStarterKitService } from '@shared/contracts/services';
import { IPC_CHANNELS as channels } from '@shared/ipc/channels';
import {
  addCommentInputSchema, addDevlogInputSchema, appSettingsSchema, castGameVoteInputSchema, createJamInputSchema,
  deployGameBuildInputSchema, gameProjectSchema, hostLobbyInputSchema, jamSchema, lobbyAddressRegex,
  lobbyRoomCodeRegex, registerGameInputSchema, scaffoldStarterKitInputSchema, suggestThemeInputSchema,
  toggleCommentReactionInputSchema,
} from '@shared/schemas';
import type { AuthSession, NetworkHints, PathActionResult, SelectedImageFile } from '@shared/types/domain';
import { isSafeGameId } from '../services/distribution/installPaths';
import type { CoreServices } from '../services';

const text = z.string().min(1).max(4096).refine((value) => !value.includes('\0'));
const gameId = text.refine(isSafeGameId, 'Invalid game ID');
const localPath = text.refine((value) => path.isAbsolute(value) && !/^\\\\[?.]\\/.test(value), 'Expected an absolute filesystem path');
const settingsPatch = appSettingsSchema.extend({
  installRootDir: localPath,
  localProjectFolders: z.record(gameId, localPath),
}).partial().strict();
const updateJam = jamSchema.pick({
  title: true, theme: true, description: true, rules: true, deadlineAt: true,
  starterRepoUrl: true, recommendedEngines: true, developers: true, bannerArtwork: true,
}).partial().extend({ jamId: text }).strict();
const updateGame = gameProjectSchema.pick({
  title: true, tagline: true, description: true, engine: true, status: true,
  coverArtwork: true, screenshots: true, tags: true,
}).partial().extend({ gameId }).strict();

interface IpcOptions extends CoreServices {
  distribution: IBuildDistributionService;
  starterKits: IStarterKitService;
  updater: ILauncherUpdaterService;
  getWindow: () => BrowserWindow | null;
  isRendererUrl: (url: string) => boolean;
}

type InvokeChannel = (typeof channels)[Exclude<keyof typeof channels, `EVENT_${string}`>];
type Handler = (window: BrowserWindow, ...args: unknown[]) => unknown;

function publicSession(session: AuthSession): AuthSession {
  const { authenticated, mode, user, scopes, storageBackend } = session;
  return {
    authenticated, mode, scopes, storageBackend,
    user: user && { login: user.login, name: user.name, avatarUrl: user.avatarUrl, profileUrl: user.profileUrl },
  };
}

async function authOperation<T>(operation: () => Promise<T>, failure: string): Promise<T> {
  try {
    return await operation();
  } catch {
    throw new Error(failure);
  }
}

const MAX_COVER_SOURCE_BYTES = 25 * 1024 * 1024;

function sanitizeLaunchArg(value: string, fallback: string): string {
  const cleaned = value.replace(/[\0\r\n\t"%&|<>^`]/g, '').trim().slice(0, 48);
  return cleaned && !cleaned.startsWith('-') ? cleaned : fallback;
}

function assertSafeLobbyAddress(address: string): string {
  const trimmed = address.trim();
  if (!lobbyAddressRegex.test(trimmed)) throw new Error('Lobby address contains invalid characters.');
  return trimmed;
}

function assertSafeLobbyRoomCode(roomCode: string): string {
  const trimmed = roomCode.trim().toUpperCase();
  if (!lobbyRoomCodeRegex.test(trimmed)) throw new Error('Lobby room code contains invalid characters.');
  return trimmed;
}

function detectNetworkHints(): NetworkHints {
  const ifaces = os.networkInterfaces();
  let lanIp: string | null = null;
  let tailscaleIp: string | null = null;
  for (const entries of Object.values(ifaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const parts = entry.address.split('.').map(Number);
      if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) {
        tailscaleIp ??= entry.address;
      } else if (!lanIp && (parts[0] === 192 || parts[0] === 10 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31))) {
        lanIp = entry.address;
      }
    }
  }
  return { lanIp, tailscaleIp, hostname: os.hostname() };
}

async function openDirectory(directory: string): Promise<PathActionResult> {
  try {
    if (!(await stat(directory)).isDirectory()) return { ok: false, error: 'Path is not a folder' };
    const error = await shell.openPath(directory);
    return error ? { ok: false, error } : { ok: true };
  } catch {
    return { ok: false, error: 'Could not open the folder' };
  }
}

export function registerIpcHandlers({
  settingsStore, installedGamesStore, authService, jamService, distribution, starterKits, updater, getWindow, isRendererUrl,
}: IpcOptions): () => void {
  const handlers: Record<InvokeChannel, Handler> = {
    [channels.APP_GET_BOOTSTRAP]: async () => {
      const [auth, settings, config, installedGames] = await Promise.all([
        authOperation(() => authService.getSession(), 'Could not read the GitHub session'),
        settingsStore.get(), jamService.getConfig(), installedGamesStore.getMap(),
      ]);
      return {
        auth: publicSession(auth), settings, config, installedGames, syncStatus: jamService.getSyncStatus(),
        activeDownloads: distribution.getActiveDownloads(), runningGames: distribution.getRunningGames(),
        launcherUpdate: updater.getState(), appVersion: app.getVersion(), platform: process.platform,
      };
    },
    [channels.APP_WINDOW_MINIMIZE]: (window) => window.minimize(),
    [channels.APP_WINDOW_MAXIMIZE]: (window) => {
      if (window.isMaximized()) window.unmaximize();
      else window.maximize();
    },
    [channels.APP_WINDOW_CLOSE]: (window) => window.close(),
    [channels.APP_OPEN_EXTERNAL]: async (_window, value) => {
      const url = new URL(text.parse(value));
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('Only HTTP and HTTPS links can be opened');
      }
      await shell.openExternal(url.href);
    },
    [channels.APP_OPEN_PATH]: (_window, value) => openDirectory(localPath.parse(value)),
    [channels.APP_SELECT_FOLDER]: async (window, value) => {
      const title = text.optional().parse(value);
      const result = await dialog.showOpenDialog(window, { title, properties: ['openDirectory'] });
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
    [channels.APP_SELECT_ZIP_FILE]: async (window, value) => {
      const result = await dialog.showOpenDialog(window, {
        title: text.optional().parse(value), properties: ['openFile'], filters: [{ name: 'ZIP archives', extensions: ['zip'] }],
      });
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
    [channels.APP_SELECT_IMAGE_FILE]: async (window, value): Promise<SelectedImageFile | null> => {
      const result = await dialog.showOpenDialog(window, {
        title: text.optional().parse(value) ?? 'Choose cover artwork',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      const filePath = result.filePaths[0];
      const fileInfo = await stat(filePath);
      if (!fileInfo.isFile() || fileInfo.size > MAX_COVER_SOURCE_BYTES) {
        throw new Error('Image file must be under 25 MB.');
      }
      const img = nativeImage.createFromPath(filePath);
      if (img.isEmpty()) throw new Error('Could not read the selected image file.');
      const size = img.getSize();
      const resized = size.width > 760 ? img.resize({ width: 760, quality: 'good' }) : img;
      const jpeg = resized.toJPEG(82);
      if (jpeg.length > 500_000) throw new Error('Image is too large even after compression. Choose a smaller screenshot.');
      return {
        path: filePath,
        name: path.basename(filePath),
        dataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      };
    },

    [channels.AUTH_GET_SESSION]: async () => publicSession(await authOperation(
      () => authService.getSession(), 'Could not read the GitHub session',
    )),
    [channels.AUTH_SIGN_IN_PAT]: async (_window, input) => {
      const token = text.parse(input);
      return publicSession(await authOperation(() => authService.signInWithPat(token), 'GitHub rejected the sign-in attempt'));
    },
    [channels.AUTH_START_DEVICE_FLOW]: async (_window, input) => {
      const clientId = text.parse(input);
      const { deviceCode, userCode, verificationUri, expiresIn, interval } = await authOperation(
        () => authService.startDeviceFlow(clientId), 'Could not start GitHub device sign-in',
      );
      return { deviceCode, userCode, verificationUri, expiresIn, interval };
    },
    [channels.AUTH_POLL_DEVICE_FLOW]: async (_window, client, code) => {
      const clientId = text.parse(client);
      const deviceCode = text.parse(code);
      const result = await authOperation(
        () => authService.pollDeviceFlow(clientId, deviceCode), 'Could not check GitHub device sign-in',
      );
      return {
        status: result.status,
        session: result.session && publicSession(result.session),
        error: result.error && 'GitHub device sign-in failed',
      };
    },
    [channels.AUTH_ENABLE_DEMO_MODE]: async () => publicSession(await authOperation(
      () => authService.enableDemoMode(), 'Could not enable demo mode',
    )),
    [channels.AUTH_SIGN_OUT]: async () => publicSession(await authOperation(
      () => authService.signOut(), 'Could not sign out',
    )),

    [channels.JAM_SYNC_ALL]: (_window, force) => jamService.syncAll(z.boolean().optional().parse(force)),
    [channels.JAM_GET_CONFIG]: () => jamService.getConfig(),
    [channels.JAM_CREATE]: (_window, input) => jamService.createJam(createJamInputSchema.parse(input)),
    [channels.JAM_UPDATE]: (_window, input) => jamService.updateJam(updateJam.parse(input)),
    [channels.JAM_ARCHIVE]: (_window, id) => jamService.archiveJam(text.parse(id)),
    [channels.JAM_REGISTER_GAME]: (_window, input) => jamService.registerGame(registerGameInputSchema.parse(input)),
    [channels.JAM_UPDATE_GAME]: (_window, input) => jamService.updateGame(updateGame.parse(input)),
    [channels.JAM_ADD_DEVLOG]: (_window, input) => jamService.addDevlog(addDevlogInputSchema.extend({ gameId }).parse(input)),
    [channels.JAM_REFRESH_GAME_ACTIVITY]: (_window, id) => jamService.refreshGameActivity(gameId.parse(id)),
    [channels.JAM_DISCOVER_REPO]: (_window, owner, repo) => jamService.discoverRepo(text.parse(owner), text.parse(repo)),

    [channels.VOTING_CAST_GAME_VOTE]: (_window, input) => jamService.castGameVote(castGameVoteInputSchema.parse(input)),
    [channels.VOTING_SUGGEST_THEME]: (_window, input) => jamService.suggestTheme(suggestThemeInputSchema.parse(input)),
    [channels.VOTING_TOGGLE_THEME_VOTE]: (_window, id) => jamService.toggleThemeVote(text.parse(id)),
    [channels.VOTING_REMOVE_THEME_NOMINATION]: (_window, id) => jamService.removeThemeNomination(text.parse(id)),
    [channels.VOTING_REVEAL_RESULTS]: (_window, id) => jamService.revealJamResults(text.parse(id)),

    [channels.LOBBIES_GET_NETWORK_INFO]: () => detectNetworkHints(),
    [channels.LOBBIES_OPEN]: async (_window, rawInput) => {
      const input = hostLobbyInputSchema.parse(rawInput);
      const result = await jamService.openLobby(input);
      if (input.launchGame !== false && await installedGamesStore.get(result.lobby.gameId)) {
        const session = await authService.getSession();
        const playerName = sanitizeLaunchArg(session.user?.name || session.user?.login || 'Host', 'Host');
        const safeRoomCode = result.lobby.roomCode ? assertSafeLobbyRoomCode(result.lobby.roomCode) : undefined;
        const extraEnv: Record<string, string> = {
          FRIDAY_BUILDS_MODE: 'host',
          FRIDAY_BUILDS_PLAYER_NAME: playerName,
          ...(result.lobby.port ? { FRIDAY_BUILDS_JOIN_PORT: String(result.lobby.port) } : {}),
          ...(safeRoomCode ? { FRIDAY_BUILDS_ROOM_CODE: safeRoomCode } : {}),
        };
        const extraArgs = [
          '--host',
          ...(result.lobby.port ? [`--port=${result.lobby.port}`] : []),
          ...(safeRoomCode ? [`--room=${safeRoomCode}`] : []),
          `--name=${playerName}`,
        ];
        await distribution.launchGame(result.lobby.gameId, { extraEnv, extraArgs }).catch(() => undefined);
      }
      return result;
    },
    [channels.LOBBIES_CLOSE]: (_window, id) => jamService.closeLobby(text.parse(id)),
    [channels.LOBBIES_JOIN]: async (window, id) => {
      const lobbyId = text.parse(id);
      const config = await jamService.getConfig();
      const lobby = (config.lobbies ?? []).find((entry) => entry.id === lobbyId);
      if (!lobby) throw new Error('This lobby is no longer open.');
      const { launchMinimizesLauncher } = await settingsStore.get();
      const auth = await authService.getSession();
      const playerName = sanitizeLaunchArg(auth.user?.name || auth.user?.login || 'Player', 'Player');
      const safeAddress = lobby.address ? assertSafeLobbyAddress(lobby.address) : undefined;
      const safePort = lobby.port && Number.isInteger(lobby.port) && lobby.port >= 1 && lobby.port <= 65535 ? lobby.port : 7777;
      const safeRoomCode = lobby.roomCode ? assertSafeLobbyRoomCode(lobby.roomCode) : undefined;
      const extraEnv: Record<string, string> = {
        FRIDAY_BUILDS_MODE: 'join',
        FRIDAY_BUILDS_PLAYER_NAME: playerName,
        ...(safeAddress ? { FRIDAY_BUILDS_JOIN_ADDRESS: safeAddress } : {}),
        ...(safeAddress ? { FRIDAY_BUILDS_JOIN_PORT: String(safePort) } : {}),
        ...(safeRoomCode ? { FRIDAY_BUILDS_ROOM_CODE: safeRoomCode } : {}),
      };
      const extraArgs = [
        ...(safeAddress ? [`--join=${safeAddress}:${safePort}`, `-FridayJoin=${safeAddress}:${safePort}`] : []),
        ...(safeRoomCode ? [`--room=${safeRoomCode}`] : []),
        `--name=${playerName}`,
      ];
      const session = await distribution.launchGame(lobby.gameId, { extraEnv, extraArgs });
      if (launchMinimizesLauncher && !window.isDestroyed()) window.minimize();
      return session;
    },

    [channels.COMMENTS_ADD]: (_window, input) => jamService.addComment(addCommentInputSchema.parse(input)),
    [channels.COMMENTS_TOGGLE_REACTION]: (_window, input) => jamService.toggleCommentReaction(toggleCommentReactionInputSchema.parse(input)),
    [channels.COMMENTS_DELETE]: (_window, id) => jamService.deleteComment(text.parse(id)),

    [channels.DEPLOY_INSPECT_SOURCE]: (_window, source) => jamService.inspectBuildSource(localPath.parse(source)),
    [channels.DEPLOY_PUBLISH_BUILD]: (_window, input) => jamService.deployGameBuild(
      deployGameBuildInputSchema.extend({ sourcePath: localPath }).parse(input),
    ),

    [channels.KITS_LIST]: () => starterKits.listKits(),
    [channels.KITS_SCAFFOLD]: async (_window, rawInput) => {
      const input = scaffoldStarterKitInputSchema.extend({ destinationParentDir: localPath }).strict().parse(rawInput);
      const config = await jamService.getConfig();
      const targetJamId = input.jamId ?? config.activeJamId;
      const jam = targetJamId ? config.jams.find((item) => item.id === targetJamId) ?? null : null;
      return starterKits.scaffoldKit(input, jam);
    },

    [channels.LIBRARY_LIST_INSTALLED]: () => installedGamesStore.list(),
    [channels.LIBRARY_INSTALL_GAME]: async (_window, input) => {
      const { gameId: id, releaseTag } = z.object({ gameId, releaseTag: text.optional() }).strict().parse(input);
      const game = (await jamService.getConfig()).games.find((candidate) => candidate.id === id);
      if (!game) throw new Error('Game is not in the current jam configuration');
      const release = releaseTag === undefined || game.latestRelease?.tagName === releaseTag
        ? game.latestRelease : game.releases?.find((candidate) => candidate.tagName === releaseTag);
      const asset = release?.buildAsset;
      if (!release || !asset) throw new Error('No Windows build is available for this release');
      const headers = await authOperation(
        () => jamService.getDownloadAuthHeaders(asset.downloadUrl), 'Could not authorize the build download',
      );
      return distribution.installGame(game, release, headers);
    },
    [channels.LIBRARY_CANCEL_DOWNLOAD]: (_window, id) => distribution.cancelDownload(gameId.parse(id)),
    [channels.LIBRARY_LAUNCH_GAME]: async (window, id) => {
      const { launchMinimizesLauncher } = await settingsStore.get();
      const session = await distribution.launchGame(gameId.parse(id));
      if (launchMinimizesLauncher && !window.isDestroyed()) window.minimize();
      return session;
    },
    [channels.LIBRARY_STOP_GAME]: (_window, id) => distribution.stopGame(gameId.parse(id)),
    [channels.LIBRARY_UNINSTALL_GAME]: (_window, id) => distribution.uninstallGame(gameId.parse(id)),
    [channels.LIBRARY_OPEN_INSTALL_FOLDER]: async (_window, id) => {
      const game = await installedGamesStore.get(gameId.parse(id));
      return game ? openDirectory(game.installPath) : { ok: false, error: 'Game is not installed' };
    },

    [channels.SETTINGS_GET]: () => settingsStore.get(),
    [channels.SETTINGS_UPDATE]: (_window, patch) => settingsStore.update(settingsPatch.parse(patch)),
    [channels.SETTINGS_SET_LOCAL_PROJECT_FOLDER]: (_window, id, folder) => (
      settingsStore.setLocalProjectFolder(gameId.parse(id), localPath.nullable().parse(folder))
    ),

    [channels.UPDATER_GET_STATE]: () => updater.getState(),
    [channels.UPDATER_CHECK]: () => updater.checkForUpdates(),
    [channels.UPDATER_DOWNLOAD_AND_INSTALL]: () => updater.downloadAndInstall(),
  };

  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      const window = getWindow();
      const frame = event.senderFrame;
      if (!window || window.isDestroyed() || event.sender !== window.webContents
        || !frame || frame !== window.webContents.mainFrame || !isRendererUrl(frame.url)) {
        throw new Error('Untrusted IPC sender');
      }
      return handler(window, ...args);
    });
  }

  const broadcast = (channel: string, payload: unknown) => {
    const window = getWindow();
    if (!window || window.isDestroyed()) return;
    const contents = window.webContents;
    if (contents.isDestroyed() || !isRendererUrl(contents.getURL())) return;
    try {
      contents.send(channel, payload);
    } catch (error) {
      console.error('Could not send launcher event', error);
    }
  };
  const unsubscribe = [
    distribution.onDownloadProgress((progress) => broadcast(channels.EVENT_DOWNLOAD_PROGRESS, progress)),
    distribution.onRunningGamesChanged((sessions) => broadcast(channels.EVENT_RUNNING_GAMES_CHANGED, sessions)),
    jamService.onSyncStatusChanged((status) => broadcast(channels.EVENT_SYNC_STATUS_CHANGED, status)),
    jamService.onConfigUpdated((config) => broadcast(channels.EVENT_CONFIG_UPDATED, config)),
    updater.onStateChanged((state) => broadcast(channels.EVENT_LAUNCHER_UPDATE_CHANGED, state)),
  ];
  return () => {
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
    unsubscribe.forEach((dispose) => dispose());
  };
}
