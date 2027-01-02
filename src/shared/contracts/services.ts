import type {
  AddCommentInput,
  AddDevlogInput,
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
  InstalledGame,
  JamConfigDocument,
  LauncherUpdateState,
  LobbySession,
  RegisterGameInput,
  ReleaseInfo,
  RepoDiscoveryResult,
  RunningGameSession,
  ScaffoldStarterKitInput,
  ScaffoldStarterKitResult,
  StarterKitInfo,
  SuggestThemeInput,
  SyncStatus,
  ToggleCommentReactionInput,
  UpdateGameInput,
  UpdateJamInput,
} from '../types/domain';

export interface ISecretStore {
  isEncryptionAvailable(): boolean;
  getSecret(key: string): Promise<string | null>;
  setSecret(key: string, value: string): Promise<void>;
  deleteSecret(key: string): Promise<void>;
}

export interface IAuthService {
  getSession(): Promise<AuthSession>;
  /** Main-process internal only — never return over IPC. */
  getToken(): Promise<string | null>;
  signInWithPat(token: string): Promise<AuthSession>;
  startDeviceFlow(clientId: string): Promise<DeviceFlowStartResult>;
  pollDeviceFlow(clientId: string, deviceCode: string): Promise<DeviceFlowPollResult>;
  enableDemoMode(): Promise<AuthSession>;
  signOut(): Promise<AuthSession>;
}

export interface ISettingsStore {
  get(): Promise<AppSettings>;
  update(patch: Partial<AppSettings>): Promise<AppSettings>;
  setLocalProjectFolder(gameId: string, folderPath: string | null): Promise<AppSettings>;
}

export interface IInstalledGamesStore {
  list(): Promise<InstalledGame[]>;
  getMap(): Promise<Record<string, InstalledGame>>;
  get(gameId: string): Promise<InstalledGame | null>;
  upsert(record: InstalledGame): Promise<void>;
  remove(gameId: string): Promise<void>;
  recordPlaySession(gameId: string, durationSeconds: number): Promise<void>;
}

export interface IJamBackendService {
  getConfig(): Promise<JamConfigDocument>;
  getSyncStatus(): SyncStatus;
  syncAll(force?: boolean): Promise<{ config: JamConfigDocument; syncStatus: SyncStatus }>;
  pollRemote(): Promise<{ config: JamConfigDocument; syncStatus: SyncStatus }>;
  createJam(input: CreateJamInput): Promise<JamConfigDocument>;
  updateJam(input: UpdateJamInput): Promise<JamConfigDocument>;
  archiveJam(jamId: string): Promise<JamConfigDocument>;
  registerGame(input: RegisterGameInput): Promise<JamConfigDocument>;
  updateGame(input: UpdateGameInput): Promise<JamConfigDocument>;
  addDevlog(input: AddDevlogInput): Promise<JamConfigDocument>;
  refreshGameActivity(gameId: string): Promise<GameProject>;
  discoverRepo(repoOwner: string, repoName: string): Promise<RepoDiscoveryResult>;
  castGameVote(input: CastGameVoteInput): Promise<JamConfigDocument>;
  suggestTheme(input: SuggestThemeInput): Promise<JamConfigDocument>;
  toggleThemeVote(nominationId: string): Promise<JamConfigDocument>;
  removeThemeNomination(nominationId: string): Promise<JamConfigDocument>;
  revealJamResults(jamId: string): Promise<JamConfigDocument>;
  openLobby(input: HostLobbyInput): Promise<{ config: JamConfigDocument; lobby: LobbySession }>;
  closeLobby(lobbyId: string): Promise<JamConfigDocument>;
  addComment(input: AddCommentInput): Promise<JamConfigDocument>;
  toggleCommentReaction(input: ToggleCommentReactionInput): Promise<JamConfigDocument>;
  deleteComment(commentId: string): Promise<JamConfigDocument>;
  inspectBuildSource(sourcePath: string): Promise<InspectBuildSourceResult>;
  deployGameBuild(input: DeployGameBuildInput): Promise<DeployGameBuildResult>;
  getDownloadAuthHeaders(url: string): Promise<Record<string, string>>;
  onSyncStatusChanged(cb: (status: SyncStatus) => void): () => void;
  onConfigUpdated(cb: (config: JamConfigDocument) => void): () => void;
}

export interface GameLaunchOptions {
  extraArgs?: string[];
  extraEnv?: Record<string, string>;
}

export interface IBuildDistributionService {
  installGame(
    game: GameProject,
    release: ReleaseInfo,
    authHeaders?: Record<string, string>
  ): Promise<InstalledGame>;
  cancelDownload(gameId: string): Promise<void>;
  launchGame(gameId: string, options?: GameLaunchOptions): Promise<RunningGameSession>;
  stopGame(gameId: string): Promise<void>;
  uninstallGame(gameId: string): Promise<void>;
  getActiveDownloads(): DownloadProgress[];
  getRunningGames(): RunningGameSession[];
  onDownloadProgress(cb: (progress: DownloadProgress) => void): () => void;
  onRunningGamesChanged(cb: (sessions: RunningGameSession[]) => void): () => void;
}

export interface ILauncherUpdaterService {
  getState(): LauncherUpdateState;
  checkForUpdates(): Promise<LauncherUpdateState>;
  downloadAndInstall(): Promise<void>;
  cleanupStaleUpdates(): Promise<void>;
  onStateChanged(cb: (state: LauncherUpdateState) => void): () => void;
}

export interface IStarterKitService {
  listKits(): StarterKitInfo[];
  scaffoldKit(
    input: ScaffoldStarterKitInput,
    jam?: { title?: string; theme: string; description?: string; deadlineAt: string; rules: string[] } | null,
  ): Promise<ScaffoldStarterKitResult>;
}
