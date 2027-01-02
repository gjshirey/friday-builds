import { useEffect, useMemo, useState } from 'react';
import { Archive, ArrowRight, ArrowUpRight, CalendarPlus, Clock3, Gamepad2, Github, Layers, Pencil, Play, Plus, Radio, Star, Trophy, Upload, Wifi } from 'lucide-react';
import type { Jam } from '@shared/types/domain';
import { getCountdownParts } from '@shared/utils/semver';
import { ArtworkVisual } from '../components/ArtworkVisual';
import { CommentBoard } from '../components/CommentBoard';
import { GameCard } from '../components/Games';
import { ArchiveWeekModal, WeekForm } from '../components/JamModals';
import { LiveLobbiesBar } from '../components/LobbyModal';
import { Button, ErrorBanner, PageHeading, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { dateLabel } from '../state/presentation';

function Countdown({ deadline }: { deadline: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const parts = getCountdownParts(deadline, now);
  if (parts.expired) return <span className="countdown-ended"><Clock3 size={15} /> Deadline passed</span>;
  const units = [['Days', parts.days], ['Hours', parts.hours], ['Min', parts.minutes], ['Sec', parts.seconds]] as const;
  return <div className="countdown" title={'Deadline: ' + dateLabel(deadline, true)} role="timer">
    <span className="countdown-label"><Clock3 size={13} /> Submissions close in</span>
    <div className="countdown-units">
      {units.map(([unit, value]) => <span key={unit}><b>{String(value).padStart(2, '0')}</b><small>{unit}</small></span>)}
    </div>
  </div>;
}

function JamHero({ jam, deploy, vote, openKits, edit, archive }: {
  jam: Jam; deploy: () => void; vote: () => void; openKits: () => void; edit: () => void; archive: () => void;
}) {
  return <section className="jam-hero" aria-label="This week's theme">
    <ArtworkVisual source={jam.bannerArtwork} seed={jam.id} className="hero-art" detail="hero" />
    <div className="hero-overlay" />
    <div className="weekly-hero-layout">
      <div className="hero-content">
        <div className="hero-kicker"><Radio size={15} /><span>This Week’s Theme</span><StatusPill tone="amber" dot>Week #{jam.number}</StatusPill></div>
        <h2>{jam.theme}</h2>
        {jam.title !== 'Week ' + jam.number && jam.title !== jam.theme && <p className="hero-theme">{jam.title}</p>}
        {jam.description && <p className="hero-description">{jam.description}</p>}
        {jam.rules.length > 0 && <details className="hero-rules">
          <summary>Week rules</summary>
          <ul className="bullet-list">{jam.rules.map((rule, index) => <li key={index}>{rule}</li>)}</ul>
        </details>}
        <div className="hero-actions">
          <Button variant="primary" onClick={deploy}><Upload /> Deploy Your Game</Button>
          <Button className="hero-secondary" onClick={openKits}><Layers /> Starter Kits</Button>
          <Button className="hero-secondary" onClick={vote}><Star /> Vote on Entries</Button>
        </div>
      </div>
      <div className="hero-week-tools">
        <Countdown deadline={jam.deadlineAt} />
        <div className="button-row">
          <Button size="small" className="hero-secondary" onClick={edit}><Pencil /> Edit Week</Button>
          <Button size="small" className="hero-secondary" onClick={archive}><Archive /> Archive Week</Button>
        </div>
      </div>
    </div>
  </section>;
}

export function DashboardView({ openGame, openLibrary, openVoting, openKits, openHostLobby, openThemeBallot, openSettings, openDeploy, localOnly, continueLocally }: {
  openGame: (id: string) => void;
  openLibrary: (jamId: string) => void;
  openVoting: (jamId: string, gameId?: string) => void;
  openKits: () => void;
  openHostLobby: (gameId?: string) => void;
  openThemeBallot: () => void;
  openSettings: () => void;
  openDeploy: (jamId: string) => void;
  localOnly: boolean;
  continueLocally: () => void;
}) {
  const { data, actions, pending } = useSnapshot();
  const [dialog, setDialog] = useState<'start' | 'edit' | 'archive'>();
  const jam = data.config.jams.find((item) => item.id === data.config.activeJamId && item.status === 'active');
  const projects = useMemo(() => data.config.games.filter((game) => game.jamId === jam?.id), [data.config.games, jam?.id]);
  const pastWeeks = useMemo(() => data.config.jams.filter((item) => item.status === 'archived' || (jam && item.number < jam.number))
    .sort((a, b) => b.number - a.number), [data.config.jams, jam]);
  const weekNumber = Math.max(0, ...data.config.jams.map((week) => week.number)) + 1;
  const connected = data.auth.authenticated && data.auth.mode === 'github';
  const close = () => setDialog(undefined);

  const { totalPlaySeconds, lastPlayed } = useMemo(() => {
    const installedList = Object.values(data.installedGames);
    let total = 0;
    let latest: { gameId: string; lastPlayedAt: string; playTimeSeconds: number } | undefined;
    for (const item of installedList) {
      total += item.playTimeSeconds;
      if (item.lastPlayedAt && (!latest || item.lastPlayedAt > latest.lastPlayedAt)) {
        latest = { gameId: item.gameId, lastPlayedAt: item.lastPlayedAt, playTimeSeconds: item.playTimeSeconds };
      }
    }
    const game = latest ? data.config.games.find((g) => g.id === latest.gameId) : undefined;
    return {
      totalPlaySeconds: total,
      lastPlayed: game && latest ? { game, playTimeSeconds: latest.playTimeSeconds } : undefined,
    };
  }, [data.installedGames, data.config.games]);
  const totalMinutes = Math.floor(totalPlaySeconds / 60);
  const lastPlayedRunning = Boolean(lastPlayed && data.runningGames.some((s) => s.gameId === lastPlayed.game.id));
  const showPulse = data.config.games.length > 0 || data.config.jams.length > 0;

  return <>
    <PageHeading title="This Week" action={data.config.games.length > 0 && <Button variant="secondary" onClick={() => openHostLobby()}><Wifi /> Host Lobby</Button>} />
    <LiveLobbiesBar onHost={openHostLobby} />
    {!connected && !localOnly && <section className="panel connect-banner" aria-label="GitHub connection">
      <span className="connect-icon"><Github size={23} /></span>
      <div className="connect-copy"><h2>Connect with GitHub</h2><p>Connect with GitHub to sync weekly themes, share builds, and vote with friends.</p></div>
      <div className="button-row">
        <Button variant="primary" onClick={openSettings}>Connect with GitHub <ArrowRight /></Button>
        <Button variant="ghost" onClick={continueLocally}>Keep Working Locally</Button>
      </div>
    </section>}
    {data.syncStatus.state === 'error' && <ErrorBanner action={<Button size="small" busy={pending.has('sync')} onClick={() => void actions.sync()}>Retry sync</Button>}>
      {data.syncStatus.error ?? 'The shared jam repo could not sync.'}
    </ErrorBanner>}
    {jam ? <JamHero jam={jam} deploy={() => openDeploy(jam.id)} vote={() => openVoting(jam.id)} openKits={openKits} edit={() => setDialog('edit')} archive={() => setDialog('archive')} />
      : <section className="jam-hero jam-hero--empty" aria-label="Start a week">
        <ArtworkVisual seed="friday-builds-week" className="hero-art" detail="hero" />
        <div className="hero-overlay" />
        <div className="hero-content">
          <div className="hero-kicker"><Radio size={15} /> This Week’s Theme</div>
          <h2>Set the theme</h2>
          <p className="hero-description">Pick a theme and deadline to open the week for game builds.</p>
          <div className="hero-actions">
            <Button variant="primary" onClick={() => setDialog('start')}><CalendarPlus /> Start Week #{weekNumber}</Button>
            <Button className="hero-secondary" onClick={openThemeBallot}><Star /> View Theme Ballot</Button>
          </div>
        </div>
      </section>}
    {showPulse && <section className="panel jam-pulse-bar" aria-label="Launcher stats and quick launch">
      <div className="jam-stats">
        <div className="jam-stat"><Trophy size={14} /><span><strong>{data.config.jams.length}</strong> {data.config.jams.length === 1 ? 'Week' : 'Weeks'}</span></div>
        <div className="jam-stat"><Gamepad2 size={14} /><span><strong>{data.config.games.length}</strong> {data.config.games.length === 1 ? 'Game' : 'Games'} shipped</span></div>
        <div className="jam-stat"><Star size={14} /><span><strong>{data.config.votes.length}</strong> {data.config.votes.length === 1 ? 'Vote' : 'Votes'} cast</span></div>
        {totalMinutes > 0 && <div className="jam-stat"><Clock3 size={14} /><span><strong>{totalMinutes >= 60 ? `${(totalMinutes / 60).toFixed(1)}h` : `${totalMinutes}m`}</strong> played</span></div>}
      </div>
      {lastPlayed && <div className="jump-back-in">
        <span className="muted">Jump back in:</span>
        <button type="button" className="text-button jump-back-title" onClick={() => openGame(lastPlayed.game.id)}>{lastPlayed.game.title}</button>
        <Button
          size="small"
          variant={lastPlayedRunning ? 'secondary' : 'play'}
          busy={pending.has('launch:' + lastPlayed.game.id)}
          disabled={lastPlayedRunning}
          onClick={() => void actions.launch(lastPlayed.game.id)}
        >
          <Play /> {lastPlayedRunning ? 'Running' : 'Play'}
        </Button>
      </div>}
    </section>}
    {jam && <section className="week-entries">
      <div className="section-heading">
        <h2>This Week’s Entries <span className="section-count">{projects.length}</span></h2>
        {projects.length > 0 && <Button size="small" variant="ghost" onClick={() => openLibrary(jam.id)}>View in Library <ArrowRight /></Button>}
      </div>
      <div className="game-grid library-cards">
        {projects.map((game) => <GameCard key={game.id} game={game} open={() => openGame(game.id)} vote={() => openVoting(game.jamId, game.id)} />)}
        <button type="button" className="deploy-card" onClick={() => openDeploy(jam.id)}>
          <span className="deploy-card-icon"><Plus size={21} /></span>
          <strong>Deploy a Game</strong>
          <small>Choose a game folder or ZIP</small>
        </button>
      </div>
    </section>}
    {jam && <CommentBoard
      jamId={jam.id}
      title={`Week #${jam.number} Comment Board`}
      placeholder={`Share progress, trash talk, or questions for "${jam.theme}"…`}
    />}
    {pastWeeks.length > 0 && <section className="jam-history">
      <div className="section-heading"><h2>Past Weeks</h2></div>
      <div className="archive-grid">{pastWeeks.map((week) => {
        const count = data.config.games.filter((game) => game.jamId === week.id).length;
        return <button key={week.id} type="button" className="archive-card" onClick={() => openLibrary(week.id)}>
          <ArtworkVisual source={week.bannerArtwork} seed={week.id} />
          <span className="archive-info"><small>Week #{week.number} · {dateLabel(week.deadlineAt)}</small><strong>{week.theme}</strong><span>{count} {count === 1 ? 'game' : 'games'}</span></span>
          <ArrowUpRight size={17} />
        </button>;
      })}</div>
    </section>}
    {dialog === 'start' && <WeekForm close={close} />}
    {dialog === 'edit' && jam && <WeekForm jam={jam} close={close} />}
    {dialog === 'archive' && jam && <ArchiveWeekModal jam={jam} close={close} />}
  </>;
}
