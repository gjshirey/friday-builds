import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS as channels, type FridayBuildsApi } from '@shared/ipc/channels';

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: FridayBuildsApi = {
  app: {
    getBootstrap: () => ipcRenderer.invoke(channels.APP_GET_BOOTSTRAP),
    windowMinimize: () => ipcRenderer.invoke(channels.APP_WINDOW_MINIMIZE),
    windowMaximize: () => ipcRenderer.invoke(channels.APP_WINDOW_MAXIMIZE),
    windowClose: () => ipcRenderer.invoke(channels.APP_WINDOW_CLOSE),
    openExternal: (url) => ipcRenderer.invoke(channels.APP_OPEN_EXTERNAL, url),
    openPath: (localPath) => ipcRenderer.invoke(channels.APP_OPEN_PATH, localPath),
    selectFolder: (title) => ipcRenderer.invoke(channels.APP_SELECT_FOLDER, title),
    selectZipFile: (title) => ipcRenderer.invoke(channels.APP_SELECT_ZIP_FILE, title),
    selectImageFile: (title) => ipcRenderer.invoke(channels.APP_SELECT_IMAGE_FILE, title),
  },
  auth: {
    getSession: () => ipcRenderer.invoke(channels.AUTH_GET_SESSION),
    signInWithPat: (token) => ipcRenderer.invoke(channels.AUTH_SIGN_IN_PAT, token),
    startDeviceFlow: (clientId) => ipcRenderer.invoke(channels.AUTH_START_DEVICE_FLOW, clientId),
    pollDeviceFlow: (clientId, deviceCode) => ipcRenderer.invoke(channels.AUTH_POLL_DEVICE_FLOW, clientId, deviceCode),
    enableDemoMode: () => ipcRenderer.invoke(channels.AUTH_ENABLE_DEMO_MODE),
    signOut: () => ipcRenderer.invoke(channels.AUTH_SIGN_OUT),
  },
  jam: {
    syncAll: (force) => ipcRenderer.invoke(channels.JAM_SYNC_ALL, force),
    getConfig: () => ipcRenderer.invoke(channels.JAM_GET_CONFIG),
    createJam: (input) => ipcRenderer.invoke(channels.JAM_CREATE, input),
    updateJam: (input) => ipcRenderer.invoke(channels.JAM_UPDATE, input),
    archiveJam: (jamId) => ipcRenderer.invoke(channels.JAM_ARCHIVE, jamId),
    registerGame: (input) => ipcRenderer.invoke(channels.JAM_REGISTER_GAME, input),
    updateGame: (input) => ipcRenderer.invoke(channels.JAM_UPDATE_GAME, input),
    addDevlog: (input) => ipcRenderer.invoke(channels.JAM_ADD_DEVLOG, input),
    refreshGameActivity: (gameId) => ipcRenderer.invoke(channels.JAM_REFRESH_GAME_ACTIVITY, gameId),
    discoverRepo: (owner, repo) => ipcRenderer.invoke(channels.JAM_DISCOVER_REPO, owner, repo),
  },
  library: {
    listInstalled: () => ipcRenderer.invoke(channels.LIBRARY_LIST_INSTALLED),
    installGame: (input) => ipcRenderer.invoke(channels.LIBRARY_INSTALL_GAME, input),
    cancelDownload: (gameId) => ipcRenderer.invoke(channels.LIBRARY_CANCEL_DOWNLOAD, gameId),
    launchGame: (gameId) => ipcRenderer.invoke(channels.LIBRARY_LAUNCH_GAME, gameId),
    stopGame: (gameId) => ipcRenderer.invoke(channels.LIBRARY_STOP_GAME, gameId),
    uninstallGame: (gameId) => ipcRenderer.invoke(channels.LIBRARY_UNINSTALL_GAME, gameId),
    openInstallFolder: (gameId) => ipcRenderer.invoke(channels.LIBRARY_OPEN_INSTALL_FOLDER, gameId),
  },
  voting: {
    castGameVote: (input) => ipcRenderer.invoke(channels.VOTING_CAST_GAME_VOTE, input),
    suggestTheme: (input) => ipcRenderer.invoke(channels.VOTING_SUGGEST_THEME, input),
    toggleThemeVote: (id) => ipcRenderer.invoke(channels.VOTING_TOGGLE_THEME_VOTE, id),
    removeThemeNomination: (id) => ipcRenderer.invoke(channels.VOTING_REMOVE_THEME_NOMINATION, id),
    revealResults: (jamId) => ipcRenderer.invoke(channels.VOTING_REVEAL_RESULTS, jamId),
  },
  lobbies: {
    getNetworkInfo: () => ipcRenderer.invoke(channels.LOBBIES_GET_NETWORK_INFO),
    open: (input) => ipcRenderer.invoke(channels.LOBBIES_OPEN, input),
    close: (lobbyId) => ipcRenderer.invoke(channels.LOBBIES_CLOSE, lobbyId),
    join: (lobbyId) => ipcRenderer.invoke(channels.LOBBIES_JOIN, lobbyId),
  },
  comments: {
    add: (input) => ipcRenderer.invoke(channels.COMMENTS_ADD, input),
    toggleReaction: (input) => ipcRenderer.invoke(channels.COMMENTS_TOGGLE_REACTION, input),
    delete: (commentId) => ipcRenderer.invoke(channels.COMMENTS_DELETE, commentId),
  },
  deploy: {
    inspectSource: (sourcePath) => ipcRenderer.invoke(channels.DEPLOY_INSPECT_SOURCE, sourcePath),
    publishBuild: (input) => ipcRenderer.invoke(channels.DEPLOY_PUBLISH_BUILD, input),
  },
  kits: {
    list: () => ipcRenderer.invoke(channels.KITS_LIST),
    scaffold: (input) => ipcRenderer.invoke(channels.KITS_SCAFFOLD, input),
  },
  settings: {
    get: () => ipcRenderer.invoke(channels.SETTINGS_GET),
    update: (patch) => ipcRenderer.invoke(channels.SETTINGS_UPDATE, patch),
    setLocalProjectFolder: (gameId, folder) => ipcRenderer.invoke(channels.SETTINGS_SET_LOCAL_PROJECT_FOLDER, gameId, folder),
  },
  updater: {
    getState: () => ipcRenderer.invoke(channels.UPDATER_GET_STATE),
    checkForUpdates: () => ipcRenderer.invoke(channels.UPDATER_CHECK),
    downloadAndInstall: () => ipcRenderer.invoke(channels.UPDATER_DOWNLOAD_AND_INSTALL),
  },
  events: {
    onDownloadProgress: (callback) => subscribe(channels.EVENT_DOWNLOAD_PROGRESS, callback),
    onRunningGamesChanged: (callback) => subscribe(channels.EVENT_RUNNING_GAMES_CHANGED, callback),
    onSyncStatusChanged: (callback) => subscribe(channels.EVENT_SYNC_STATUS_CHANGED, callback),
    onConfigUpdated: (callback) => subscribe(channels.EVENT_CONFIG_UPDATED, callback),
    onLauncherUpdateChanged: (callback) => subscribe(channels.EVENT_LAUNCHER_UPDATE_CHANGED, callback),
  },
};

contextBridge.exposeInMainWorld('fridayBuilds', api);
