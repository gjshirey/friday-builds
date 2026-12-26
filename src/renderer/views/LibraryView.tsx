import { useState } from 'react';
import { ArrowDownToLine, ChevronDown, ExternalLink, FolderGit2, FolderOpen, Gamepad2, Package, Play, Search, Trash2 } from 'lucide-react';
import type { GameProject } from '@shared/types/domain';
import { formatBytes } from '@shared/utils/semver';
import { ArtworkVisual } from '../components/ArtworkVisual';
import { BuildStatus, GameAction, GameCard, TransferProgress } from '../components/Games';
import { Button, EmptyState, ErrorBanner, Modal, PageHeading, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { dateLabel, findDeveloper, installState, versionLabel } from '../state/presentation';

const filters = ['All', 'Installed', 'Available', 'Updates'] as const;
type Filter = typeof filters[number];

function GameDetails({ game, close, openWorkspace }: { game: GameProject; close: () => void; openWorkspace: () => void }) {
  const { data, actions, pending, installErrors } = useSnapshot();
  const [confirm, setConfirm] = useState(false);
  const jam = data.config.jams.find((item) => item.id === game.jamId);
  const developer = findDeveloper(data.config, game);
  const installed = data.installedGames[game.id];
  const release = game.latestRelease;
  const transfer = data.activeDownloads.find((item) => item.gameId === game.id);
  const state = installState(data, game);
  const uninstalling = pending.has('uninstall:' + game.id);
  return <Modal title={game.title} onClose={close} drawer>
    <div className="detail-cover"><ArtworkVisual source={game.coverArtwork} seed={game.id} /></div>
    <div className="detail-summary">
      <div className="inline-list"><BuildStatus game={game} />{jam && <StatusPill>{jam.title}</StatusPill>}</div>
      <p className="detail-byline">{[developer?.displayName ?? game.repoOwner, game.engine].filter(Boolean).join(' · ')}</p>
      {game.tagline && <p className="detail-tagline">{game.tagline}</p>}
      {game.description && <p className="description-text">{game.description}</p>}
    </div>
    <div className="detail-section">
      <h3><Package size={17} /> Local build</h3>
      {installed && <dl className="detail-facts">
        <div><dt>Installed version</dt><dd>{versionLabel(installed.version)}</dd></div>
        <div><dt>On disk</dt><dd>{formatBytes(installed.sizeBytes)}</dd></div>
        <div><dt>Last played</dt><dd>{dateLabel(installed.lastPlayedAt)}</dd></div>
      </dl>}
      {installErrors[game.id] && <ErrorBanner action={<Button variant="ghost" size="small" onClick={() => actions.clearInstallError(game.id)}>Dismiss</Button>}>{installErrors[game.id]}</ErrorBanner>}
      {transfer && <TransferProgress progress={transfer} />}
      {!installed && !release?.buildAsset && <p className="muted">A Windows ZIP is required before this game can be installed.</p>}
      <div className="button-row">
        {!transfer && <GameAction game={game} />}
        {state === 'update-available' && !transfer && <Button variant="play" busy={pending.has('launch:' + game.id)} disabled={pending.has('install:' + game.id)} onClick={() => void actions.launch(game.id)}><Play /> Play {versionLabel(installed!.version)}</Button>}
        {installed && <Button busy={pending.has('install-folder:' + game.id)} onClick={() => void actions.openInstallFolder(game.id)}><FolderOpen /> Open install folder</Button>}
        <Button variant="ghost" onClick={openWorkspace}><FolderGit2 /> Workspace</Button>
      </div>
      {installed && state !== 'running' && !transfer && !pending.has('install:' + game.id) && (
        confirm ? <div className="confirmation">
          <p>Remove the local files for {game.title}? You can reinstall from the library.</p>
          <div className="button-row">
            <Button disabled={uninstalling} onClick={() => setConfirm(false)}>Keep installed</Button>
            <Button variant="danger" busy={uninstalling} onClick={async () => { if (await actions.uninstall(game.id)) setConfirm(false); }}><Trash2 /> Uninstall</Button>
          </div>
        </div> : <Button variant="ghost" className="text-danger" size="small" onClick={() => setConfirm(true)}><Trash2 /> Uninstall</Button>
      )}
    </div>
    <div className="detail-section">
      <h3><ArrowDownToLine size={17} /> Latest release</h3>
      {release ? <>
        <div className="release-summary">
          <span className="version-label">{versionLabel(release.version)}</span>
          {release.prerelease && <StatusPill tone="amber">Prerelease</StatusPill>}
          <span>{dateLabel(release.publishedAt)}</span>
          {release.buildAsset && <span>{formatBytes(release.buildAsset.size)}</span>}
        </div>
        {release.name && <h4>{release.name}</h4>}
        <p className="release-notes">{release.body || 'No release notes provided.'}</p>
        {release.htmlUrl && <Button size="small" variant="ghost" onClick={() => void actions.openExternal(release.htmlUrl)}><ExternalLink /> View GitHub release</Button>}
      </> : <p className="muted">No releases have been published.</p>}
    </div>
  </Modal>;
}

export function LibraryView({ gameId, jamId, openWorkspace }: { gameId?: string; jamId?: string; openWorkspace: (id: string) => void }) {
  const { data } = useSnapshot();
  const [selection, setSelection] = useState(gameId);
  const [jamFilter, setJamFilter] = useState(jamId ?? 'all');
  const [filter, setFilter] = useState<Filter>('All');
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const game = data.config.games.find((item) => item.id === selection);
  const matching = data.config.games.filter((item) => {
    const developer = findDeveloper(data.config, item);
    const searchable = [item.title, item.tagline, item.engine, item.repoName, developer?.displayName, developer?.githubUsername, ...item.tags].join(' ').toLocaleLowerCase();
    return (jamFilter === 'all' || jamFilter === item.jamId) && searchable.includes(query);
  });
  const installed = matching.filter((item) => data.installedGames[item.id]);
  const available = matching.filter((item) => item.latestRelease?.buildAsset && !data.installedGames[item.id]);
  const updates = matching.filter((item) => installState(data, item) === 'update-available');
  const entries = { All: matching, Installed: installed, Available: available, Updates: updates };
  return <>
    <PageHeading title="Game Library" description="Every game from your active and archived jams." />
    <section className="library">
      <div className="library-controls">
        <label className="search-input"><Search size={17} /><input type="search" placeholder="Search games…" aria-label="Search games" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label className="filter-select"><span className="sr-only">Filter by jam</span>
          <select value={jamFilter} onChange={(event) => setJamFilter(event.target.value)}>
            <option value="all">All jams</option>
            {data.config.jams.map((jam) => <option key={jam.id} value={jam.id}>{jam.title}</option>)}
          </select><ChevronDown size={16} aria-hidden="true" />
        </label>
      </div>
      <div className="filter-tabs" role="group" aria-label="Filter by install status">{filters.map((item) => <button
        type="button" key={item} aria-pressed={item === filter} className={item === filter ? 'active' : undefined} onClick={() => setFilter(item)}
      >{item} <span>{entries[item].length}</span></button>)}</div>
      {entries[filter].length > 0 ? <div className="game-grid library-cards">{entries[filter].map((item) => <GameCard key={item.id} game={item} library open={() => setSelection(item.id)} />)}</div>
        : <EmptyState icon={<Gamepad2 />} title={data.config.games.length ? 'No matching games' : 'Your library is empty'} action={
          (query || jamFilter !== 'all' || filter !== 'All') && <Button onClick={() => { setSearch(''); setJamFilter('all'); setFilter('All'); }}>Clear filters</Button>
        }>{data.config.games.length ? 'Try a different search or filter.' : 'Games appear here once they are registered to a jam.'}</EmptyState>}
    </section>
    {game && <GameDetails key={game.id} game={game} close={() => setSelection(undefined)} openWorkspace={() => openWorkspace(game.id)} />}
  </>;
}
