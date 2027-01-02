import { useMemo, useState } from 'react';
import { ArrowDownToLine, Check, ExternalLink, FolderGit2, FolderOpen, Gamepad2, Package, Play, Search, Star, Trash2, Trophy, Upload, Wifi } from 'lucide-react';
import type { GameProject } from '@shared/types/domain';
import { formatBytes } from '@shared/utils/semver';
import { ArtworkVisual } from '../components/ArtworkVisual';
import { CommentBoard } from '../components/CommentBoard';
import { BuildStatus, GameAction, GameCard, TransferProgress } from '../components/Games';
import { LiveLobbiesBar } from '../components/LobbyModal';
import { Button, EmptyState, ErrorBanner, Modal, PageHeading, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { dateLabel, findDeveloper, installState, leadingGames, versionLabel } from '../state/presentation';

const filters = ['All', 'Installed', 'Updates'] as const;
type Filter = typeof filters[number];

function GameDetails({ game, close, openWorkspace, deployUpdate, rateGame, hostLobby }: {
  game: GameProject; close: () => void; openWorkspace: () => void; deployUpdate: () => void; rateGame: () => void; hostLobby: () => void;
}) {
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
      <div className="inline-list">
        <BuildStatus game={game} />
        {jam && <StatusPill>Week #{jam.number} · {jam.theme}</StatusPill>}
        {installed?.lastPlayedAt && <StatusPill tone="mint"><Check size={11} /> Played{installed.playTimeSeconds >= 60 ? ` · ${Math.floor(installed.playTimeSeconds / 60)}m` : ''}</StatusPill>}
      </div>
      {developer && <p className="detail-byline">{developer.displayName}</p>}
      {game.tagline && <p className="detail-tagline">{game.tagline}</p>}
      {game.description && <p className="description-text">{game.description}</p>}
      <div className="button-row">
        <Button onClick={hostLobby}><Wifi /> Host Lobby</Button>
        {jam && <Button onClick={rateGame}><Star /> Rate Game</Button>}
        {jam && jam.status !== 'archived' && <Button onClick={deployUpdate}><Upload /> Deploy Update</Button>}
      </div>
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
    <CommentBoard
      jamId={game.jamId}
      gameId={game.id}
      title="Comments"
      placeholder={`Leave feedback, high scores, or notes for ${game.title}…`}
      compact
    />
  </Modal>;
}

export function LibraryView({ gameId, jamId, openWorkspace, openDeploy, openVoting, openThisWeek, openHostLobby }: {
  gameId?: string;
  jamId?: string;
  openWorkspace: (id: string) => void;
  openDeploy: (jamId: string, gameId: string) => void;
  openVoting: (jamId: string, gameId: string) => void;
  openThisWeek: () => void;
  openHostLobby: (gameId?: string) => void;
}) {
  const { data } = useSnapshot();
  const [selection, setSelection] = useState(gameId);
  const [jamFilter, setJamFilter] = useState(jamId ?? 'all');
  const [filter, setFilter] = useState<Filter>('All');
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const game = data.config.games.find((item) => item.id === selection);
  const weeks = useMemo(() => [...data.config.jams].sort((a, b) => b.number - a.number), [data.config.jams]);
  const matching = useMemo(() => data.config.games.filter((item) => {
    const developer = findDeveloper(data.config, item);
    const week = weeks.find((jam) => jam.id === item.jamId);
    const searchable = [item.title, item.tagline, week?.title, week?.theme, item.engine, item.repoName, developer?.displayName, developer?.githubUsername, ...item.tags].join(' ').toLocaleLowerCase();
    return (jamFilter === 'all' || jamFilter === item.jamId) && searchable.includes(query);
  }), [data.config, weeks, jamFilter, query]);
  const installed = useMemo(() => matching.filter((item) => data.installedGames[item.id]), [matching, data.installedGames]);
  const updates = useMemo(() => matching.filter((item) => installState(data, item) === 'update-available'), [matching, data]);
  const entries = { All: matching, Installed: installed, Updates: updates };
  const ungrouped = entries[filter].filter((item) => !weeks.some((week) => week.id === item.jamId));
  const groups = weeks.filter((week) => (jamFilter === 'all' || week.id === jamFilter)
    && ((!query && filter === 'All') || entries[filter].some((item) => item.jamId === week.id)));
  return <>
    <PageHeading title="Library" description="Find game builds by week and theme." action={data.config.games.length > 0 && <Button variant="secondary" onClick={() => openHostLobby()}><Wifi /> Host Lobby</Button>} />
    <LiveLobbiesBar onHost={openHostLobby} />
    <section className="library">
      <label className="search-input"><Search size={17} /><input type="search" placeholder="Search games or themes…" aria-label="Search games or themes" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      {weeks.length > 0 && <div className="week-filters project-tabs" role="group" aria-label="Filter by week and theme">
        <button type="button" aria-pressed={jamFilter === 'all'} className={jamFilter === 'all' ? 'active' : undefined} onClick={() => setJamFilter('all')}>All Weeks</button>
        {weeks.map((week) => <button key={week.id} type="button" aria-pressed={jamFilter === week.id} className={jamFilter === week.id ? 'active' : undefined}
          onClick={() => setJamFilter(week.id)}>Week #{week.number} · {week.theme}</button>)}
      </div>}
      <div className="filter-tabs" role="group" aria-label="Filter by install status">{filters.map((item) => <button
        type="button" key={item} aria-pressed={item === filter} className={item === filter ? 'active' : undefined} onClick={() => setFilter(item)}
      >{item} <span>{entries[item].length}</span></button>)}</div>
      <div className="week-groups">
        {groups.map((week) => {
          const games = entries[filter].filter((item) => item.jamId === week.id);
          const revealed = week.status === 'archived' || Boolean(week.votingRevealed);
          const winners = revealed ? leadingGames(data.config.games.filter((item) => item.jamId === week.id), data.config.votes, 'overall') : [];
          return <section className="library-week" key={week.id}>
            <header className="section-heading library-week-heading">
              <div>
                <div className="inline-list"><h2>Week #{week.number} · {week.theme}</h2><StatusPill tone={week.status === 'active' ? 'amber' : 'neutral'} dot>
                  {{ active: 'Active', upcoming: 'Upcoming', archived: 'Archived' }[week.status]}
                </StatusPill></div>
                <p>{week.title} · {dateLabel(week.startsAt)} – {dateLabel(week.deadlineAt)}</p>
              </div>
              {winners.length > 0 && <StatusPill tone="amber"><Trophy size={13} />
                {week.status === 'archived' ? winners.length > 1 ? 'Joint winners' : 'Winner' : 'Leading'} · {winners.map(({ game: winner }) => winner.title).join(' / ')}
              </StatusPill>}
            </header>
            {games.length ? <div className="game-grid library-cards">{games.map((item) => <GameCard key={item.id} game={item} library open={() => setSelection(item.id)} />)}</div>
              : <p className="panel library-week-empty muted">No games have been deployed to this week yet.</p>}
          </section>;
        })}
        {ungrouped.length > 0 && <section className="library-week">
          <div className="section-heading"><h2>Other Games</h2></div>
          <div className="game-grid library-cards">{ungrouped.map((item) => <GameCard key={item.id} game={item} library open={() => setSelection(item.id)} />)}</div>
        </section>}
      </div>
      {groups.length === 0 && ungrouped.length === 0 && (query || jamFilter !== 'all' || filter !== 'All'
        ? <EmptyState icon={<Search />} title="No matching games" action={<Button onClick={() => { setSearch(''); setJamFilter('all'); setFilter('All'); }}>Clear filters</Button>} />
        : <EmptyState icon={<Gamepad2 />} title="Your Library is empty" action={<Button onClick={openThisWeek}>Go to This Week</Button>}>
          Start a week and publish a build to add your first game.
        </EmptyState>)}
    </section>
    {game && <GameDetails key={game.id} game={game} close={() => setSelection(undefined)} openWorkspace={() => openWorkspace(game.id)}
      deployUpdate={() => openDeploy(game.jamId, game.id)} rateGame={() => openVoting(game.jamId, game.id)}
      hostLobby={() => { setSelection(undefined); openHostLobby(game.id); }} />}
  </>;
}
