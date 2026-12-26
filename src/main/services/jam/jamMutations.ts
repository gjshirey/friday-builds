import { randomUUID } from 'node:crypto';
import { addDevlogInputSchema, createJamInputSchema, gameProjectSchema, jamSchema } from '@shared/schemas';
import type {
  AddDevlogInput,
  CreateJamInput,
  Developer,
  GameProject,
  JamConfigDocument,
  RegisterGameInput,
  UpdateGameInput,
  UpdateJamInput,
} from '@shared/types/domain';
import { slugify } from '@shared/utils/semver';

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
): GameProject {
  const jam = getJam(config, input.jamId);
  if (jam.status === 'archived') throw new Error('Choose an active or upcoming jam to register this game.');
  const developer = jam.developers.find((entry) => entry.id === input.developerId)
    ?? config.developers.find((entry) => entry.id === input.developerId);
  if (!developer) throw new Error('Choose a registered developer for this game.');

  const repoName = `${input.repoOwner}/${input.repoName}`.toLowerCase();
  if (config.games.some((game) => game.jamId === jam.id && `${game.repoOwner}/${game.repoName}`.toLowerCase() === repoName)) {
    throw new Error('This repository already has a game in the jam.');
  }
  const slug = slugify(input.title);
  const existing = new Set(config.games.map((game) => game.id));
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
