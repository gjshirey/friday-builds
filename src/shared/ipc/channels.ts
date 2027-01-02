import type {
  AddCommentInput,
  AddDevlogInput,
  AppBootstrapData,
  AppSettings,
  AuthSession,
  CastGameVoteInput,
  CreateJamInput,
  DeployGameBuildInput,
  DeployGameBuildResult,
  DeviceFlowPollResult,
  DeviceFlowStartResult,
  DownloadProgress,
  GameProject,
  HostLobbyInput,
  InspectBuildSourceResult,
  InstallGameInput,
  InstalledGame,
  JamConfigDocument,
  LauncherUpdateState,
  LobbySession,
  NetworkHints,
  PathActionResult,
  RegisterGameInput,
  RepoDiscoveryResult,
  RunningGameSession,
  ScaffoldStarterKitInput,
  ScaffoldStarterKitResult,
  SelectedImageFile,
  StarterKitInfo,
  SuggestThemeInput,
  SyncStatus,
  ToggleCommentReactionInput,
  UpdateGameInput,
  UpdateJamInput,
} from '../types/domain';

export const IPC_CHANNELS = {
  APP_GET_BOOTSTRAP: 'app:getBootstrap',
  APP_WINDOW_MINIMIZE: 'app:windowMinimize',
  APP_WINDOW_MAXIMIZE: 'app:windowMaximize',
  APP_WINDOW_CLOSE: 'app:windowClose',
  APP_OPEN_EXTERNAL: 'app:openExternal',
  APP_OPEN_PATH: 'app:openPath',
  APP_SELECT_FOLDER: 'app:selectFolder',
  APP_SELECT_ZIP_FILE: 'app:selectZipFile',
  APP_SELECT_IMAGE_FILE: 'app:selectImageFile',

  AUTH_GET_SESSION: 'auth:getSession',
  AUTH_SIGN_IN_PAT: 'auth:signInWithPat',
  AUTH_START_DEVICE_FLOW: 'auth:startDeviceFlow',
  AUTH_POLL_DEVICE_FLOW: 'auth:pollDeviceFlow',
  AUTH_ENABLE_DEMO_MODE: 'auth:enableDemoMode',
  AUTH_SIGN_OUT: 'auth:signOut',

  JAM_SYNC_ALL: 'jam:syncAll',
  JAM_GET_CONFIG: 'jam:getConfig',
  JAM_CREATE: 'jam:create',
  JAM_UPDATE: 'jam:update',
  JAM_ARCHIVE: 'jam:archive',
  JAM_REGISTER_GAME: 'jam:registerGame',
  JAM_UPDATE_GAME: 'jam:updateGame',
  JAM_ADD_DEVLOG: 'jam:addDevlog',
  JAM_REFRESH_GAME_ACTIVITY: 'jam:refreshGameActivity',
  JAM_DISCOVER_REPO: 'jam:discoverRepo',

  VOTING_CAST_GAME_VOTE: 'voting:castGameVote',
  VOTING_SUGGEST_THEME: 'voting:suggestTheme',
  VOTING_TOGGLE_THEME_VOTE: 'voting:toggleThemeVote',
  VOTING_REMOVE_THEME_NOMINATION: 'voting:removeThemeNomination',
  VOTING_REVEAL_RESULTS: 'voting:revealResults',

  LOBBIES_GET_NETWORK_INFO: 'lobbies:getNetworkInfo',
  LOBBIES_OPEN: 'lobbies:open',
  LOBBIES_CLOSE: 'lobbies:close',
  LOBBIES_JOIN: 'lobbies:join',

  COMMENTS_ADD: 'comments:add',
  COMMENTS_TOGGLE_REACTION: 'comments:toggleReaction',
  COMMENTS_DELETE: 'comments:delete',

  DEPLOY_INSPECT_SOURCE: 'deploy:inspectSource',
  DEPLOY_PUBLISH_BUILD: 'deploy:publishBuild',

  KITS_LIST: 'kits:list',
  KITS_SCAFFOLD: 'kits:scaffold',

  LIBRARY_LIST_INSTALLED: 'library:listInstalled',
  LIBRARY_INSTALL_GAME: 'library:installGame',
  LIBRARY_CANCEL_DOWNLOAD: 'library:cancelDownload',
  LIBRARY_LAUNCH_GAME: 'library:launchGame',
  LIBRARY_STOP_GAME: 'library:stopGame',
  LIBRARY_UNINSTALL_GAME: 'library:uninstallGame',
  LIBRARY_OPEN_INSTALL_FOLDER: 'library:openInstallFolder',

  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_SET_LOCAL_PROJECT_FOLDER: 'settings:setLocalProjectFolder',

  UPDATER_GET_STATE: 'updater:getState',
  UPDATER_CHECK: 'updater:check',
  UPDATER_DOWNLOAD_AND_INSTALL: 'updater:downloadAndInstall',

  EVENT_DOWNLOAD_PROGRESS: 'event:downloadProgress',
  EVENT_RUNNING_GAMES_CHANGED: 'event:runningGamesChanged',
  EVENT_SYNC_STATUS_CHANGED: 'event:syncStatusChanged',
  EVENT_CONFIG_UPDATED: 'event:configUpdated',
  EVENT_LAUNCHER_UPDATE_CHANGED: 'event:launcherUpdateChanged',
} as const;

