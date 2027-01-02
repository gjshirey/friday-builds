export type AuthMode = 'github' | 'demo';

export interface AuthUser {
  login: string;
  name: string;
  avatarUrl?: string;
  profileUrl?: string;
}

export interface AuthSession {
  authenticated: boolean;
  mode: AuthMode;
  user: AuthUser | null;
  scopes: string[];
  storageBackend: 'safeStorage' | 'memory';
}

export interface DeviceFlowStartResult {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface DeviceFlowPollResult {
  status: 'pending' | 'slow_down' | 'authorized' | 'expired' | 'denied' | 'error';
  session?: AuthSession;
  error?: string;
}

export type JamStatus = 'upcoming' | 'active' | 'archived';

export interface Developer {
  id: string;
  githubUsername: string;
  displayName: string;
  role?: string;
  accentColor: string;
  avatarUrl?: string;
}

export type GameStatus = 'concept' | 'in-progress' | 'playable' | 'submitted' | 'released';

export interface DevlogEntry {
  id: string;
  authorId: string;
  title: string;
  body: string;
  createdAt: string;
  tags?: string[];
}

export interface CommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface ReleaseAsset {
  id: number | string;
  name: string;
  size: number;
  downloadUrl: string;
  contentType: string;
  sha256?: string;
}

export interface ReleaseManifest {
  schemaVersion: 1;
  gameId: string;
  name: string;
  version: string;
  executable: string;
  args?: string[];
  workingDir?: string;
  engine?: string;
  platform: 'win32';
  minOsVersion?: string;
  sha256?: string;
  notes?: string;
}

export interface ReleaseInfo {
  id: string;
  tagName: string;
  version: string;
  name: string;
  body: string;
  publishedAt: string;
  htmlUrl: string;
  prerelease: boolean;
  buildAsset: ReleaseAsset | null;
  manifestAsset: ReleaseAsset | null;
  manifest?: ReleaseManifest | null;
}

export interface GameProject {
  id: string;
  jamId: string;
  title: string;
  slug: string;
  tagline: string;
  description: string;
  developerId: string;
  repoOwner: string;
  repoName: string;
  repoUrl: string;
  defaultBranch: string;
  engine: string;
  status: GameStatus;
  coverArtwork?: string;
  screenshots: string[];
  tags: string[];
  devlogs: DevlogEntry[];
  localFolderPath?: string;
  recentCommits?: CommitSummary[];
  latestRelease?: ReleaseInfo | null;
  releases?: ReleaseInfo[];
  createdAt: string;
  updatedAt: string;
}

export interface Jam {
  id: string;
  number: number;
  title: string;
  theme: string;
  description: string;
  rules: string[];
  startsAt: string;
  deadlineAt: string;
  status: JamStatus;
  votingRevealed?: boolean;
  starterRepoUrl?: string;
  recommendedEngines: string[];
  developers: Developer[];
  gameIds: string[];
  bannerArtwork?: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type VoteCategory = 'overall' | 'theme' | 'fun' | 'art';

export interface GameVote {
  gameId: string;
  jamId: string;
  voterId: string;
  voterName: string;
  scores: Record<VoteCategory, number>;
  comment?: string;
  updatedAt: string;
}

export interface ThemeNomination {
  id: string;
  title: string;
  pitch: string;
  proposedBy: string;
  voterIds: string[];
  createdAt: string;
}

export type LobbyMode = 'direct-ip' | 'room-code';

export interface LobbySession {
  id: string;
  gameId: string;
  gameTitle: string;
  jamId: string;
  hostId: string;
  hostName: string;
  mode: LobbyMode;
  address?: string;
  port?: number;
  roomCode?: string;
  maxPlayers: number;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkHints {
  lanIp: string | null;
  tailscaleIp: string | null;
  hostname: string;
}

export interface HostLobbyInput {
  gameId: string;
  mode: LobbyMode;
  address?: string;
  port?: number;
  roomCode?: string;
  maxPlayers?: number;
  note?: string;
  launchGame?: boolean;
}

export interface SelectedImageFile {
  path: string;
  name: string;
  dataUrl: string;
}

export type CommentReactionKey = 'fire' | 'trophy' | 'skull' | 'gamepad';

export interface JamComment {
  id: string;
  jamId: string;
  gameId?: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  body: string;
  reactions: Partial<Record<CommentReactionKey, string[]>>;
  createdAt: string;
}

export interface AddCommentInput {
  jamId: string;
  gameId?: string;
  body: string;
}

export interface ToggleCommentReactionInput {
  commentId: string;
  reaction: CommentReactionKey;
}

export interface JamConfigDocument {
  schemaVersion: 1;
  communityName: string;
  updatedAt: string;
  activeJamId: string | null;
  developers: Developer[];
  jams: Jam[];
  games: GameProject[];
  votes: GameVote[];
  themeNominations: ThemeNomination[];
  lobbies: LobbySession[];
  comments: JamComment[];
}

export type InstallState =
  | 'not-installed'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'installed'
  | 'update-available'
  | 'running'
  | 'error';

export interface InstalledGame {
  gameId: string;
  version: string;
  releaseTag: string;
  installPath: string;
  executablePath: string;
  executableRelativePath: string;
  manifest: ReleaseManifest;
  installedAt: string;
  lastPlayedAt?: string;
  playTimeSeconds: number;
  sizeBytes: number;
  archiveSha256?: string;
}

export type DownloadPhase =
  | 'queued'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadProgress {
  taskId: string;
  gameId: string;
  releaseTag: string;
  version: string;
  phase: DownloadPhase;
  bytesReceived: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec: number;
  message?: string;
  error?: string;
}

export interface RunningGameSession {
  gameId: string;
  pid: number;
  startedAt: string;
  executablePath: string;
}

export interface ConfigRepoRef {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
}

export interface AppSettings {
  installRootDir: string;
  configRepo: ConfigRepoRef | null;
  launcherRepo: Pick<ConfigRepoRef, 'owner' | 'repo'> | null;
  githubOAuthClientId: string;
  autoCheckReleasesOnLaunch: boolean;
  syncIntervalMinutes: number;
  localProjectFolders: Record<string, string>;
  launchMinimizesLauncher: boolean;
  soundEffectsEnabled: boolean;
  demoModeEnabled: boolean;
}

export type LauncherUpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error';

export interface LauncherUpdateState {
  phase: LauncherUpdatePhase;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  installerName?: string;
  installerSize?: number;
  downloadPercent?: number;
  downloadedInstallerPath?: string;
  checkedAt?: string;
  error?: string;
}

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'success' | 'error';
  lastSyncedAt: string | null;
  source: 'github' | 'cache' | 'demo';
  error?: string;
}

export interface AppBootstrapData {
  auth: AuthSession;
  settings: AppSettings;
  syncStatus: SyncStatus;
  config: JamConfigDocument;
  installedGames: Record<string, InstalledGame>;
  activeDownloads: DownloadProgress[];
  runningGames: RunningGameSession[];
  launcherUpdate: LauncherUpdateState;
  appVersion: string;
  platform: string;
}

export interface CreateJamInput {
  title: string;
  theme: string;
  description: string;
  rules: string[];
  startsAt: string;
  deadlineAt: string;
  starterRepoUrl?: string;
  recommendedEngines: string[];
  developers: Developer[];
  setAsActive?: boolean;
  bannerArtwork?: string;
}

export interface UpdateJamInput {
  jamId: string;
  title?: string;
  theme?: string;
  description?: string;
  rules?: string[];
  deadlineAt?: string;
  starterRepoUrl?: string;
  recommendedEngines?: string[];
  developers?: Developer[];
  bannerArtwork?: string;
}

export interface RegisterGameInput {
  jamId: string;
  title: string;
  tagline: string;
  description: string;
  developerId: string;
  repoOwner: string;
  repoName: string;
  defaultBranch?: string;
  engine: string;
  status?: GameStatus;
  coverArtwork?: string;
  tags?: string[];
}

export interface UpdateGameInput {
  gameId: string;
  title?: string;
  tagline?: string;
  description?: string;
  engine?: string;
  status?: GameStatus;
  coverArtwork?: string;
  screenshots?: string[];
  tags?: string[];
}

export interface AddDevlogInput {
  gameId: string;
  authorId: string;
  title: string;
  body: string;
  tags?: string[];
}

export interface InstallGameInput {
  gameId: string;
  releaseTag?: string;
}

export interface RepoDiscoveryResult {
  exists: boolean;
  fullName: string;
  description: string;
  defaultBranch: string;
  htmlUrl: string;
  latestRelease: ReleaseInfo | null;
  recentCommits: CommitSummary[];
}

export interface PathActionResult {
  ok: boolean;
  error?: string;
}

export interface CastGameVoteInput {
  jamId: string;
  gameId: string;
  scores: Record<VoteCategory, number>;
  comment?: string;
}

export interface SuggestThemeInput {
  title: string;
  pitch: string;
}

export interface DetectedExecutable {
  relativePath: string;
  kind: 'exe' | 'html' | 'script';
  recommended: boolean;
}

export interface InspectBuildSourceResult {
  sourcePath: string;
  sourceType: 'folder' | 'zip';
  suggestedTitle: string;
  executables: DetectedExecutable[];
  totalBytes: number;
  fileCount: number;
}

export interface DeployGameBuildInput {
  jamId: string;
  existingGameId?: string;
  title: string;
  tagline?: string;
  description?: string;
  engine?: string;
  developerId?: string;
  version: string;
  releaseNotes?: string;
  sourcePath: string;
  executableRelativePath: string;
  coverArtwork?: string;
  repoOwner?: string;
  repoName?: string;
}

export interface DeployGameBuildResult {
  config: JamConfigDocument;
  game: GameProject;
  release: ReleaseInfo;
}

export interface StarterKitInfo {
  id: string;
  name: string;
  engine: string;
  multiplayer: string;
  difficulty: 'Fastest' | 'Balanced' | 'Advanced';
  tagline: string;
  description: string;
  features: string[];
  includesAgentMd: boolean;
  deployHint: string;
}

export interface ScaffoldStarterKitInput {
  kitId: string;
  projectName: string;
  destinationParentDir: string;
  jamId?: string;
}

export interface ScaffoldStarterKitResult {
  kitId: string;
  projectDir: string;
  projectName: string;
  filesCreated: number;
  agentMdPath: string;
}
