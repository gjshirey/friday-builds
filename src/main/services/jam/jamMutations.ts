import { randomUUID } from 'node:crypto';
import {
  addCommentInputSchema, addDevlogInputSchema, castGameVoteInputSchema, createJamInputSchema, gameProjectSchema,
  hostLobbyInputSchema, jamSchema, suggestThemeInputSchema, toggleCommentReactionInputSchema,
} from '@shared/schemas';
import type {
  AddCommentInput,
  AddDevlogInput,
  AuthUser,
  CastGameVoteInput,
  CreateJamInput,
  DeployGameBuildInput,
  Developer,
  GameProject,
  HostLobbyInput,
  JamConfigDocument,
  LobbySession,
  RegisterGameInput,
  SuggestThemeInput,
  ToggleCommentReactionInput,
  UpdateGameInput,
  UpdateJamInput,
} from '@shared/types/domain';
import { slugify } from '@shared/utils/semver';
import { LOCAL_BUILD_PROTOCOL } from '@shared/constants/fixtures';

const jamChangesSchema = jamSchema.pick({
  title: true,
  theme: true,
  description: true,
  rules: true,
  deadlineAt: true,
  starterRepoUrl: true,
  recommendedEngines: true,
  developers: true,
  bannerArtwork: true,
}).partial();

const gameChangesSchema = gameProjectSchema.pick({
  title: true,
  tagline: true,
  description: true,
  engine: true,
  status: true,
  coverArtwork: true,
  screenshots: true,
  tags: true,
}).partial();

function getJam(config: JamConfigDocument, id: string) {
  const jam = config.jams.find((entry) => entry.id === id);
  if (!jam) throw new Error('Jam not found.');
  return jam;
}

export function voterIdentity(user: AuthUser | null) {
  return user
    ? { voterId: `gh-${user.login.toLowerCase()}`, voterName: user.name || user.login }
    : { voterId: 'local-player', voterName: 'Local Player' };
}

type Voter = ReturnType<typeof voterIdentity>;

export function castGameVote(config: JamConfigDocument, rawInput: CastGameVoteInput, voter: Voter, now: string) {
  const input = castGameVoteInputSchema.parse(rawInput);
  const jam = getJam(config, input.jamId);
  const game = getGame(config, input.gameId);
  if (game.jamId !== jam.id) throw new Error('The game does not belong to this jam.');
  config.votes = config.votes.filter((vote) =>
    vote.jamId !== jam.id || vote.gameId !== game.id || vote.voterId !== voter.voterId,
  );
  config.votes.push({ ...input, ...voter, updatedAt: now });
}

export function suggestTheme(config: JamConfigDocument, rawInput: SuggestThemeInput, voter: Voter, now: string) {
  const input = suggestThemeInputSchema.parse(rawInput);
  config.themeNominations.push({
    ...input, id: randomUUID(), proposedBy: voter.voterName, voterIds: [voter.voterId], createdAt: now,
  });
}

export function toggleThemeVote(config: JamConfigDocument, nominationId: string, voter: Voter) {
  const nomination = config.themeNominations.find(({ id }) => id === nominationId);
  if (!nomination) throw new Error('Theme nomination not found.');
  nomination.voterIds = nomination.voterIds.includes(voter.voterId)
    ? nomination.voterIds.filter((id) => id !== voter.voterId)
    : [...nomination.voterIds, voter.voterId];
}

export function removeThemeNomination(config: JamConfigDocument, nominationId: string) {
  config.themeNominations = config.themeNominations.filter(({ id }) => id !== nominationId);
}

export function revealJamResults(config: JamConfigDocument, jamId: string, now: string) {
  const jam = getJam(config, jamId);
  jam.votingRevealed = true;
  jam.updatedAt = now;
}

const LOBBY_TTL_MS = 6 * 3_600_000;

export function pruneStaleLobbies(config: JamConfigDocument, nowMs = Date.now()) {
  config.lobbies = (config.lobbies ?? []).filter((lobby) => {
    const updated = Date.parse(lobby.updatedAt);
    return Number.isFinite(updated) && nowMs - updated < LOBBY_TTL_MS;
  });
}

export function openLobby(config: JamConfigDocument, rawInput: HostLobbyInput, host: Voter, now: string): LobbySession {
  const input = hostLobbyInputSchema.parse(rawInput);
  const game = getGame(config, input.gameId);
  pruneStaleLobbies(config, Date.parse(now));
  const address = input.address?.trim() || undefined;
  const roomCode = input.roomCode?.trim().toUpperCase() || undefined;
  if (input.mode === 'direct-ip' && !address) throw new Error('Enter your host IP address (LAN or Tailscale).');
  if (input.mode === 'room-code' && !roomCode) throw new Error('Enter a 4-letter room code.');

  // Replace any prior active lobby by the same host for the same game
  config.lobbies = (config.lobbies ?? []).filter((entry) => entry.hostId !== host.voterId || entry.gameId !== game.id);
  const lobby: LobbySession = {
    id: randomUUID(),
    gameId: game.id,
    gameTitle: game.title,
    jamId: game.jamId,
    hostId: host.voterId,
    hostName: host.voterName,
    mode: input.mode,
    ...(address ? { address } : {}),
    ...(input.mode === 'direct-ip' ? { port: input.port ?? 7777 } : {}),
    ...(roomCode ? { roomCode } : {}),
    maxPlayers: input.maxPlayers ?? 8,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    createdAt: now,
    updatedAt: now,
  };
  config.lobbies.unshift(lobby);
  return lobby;
}

