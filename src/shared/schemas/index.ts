import { z } from 'zod';

const safeRelativePathRegex = /^(?![\\/])(?![a-zA-Z]:)(?!.*\.\.(?:[\\/]|$)).+$/;
const githubOwnerRegex = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/;
const githubRepoRegex = /^(?!\.{1,2}$)[a-zA-Z0-9._-]{1,100}$/;
export const lobbyAddressRegex = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}|[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*|\[?[0-9a-fA-F:]{2,45}\]?)$/;
export const lobbyRoomCodeRegex = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;

const builtinArtworkRegex = /^artwork:\/\/[a-zA-Z0-9/_-]+$/;
const rasterDataUrlRegex = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function isSafeArtworkSource(value: string): boolean {
  if (value === '' || builtinArtworkRegex.test(value) || rasterDataUrlRegex.test(value)) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export const artworkSourceSchema = z
  .string()
  .max(750_000)
  .refine(isSafeArtworkSource, 'Artwork must be an HTTPS image URL, JPEG/PNG/WebP data URL, or built-in scene');

export const developerSchema = z.object({
  id: z.string().min(1),
  githubUsername: z.string().min(1),
  displayName: z.string().min(1),
  role: z.string().optional(),
  accentColor: z.string().min(4),
  avatarUrl: z.string().optional(),
});

export const devlogEntrySchema = z.object({
  id: z.string().min(1),
  authorId: z.string().min(1),
  title: z.string().min(1).max(160),
  body: z.string().min(1).max(10000),
  createdAt: z.string().min(1),
  tags: z.array(z.string()).optional(),
});

export const commitSummarySchema = z.object({
  sha: z.string().min(1),
  shortSha: z.string().min(1),
  message: z.string(),
  author: z.string(),
  date: z.string(),
  url: z.string(),
});

export const releaseAssetSchema = z.object({
  id: z.union([z.number(), z.string()]),
  name: z.string().min(1),
  size: z.number().nonnegative(),
  downloadUrl: z.string().min(1),
  contentType: z.string(),
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
});

export const releaseManifestSchema = z.object({
  schemaVersion: z.literal(1),
  gameId: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  executable: z
    .string()
    .min(1)
    .regex(safeRelativePathRegex, 'Executable must be a safe relative path within the archive'),
  args: z.array(z.string()).optional(),
  workingDir: z
    .string()
    .regex(safeRelativePathRegex, 'Working directory must be a safe relative path')
    .optional(),
  engine: z.string().optional(),
  platform: z.literal('win32'),
  minOsVersion: z.string().optional(),
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
  notes: z.string().optional(),
});

export const releaseInfoSchema = z.object({
  id: z.string().min(1),
  tagName: z.string().min(1),
  version: z.string().min(1),
  name: z.string(),
  body: z.string(),
  publishedAt: z.string(),
  htmlUrl: z.string(),
  prerelease: z.boolean(),
  buildAsset: releaseAssetSchema.nullable(),
  manifestAsset: releaseAssetSchema.nullable(),
  manifest: releaseManifestSchema.nullable().optional(),
});

export const gameProjectSchema = z.object({
  id: z.string().min(1),
  jamId: z.string().min(1),
  title: z.string().min(1),
  slug: z.string().min(1),
  tagline: z.string(),
  description: z.string(),
  developerId: z.string().min(1),
  repoOwner: z.string().min(1),
  repoName: z.string().min(1),
  repoUrl: z.string().min(1),
  defaultBranch: z.string().min(1).default('main'),
  engine: z.string().min(1),
  status: z.enum(['concept', 'in-progress', 'playable', 'submitted', 'released']),
  coverArtwork: artworkSourceSchema.optional(),
  screenshots: z.array(artworkSourceSchema).default([]),
  tags: z.array(z.string()).default([]),
  devlogs: z.array(devlogEntrySchema).default([]),
  localFolderPath: z.string().optional(),
  recentCommits: z.array(commitSummarySchema).optional(),
  latestRelease: releaseInfoSchema.nullable().optional(),
  releases: z.array(releaseInfoSchema).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const jamSchema = z.object({
  id: z.string().min(1),
  number: z.number().int().positive(),
  title: z.string().min(1),
  theme: z.string().min(1),
  description: z.string(),
  rules: z.array(z.string()).default([]),
  startsAt: z.string(),
  deadlineAt: z.string(),
  status: z.enum(['upcoming', 'active', 'archived']),
  votingRevealed: z.boolean().optional(),
  starterRepoUrl: z.string().optional(),
  recommendedEngines: z.array(z.string()).default([]),
  developers: z.array(developerSchema).default([]),
  gameIds: z.array(z.string()).default([]),
  bannerArtwork: artworkSourceSchema.optional(),
  archivedAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const voteScoresSchema = z.object({
  overall: z.number().int().min(1).max(5),
  theme: z.number().int().min(1).max(5),
  fun: z.number().int().min(1).max(5),
  art: z.number().int().min(1).max(5),
});

export const gameVoteSchema = z.object({
  gameId: z.string().min(1),
  jamId: z.string().min(1),
  voterId: z.string().min(1),
  voterName: z.string().min(1),
  scores: voteScoresSchema,
  comment: z.string().max(1000).optional(),
  updatedAt: z.string().min(1),
});

export const themeNominationSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(2).max(120),
  pitch: z.string().max(400).default(''),
  proposedBy: z.string().min(1),
  voterIds: z.array(z.string().min(1)).default([]),
  createdAt: z.string().min(1),
});

export const lobbySessionSchema = z.object({
  id: z.string().min(1),
  gameId: z.string().min(1),
  gameTitle: z.string().min(1),
  jamId: z.string().min(1),
  hostId: z.string().min(1),
  hostName: z.string().min(1),
  mode: z.enum(['direct-ip', 'room-code']),
  address: z.string().max(120).regex(lobbyAddressRegex, 'Enter a valid IPv4, IPv6, or hostname').optional(),
  port: z.number().int().min(1).max(65535).optional(),
  roomCode: z.string().max(32).regex(lobbyRoomCodeRegex, 'Room code must use letters, numbers, dashes, or underscores').optional(),
  maxPlayers: z.number().int().min(2).max(64).default(8),
  note: z.string().max(200).optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export const hostLobbyInputSchema = z.object({
  gameId: z.string().min(1),
  mode: z.enum(['direct-ip', 'room-code']),
  address: z.string().trim().max(120).regex(lobbyAddressRegex, 'Enter a valid IPv4, IPv6, or hostname').optional(),
  port: z.number().int().min(1).max(65535).optional(),
  roomCode: z.string().trim().max(32).regex(lobbyRoomCodeRegex, 'Room code must use 2–32 letters or numbers').optional(),
  maxPlayers: z.number().int().min(2).max(64).optional(),
  note: z.string().max(200).optional(),
  launchGame: z.boolean().optional(),
});

export const commentReactionKeySchema = z.enum(['fire', 'trophy', 'skull', 'gamepad']);

export const jamCommentSchema = z.object({
  id: z.string().min(1),
  jamId: z.string().min(1),
  gameId: z.string().min(1).optional(),
  authorId: z.string().min(1),
  authorName: z.string().min(1),
  authorAvatarUrl: artworkSourceSchema.optional(),
  body: z.string().trim().min(1).max(1200),
  reactions: z.record(commentReactionKeySchema, z.array(z.string().min(1))).default({}),
  createdAt: z.string().min(1),
});

export const addCommentInputSchema = z.object({
  jamId: z.string().min(1),
  gameId: z.string().min(1).optional(),
  body: z.string().trim().min(1).max(1200),
});

export const toggleCommentReactionInputSchema = z.object({
  commentId: z.string().min(1),
  reaction: commentReactionKeySchema,
});

export const jamConfigDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  communityName: z.string().min(1),
  updatedAt: z.string(),
  activeJamId: z.string().nullable(),
  developers: z.array(developerSchema),
  jams: z.array(jamSchema),
  games: z.array(gameProjectSchema),
  votes: z.array(gameVoteSchema).default([]),
  themeNominations: z.array(themeNominationSchema).default([]),
  lobbies: z.array(lobbySessionSchema).default([]),
  comments: z.array(jamCommentSchema).default([]),
});

export const configRepoRefSchema = z.object({
  owner: z.string().regex(githubOwnerRegex, 'Enter a valid GitHub owner'),
  repo: z.string().regex(githubRepoRegex, 'Enter a valid GitHub repository name'),
  branch: z.string().min(1).max(200).refine((value) => !/[\0\s~^:?*[\]\\]|\.\./.test(value), 'Enter a valid branch name').default('main'),
  filePath: z.string().min(1).max(260).regex(safeRelativePathRegex, 'Enter a safe repository file path').default('friday-builds.json'),
});

export const launcherRepoRefSchema = z.object({
  owner: z.string().regex(githubOwnerRegex, 'Enter a valid GitHub owner'),
  repo: z.string().regex(githubRepoRegex, 'Enter a valid GitHub repository name'),
});

export const appSettingsSchema = z.object({
  installRootDir: z.string().min(1),
  configRepo: configRepoRefSchema.nullable(),
  launcherRepo: launcherRepoRefSchema.nullable().default({ owner: 'gjshirey', repo: 'friday-builds' }),
  githubOAuthClientId: z.string().default(''),
  autoCheckReleasesOnLaunch: z.boolean().default(true),
  syncIntervalMinutes: z.number().int().min(1).max(1440).default(15),
  localProjectFolders: z.record(z.string(), z.string()).default({}),
  launchMinimizesLauncher: z.boolean().default(false),
  soundEffectsEnabled: z.boolean().default(true),
  demoModeEnabled: z.boolean().default(false),
});

export const createJamInputSchema = z.object({
  title: z.string().min(2).max(120),
  theme: z.string().min(2).max(120),
  description: z.string().max(4000).default(''),
  rules: z.array(z.string().min(1)).default([]),
  startsAt: z.string().min(1),
  deadlineAt: z.string().min(1),
  starterRepoUrl: z.string().optional(),
  recommendedEngines: z.array(z.string()).default([]),
  developers: z.array(developerSchema).default([]),
  setAsActive: z.boolean().optional(),
  bannerArtwork: artworkSourceSchema.optional(),
});

export const registerGameInputSchema = z.object({
  jamId: z.string().min(1),
  title: z.string().min(2).max(120),
  tagline: z.string().max(240).default(''),
  description: z.string().max(4000).default(''),
  developerId: z.string().min(1),
  repoOwner: z.string().min(1),
  repoName: z.string().min(1),
  defaultBranch: z.string().min(1).optional(),
  engine: z.string().min(1),
  status: z.enum(['concept', 'in-progress', 'playable', 'submitted', 'released']).optional(),
  coverArtwork: artworkSourceSchema.optional(),
  tags: z.array(z.string()).optional(),
});

export const addDevlogInputSchema = z.object({
  gameId: z.string().min(1),
  authorId: z.string().min(1),
  title: z.string().min(2).max(160),
  body: z.string().min(2).max(10000),
  tags: z.array(z.string()).optional(),
});

export const castGameVoteInputSchema = z.object({
  jamId: z.string().min(1),
  gameId: z.string().min(1),
  scores: voteScoresSchema,
  comment: z.string().max(1000).optional(),
});

export const suggestThemeInputSchema = z.object({
  title: z.string().min(2).max(120),
  pitch: z.string().max(400).default(''),
});

export const deployGameBuildInputSchema = z.object({
  jamId: z.string().min(1),
  existingGameId: z.string().min(1).optional(),
  title: z.string().min(2).max(120),
  tagline: z.string().max(240).optional(),
  description: z.string().max(4000).optional(),
  engine: z.string().max(80).optional(),
  developerId: z.string().min(1).optional(),
  version: z.string().min(1).max(40).regex(/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'Use a semantic version like 1.0.0'),
  releaseNotes: z.string().max(4000).optional(),
  sourcePath: z.string().min(1).max(4096),
  executableRelativePath: z
    .string()
    .min(1)
    .regex(safeRelativePathRegex, 'Executable must be a safe relative path'),
  coverArtwork: artworkSourceSchema.optional(),
  repoOwner: z.string().min(1).optional(),
  repoName: z.string().min(1).optional(),
});

export const scaffoldStarterKitInputSchema = z.object({
  kitId: z.string().min(1).max(64),
  projectName: z.string().min(2).max(80),
  destinationParentDir: z.string().min(1).max(4096),
  jamId: z.string().min(1).optional(),
});
