import type { AppBootstrapData, AuthSession, DownloadProgress, GameProject, GameStatus, GameVote, InstallState, JamConfigDocument, VoteCategory } from '@shared/types/domain';
import { isNewerVersion } from '@shared/utils/semver';

export const gameStatuses: Record<GameStatus, string> = {
  concept: 'Concept', 'in-progress': 'In progress', playable: 'Playable', submitted: 'Submitted', released: 'Released',
};

export const installStatuses: Record<InstallState, string> = {
  'not-installed': 'Not installed', downloading: 'Downloading', verifying: 'Verifying', extracting: 'Extracting',
  installed: 'Installed', 'update-available': 'Update available', running: 'Running', error: 'Needs attention',
};

export function messageFromError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}

export function isActiveDownload(progress: DownloadProgress) {
  return ['queued', 'downloading', 'verifying', 'extracting'].includes(progress.phase);
}

export function installState(data: AppBootstrapData, game: GameProject): InstallState {
  if (data.runningGames.some((session) => session.gameId === game.id)) return 'running';
  const transfer = data.activeDownloads.find((item) => item.gameId === game.id);
  if (transfer && isActiveDownload(transfer)) {
    if (transfer.phase === 'verifying' || transfer.phase === 'extracting') return transfer.phase;
    return 'downloading';
  }
  const installed = data.installedGames[game.id];
  if (!installed) return 'not-installed';
  if (game.latestRelease?.buildAsset && isNewerVersion(game.latestRelease.version, installed.version)) return 'update-available';
  return 'installed';
}

export function findDeveloper(config: JamConfigDocument, game: GameProject) {
  return config.jams.find((jam) => jam.id === game.jamId)?.developers.find((developer) => developer.id === game.developerId)
    ?? config.developers.find((developer) => developer.id === game.developerId);
}

export function dateLabel(timestamp?: string, withTime = false) {
  if (!timestamp || !Number.isFinite(Date.parse(timestamp))) return '—';
  return new Intl.DateTimeFormat(undefined, withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(timestamp));
}

export function listInput(value: string) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function versionLabel(version: string) {
  return /^v/i.test(version) ? version : 'v' + version;
}

export const voteCategories = [
  { key: 'overall', label: 'Overall', award: 'Overall Winner' },
  { key: 'theme', label: 'Theme Fit', award: 'Best Theme Fit' },
  { key: 'fun', label: 'Fun', award: 'Most Fun' },
  { key: 'art', label: 'Art & Vibe', award: 'Best Art & Vibe' },
] as const;

export function voterIdFor(auth: AuthSession) {
  return auth.user ? 'gh-' + auth.user.login.toLowerCase() : 'local-player';
}

export function voterNameFor(auth: AuthSession) {
  return auth.user ? (auth.user.name || auth.user.login) : 'Local Player';
}

export function rankGames(games: GameProject[], votes: GameVote[], category: VoteCategory) {
  return games.flatMap((game) => {
    const scores = votes.filter((vote) => vote.jamId === game.jamId && vote.gameId === game.id);
    if (!scores.length) return [];
    const average = scores.reduce((sum, vote) => sum + vote.scores[category], 0) / scores.length;
    return [{ game, average, count: scores.length }];
  }).sort((a, b) => b.average - a.average || b.count - a.count || a.game.title.localeCompare(b.game.title));
}

export function leadingGames(games: GameProject[], votes: GameVote[], category: VoteCategory) {
  const ranked = rankGames(games, votes, category);
  return ranked.filter((entry) => entry.average === ranked[0].average && entry.count === ranked[0].count);
}