export function closeLobby(config: JamConfigDocument, lobbyId: string) {
  config.lobbies = (config.lobbies ?? []).filter((entry) => entry.id !== lobbyId);
}

export function addComment(
  config: JamConfigDocument,
  rawInput: AddCommentInput,
  author: Voter & { avatarUrl?: string },
  now: string,
) {
  const input = addCommentInputSchema.parse(rawInput);
  const jam = getJam(config, input.jamId);
  if (input.gameId) {
    const game = getGame(config, input.gameId);
    if (game.jamId !== jam.id) throw new Error('The game does not belong to this jam.');
  }
  config.comments = config.comments ?? [];
  config.comments.unshift({
    id: randomUUID(),
    jamId: jam.id,
    ...(input.gameId ? { gameId: input.gameId } : {}),
    authorId: author.voterId,
    authorName: author.voterName,
    ...(author.avatarUrl ? { authorAvatarUrl: author.avatarUrl } : {}),
    body: input.body,
    reactions: {},
    createdAt: now,
  });
}

export function toggleCommentReaction(
  config: JamConfigDocument,
  rawInput: ToggleCommentReactionInput,
  voter: Voter,
) {
  const input = toggleCommentReactionInputSchema.parse(rawInput);
  const comment = (config.comments ?? []).find((entry) => entry.id === input.commentId);
  if (!comment) throw new Error('Comment not found.');
  const existing = comment.reactions[input.reaction] ?? [];
  const next = existing.includes(voter.voterId)
    ? existing.filter((id) => id !== voter.voterId)
    : [...existing, voter.voterId];
  if (next.length) comment.reactions[input.reaction] = next;
  else delete comment.reactions[input.reaction];
}

export function deleteComment(config: JamConfigDocument, commentId: string, voter: Voter) {
  const comment = (config.comments ?? []).find((entry) => entry.id === commentId);
  if (!comment) return;
  if (comment.authorId !== voter.voterId) {
    throw new Error('Only the author can delete this comment.');
  }
  config.comments = (config.comments ?? []).filter((entry) => entry.id !== commentId);
}

export function getGame(config: JamConfigDocument, id: string): GameProject {
  const game = config.games.find((entry) => entry.id === id);
  if (!game) throw new Error('Game not found.');
  return game;
}

function mergeDevelopers(config: JamConfigDocument, developers: Developer[]): void {
  const updated = new Map(config.developers.map((developer) => [developer.id, developer]));
  for (const developer of developers) updated.set(developer.id, developer);
  config.developers = [...updated.values()];
}

export function createJam(config: JamConfigDocument, input: CreateJamInput, now: string): void {
  const { setAsActive, ...fields } = createJamInputSchema.parse(input);
  const number = Math.max(0, ...config.jams.map((jam) => jam.number)) + 1;
  const id = `jam-${number}`;
  const jam = {
    ...fields,
    id: config.jams.some((entry) => entry.id === id) ? randomUUID() : id,
    number,
    status: setAsActive ? 'active' as const : 'upcoming' as const,
    gameIds: [],
    createdAt: now,
    updatedAt: now,
  };
  if (setAsActive) {
    for (const previous of config.jams) {
      if (previous.status === 'active') {
        previous.status = 'upcoming';
        previous.updatedAt = now;
      }
    }
    config.activeJamId = jam.id;
  }
  config.jams.push(jam);
  mergeDevelopers(config, jam.developers);
}

export function updateJam(config: JamConfigDocument, input: UpdateJamInput, now: string): void {
  const jam = getJam(config, input.jamId);
  const changes = jamChangesSchema.parse(input);
  if (changes.starterRepoUrl === '') changes.starterRepoUrl = undefined;
  Object.assign(jam, changes, { updatedAt: now });
  if (changes.developers) mergeDevelopers(config, changes.developers);
}

export function archiveJam(config: JamConfigDocument, jamId: string, now: string): void {
  const jam = getJam(config, jamId);
  jam.status = 'archived';
  jam.votingRevealed = true;
  jam.archivedAt ??= now;
  jam.updatedAt = now;
  if (config.activeJamId === jamId) config.activeJamId = null;
}