export interface FridayBuildsApi {
  app: {
    getBootstrap(): Promise<AppBootstrapData>;
    windowMinimize(): Promise<void>;
    windowMaximize(): Promise<void>;
    windowClose(): Promise<void>;
    openExternal(url: string): Promise<void>;
    openPath(localPath: string): Promise<PathActionResult>;
    selectFolder(title?: string): Promise<string | null>;
    selectZipFile(title?: string): Promise<string | null>;
    selectImageFile(title?: string): Promise<SelectedImageFile | null>;
  };
  auth: {
    getSession(): Promise<AuthSession>;
    signInWithPat(token: string): Promise<AuthSession>;
    startDeviceFlow(clientId: string): Promise<DeviceFlowStartResult>;
    pollDeviceFlow(clientId: string, deviceCode: string): Promise<DeviceFlowPollResult>;
    enableDemoMode(): Promise<AuthSession>;
    signOut(): Promise<AuthSession>;
  };
  jam: {
    syncAll(force?: boolean): Promise<{ config: JamConfigDocument; syncStatus: SyncStatus }>;
    getConfig(): Promise<JamConfigDocument>;
    createJam(input: CreateJamInput): Promise<JamConfigDocument>;
    updateJam(input: UpdateJamInput): Promise<JamConfigDocument>;
    archiveJam(jamId: string): Promise<JamConfigDocument>;
    registerGame(input: RegisterGameInput): Promise<JamConfigDocument>;
    updateGame(input: UpdateGameInput): Promise<JamConfigDocument>;
    addDevlog(input: AddDevlogInput): Promise<JamConfigDocument>;
    refreshGameActivity(gameId: string): Promise<GameProject>;
    discoverRepo(repoOwner: string, repoName: string): Promise<RepoDiscoveryResult>;
  };
  voting: {
    castGameVote(input: CastGameVoteInput): Promise<JamConfigDocument>;
    suggestTheme(input: SuggestThemeInput): Promise<JamConfigDocument>;
    toggleThemeVote(nominationId: string): Promise<JamConfigDocument>;
    removeThemeNomination(nominationId: string): Promise<JamConfigDocument>;
    revealResults(jamId: string): Promise<JamConfigDocument>;
  };
  lobbies: {
    getNetworkInfo(): Promise<NetworkHints>;
    open(input: HostLobbyInput): Promise<{ config: JamConfigDocument; lobby: LobbySession }>;
    close(lobbyId: string): Promise<JamConfigDocument>;
    join(lobbyId: string): Promise<RunningGameSession>;
  };
  comments: {
    add(input: AddCommentInput): Promise<JamConfigDocument>;
    toggleReaction(input: ToggleCommentReactionInput): Promise<JamConfigDocument>;
    delete(commentId: string): Promise<JamConfigDocument>;
  };
  deploy: {
    inspectSource(sourcePath: string): Promise<InspectBuildSourceResult>;
    publishBuild(input: DeployGameBuildInput): Promise<DeployGameBuildResult>;
  };
  kits: {
    list(): Promise<StarterKitInfo[]>;
    scaffold(input: ScaffoldStarterKitInput): Promise<ScaffoldStarterKitResult>;
  };
  library: {
    listInstalled(): Promise<InstalledGame[]>;
    installGame(input: InstallGameInput): Promise<InstalledGame>;
    cancelDownload(gameId: string): Promise<void>;
    launchGame(gameId: string): Promise<RunningGameSession>;
    stopGame(gameId: string): Promise<void>;
    uninstallGame(gameId: string): Promise<void>;
    openInstallFolder(gameId: string): Promise<PathActionResult>;
  };
  settings: {
    get(): Promise<AppSettings>;
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
    setLocalProjectFolder(gameId: string, folderPath: string | null): Promise<AppSettings>;
  };
  updater: {
    getState(): Promise<LauncherUpdateState>;
    checkForUpdates(): Promise<LauncherUpdateState>;
    downloadAndInstall(): Promise<void>;
  };
  events: {
    onDownloadProgress(cb: (progress: DownloadProgress) => void): () => void;
    onRunningGamesChanged(cb: (sessions: RunningGameSession[]) => void): () => void;
    onSyncStatusChanged(cb: (status: SyncStatus) => void): () => void;
    onConfigUpdated(cb: (config: JamConfigDocument) => void): () => void;
    onLauncherUpdateChanged(cb: (state: LauncherUpdateState) => void): () => void;
  };
}
