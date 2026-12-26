import type { AppBootstrapData, DownloadProgress, GameProject, GameStatus, InstallState, JamConfigDocument } from '@shared/types/domain';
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