export function registerGame(
  config: JamConfigDocument,
  input: RegisterGameInput,
  repoUrl: string,
  defaultBranch: string,
  now: string,
  sharedRepository = false,
): GameProject {
  const jam = getJam(config, input.jamId);
  if (jam.status === 'archived') throw new Error('Choose an active or upcoming jam to register this game.');
  const developer = jam.developers.find((entry) => entry.id === input.developerId)
    ?? config.developers.find((entry) => entry.id === input.developerId);
  if (!developer) throw new Error('Choose a registered developer for this game.');

  const repoName = `${input.repoOwner}/${input.repoName}`.toLowerCase();
  if (!sharedRepository && config.games.some((game) => game.jamId === jam.id && `${game.repoOwner}/${game.repoName}`.toLowerCase() === repoName)) {
    throw new Error('This repository already has a game in the jam.');
  }
  const slug = slugify(input.title);
  const existing = new Set(config.games.map((game) => game.id.toLowerCase()));
  const baseId = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug) ? `game-${slug}` : slug;
  let id = baseId;
  for (let suffix = 2; existing.has(id); suffix += 1) id = `${baseId}-${suffix}`;

  const game: GameProject = {
    ...input,
    id,
    slug,
    repoUrl,
    defaultBranch,
    status: input.status ?? 'concept',
    screenshots: [],
    tags: input.tags ?? [],
    devlogs: [],
    createdAt: now,
    updatedAt: now,
  };
  config.games.push(game);
  jam.gameIds.push(id);
  if (!jam.developers.some((entry) => entry.id === developer.id)) jam.developers.push(developer);
  jam.updatedAt = now;
  return game;
}

interface BuildRepository {
  owner: string;
  name: string;
  url: string;
  branch: string;
  shared: boolean;
}

export function prepareBuildGame(
  config: JamConfigDocument, input: DeployGameBuildInput, user: AuthUser | null, now: string, repository?: BuildRepository,
): GameProject {
  const jam = getJam(config, input.jamId);
  const game = input.existingGameId ? getGame(config, input.existingGameId) : undefined;
  if (game && game.jamId !== jam.id) throw new Error('The game does not belong to this jam.');
  if (!game && jam.status === 'archived') throw new Error('Choose an active or upcoming jam to register this game.');

  const developers = [...jam.developers, ...config.developers];
  const { voterId, voterName } = voterIdentity(user);
  const login = user?.login.toLowerCase() ?? 'local-player';
  const developer = input.developerId
    ? developers.find(({ id }) => id === input.developerId)
    : developers.find(({ id, githubUsername }) => id === voterId || (user && githubUsername.toLowerCase() === login))
      ?? { id: voterId, githubUsername: login, displayName: voterName, accentColor: '#67e8f9', avatarUrl: user?.avatarUrl };
  if (!developer) throw new Error('Choose a registered developer for this game.');
  mergeDevelopers(config, [developer]);
  if (!jam.developers.some(({ id }) => id === developer.id)) jam.developers.push(developer);
  jam.updatedAt = now;

  if (repository && !repository.shared && config.games.some((entry) => entry.id !== game?.id
    && entry.repoOwner.toLowerCase() === repository.owner.toLowerCase() && entry.repoName.toLowerCase() === repository.name.toLowerCase())) {
    throw new Error('This repository is already assigned to another game.');
  }
  const engine = input.engine?.trim() || game?.engine || 'Unknown';
  if (game) {
    const repoFields = repository && {
      repoOwner: repository.owner, repoName: repository.name, repoUrl: repository.url, defaultBranch: repository.branch,
    };
    if (repoFields && (game.repoOwner !== repoFields.repoOwner || game.repoName !== repoFields.repoName)) {
      delete game.recentCommits;
    }
    Object.assign(game, repoFields, {
      title: input.title, tagline: input.tagline ?? game.tagline, description: input.description ?? game.description,
      engine, status: 'playable', developerId: input.developerId ? developer.id : game.developerId, updatedAt: now,
      ...(input.coverArtwork ? { coverArtwork: input.coverArtwork } : {}),
    });
    return game;
  }

  const slug = slugify(input.title);
  return registerGame(config, {
    jamId: jam.id, title: input.title, tagline: input.tagline ?? '', description: input.description ?? '', engine,
    repoOwner: repository?.owner ?? 'local', repoName: repository?.name ?? slug, developerId: developer.id, status: 'playable',
    ...(input.coverArtwork ? { coverArtwork: input.coverArtwork } : {}),
  }, repository?.url ?? `${LOCAL_BUILD_PROTOCOL}${slug}`, repository?.branch ?? 'main', now, repository?.shared ?? true);
}

export function updateGame(config: JamConfigDocument, input: UpdateGameInput, now: string): void {
  const game = getGame(config, input.gameId);
  Object.assign(game, gameChangesSchema.parse(input), { updatedAt: now });
}

export function addDevlog(config: JamConfigDocument, input: AddDevlogInput, now: string): void {
  const { gameId, ...entry } = addDevlogInputSchema.parse(input);
  const game = getGame(config, gameId);
  const jam = config.jams.find((candidate) => candidate.id === game.jamId);
  if (!config.developers.some((developer) => developer.id === entry.authorId)
    && !jam?.developers.some((developer) => developer.id === entry.authorId)) {
    throw new Error('Choose a registered developer for this devlog.');
  }
  game.devlogs.unshift({ ...entry, id: randomUUID(), createdAt: now });
  game.updatedAt = now;
}
