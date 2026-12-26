import { ArrowDownToLine, ArrowUpRight, FolderGit2, Play, Square, X } from 'lucide-react';
import type { DownloadProgress, GameProject, InstallState } from '@shared/types/domain';
import { formatBytes } from '@shared/utils/semver';
import { useSnapshot } from '../state/AppContext';
import { findDeveloper, installState, installStatuses, versionLabel } from '../state/presentation';
import { ArtworkVisual } from './ArtworkVisual';
import { Button, ProgressBar, StatusPill } from './ui';

const tones: Partial<Record<InstallState, 'mint' | 'amber' | 'error'>> = {
  installed: 'mint', running: 'mint', 'update-available': 'amber', downloading: 'amber',
  verifying: 'amber', extracting: 'amber', error: 'error',
};

export function BuildStatus({ game }: { game: GameProject }) {
  const { data, installErrors } = useSnapshot();
  const state = installErrors[game.id] ? 'error' : installState(data, game);
  return <StatusPill tone={tones[state]} dot>{state === 'not-installed' && !game.latestRelease?.buildAsset ? 'No Windows build' : installStatuses[state]}</StatusPill>;
}

export function GameAction({ game, compact = false }: { game: GameProject; compact?: boolean }) {
  const { data, actions, pending, installErrors } = useSnapshot();
  const state = installState(data, game);
  const id = game.id;
  const active = ['downloading', 'verifying', 'extracting'].includes(state);
  const size = compact ? 'small' : 'regular';
  if (state === 'running') return <Button size={size} busy={pending.has('stop:' + id)} onClick={() => void actions.stop(id)}><Square /> Stop</Button>;
  if (active) return <Button size={size} variant="secondary" busy={pending.has('cancel:' + id)} onClick={() => void actions.cancel(id)}><X /> Cancel</Button>;
  if (state === 'installed' && !pending.has('install:' + id)) {
    return <Button size={size} variant="play" busy={pending.has('launch:' + id)} onClick={() => void actions.launch(id)}><Play /> Play</Button>;
  }
  if (!game.latestRelease?.buildAsset && !pending.has('install:' + id)) return null;
  const label = pending.has('install:' + id) ? 'Preparing' : installErrors[id] ? 'Retry install' : state === 'update-available' ? 'Update' : 'Install';
  return <Button
    size={size}
    variant="primary"
    busy={pending.has('install:' + id)}
    disabled={pending.has('uninstall:' + id)}
    onClick={() => void actions.install(id, game.latestRelease?.tagName)}
  ><ArrowDownToLine /> {label}</Button>;
}

export function TransferProgress({ progress, compact = false, showCancel = true }: { progress: DownloadProgress; compact?: boolean; showCancel?: boolean }) {
  const { actions, pending } = useSnapshot();
  const phase = {
    queued: 'Queued', downloading: 'Downloading', verifying: 'Verifying files', extracting: 'Extracting build',
    completed: 'Complete', failed: 'Failed', cancelled: 'Cancelled',
  }[progress.phase];
  const percent = Math.round(Number.isFinite(progress.percent) ? Math.max(0, Math.min(100, progress.percent)) : 0);
  const showSpeed = progress.phase === 'downloading' && progress.speedBytesPerSec > 0;
  return <div className={'transfer ' + (compact ? 'transfer--compact' : '')}>
    <div className="transfer-top">
      <span>{phase}{!compact && ' · ' + versionLabel(progress.version)}</span>
      <span className="mono">{percent}%</span>
      {showCancel && <Button size="icon" variant="ghost" aria-label="Cancel download" busy={pending.has('cancel:' + progress.gameId)} onClick={() => void actions.cancel(progress.gameId)}><X /></Button>}
    </div>
    <ProgressBar value={percent} label={phase} />
    {(showSpeed || !compact) && <div className="transfer-meta"><span>{formatBytes(progress.bytesReceived)} / {formatBytes(progress.totalBytes)}</span>{showSpeed && <span>{formatBytes(progress.speedBytesPerSec)}/s</span>}</div>}
  </div>;
}

export function GameCard({
  game, open, workspace, library = false,
}: { game: GameProject; open: () => void; workspace?: () => void; library?: boolean }) {
  const { data } = useSnapshot();
  const developer = findDeveloper(data.config, game);
  const jam = data.config.jams.find((item) => item.id === game.jamId);
  const version = game.latestRelease?.version ?? data.installedGames[game.id]?.version;
  return <article className="game-card">
    <button type="button" className="game-cover" onClick={open} aria-label={'View ' + game.title + ' in Game Library'}>
      <ArtworkVisual source={game.coverArtwork} seed={game.id} />
      <span className="cover-arrow"><ArrowUpRight size={17} /></span>
    </button>
    <div className="game-card-body">
      <div className="game-card-heading">
        <h3><button type="button" className="text-button" onClick={open}>{game.title}</button></h3>
        {version && <span className="version-label">{versionLabel(version)}</span>}
      </div>
      <p className="game-byline">{developer?.displayName ?? game.repoOwner}{game.engine && ' · ' + game.engine}</p>
      {!library && game.tagline && <p className="game-tagline">{game.tagline}</p>}
      <div className="game-card-meta">
        <BuildStatus game={game} />
        {library && jam && <span className="game-jam" title={jam.title}>{jam.title}</span>}
      </div>
      {!library && <div className="game-card-actions">
        <GameAction game={game} compact />
        {workspace && <Button size="small" variant="ghost" onClick={workspace}><FolderGit2 /> Workspace</Button>}
      </div>}
    </div>
  </article>;
}
