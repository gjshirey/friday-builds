import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, CalendarDays, Clock3, Code2, ExternalLink, Gamepad2, GitFork, Radio, Users } from 'lucide-react';
import type { Jam } from '@shared/types/domain';
import { getCountdownParts } from '@shared/utils/semver';
import { ArtworkVisual } from '../components/ArtworkVisual';
import { DeveloperAvatar } from '../components/DeveloperAvatar';
import { GameCard } from '../components/Games';
import { Button, EmptyState, ErrorBanner, Modal, PageHeading, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { dateLabel } from '../state/presentation';

function Countdown({ deadline }: { deadline: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const parts = getCountdownParts(deadline, now);
  if (parts.expired) return <span className="countdown-ended"><Clock3 size={15} /> Submissions closed</span>;
  const units = [['Days', parts.days], ['Hours', parts.hours], ['Min', parts.minutes], ['Sec', parts.seconds]] as const;
  return <div className="countdown" title={'Deadline: ' + dateLabel(deadline, true)}>
    <span className="countdown-label"><Clock3 size={13} /> Submissions close in</span>
    <div className="countdown-units">
      {units.map(([unit, value]) => <span key={unit}><b>{String(value).padStart(2, '0')}</b><small>{unit}</small></span>)}
    </div>
  </div>;
}

function JamHero({ jam, showRules }: { jam: Jam; showRules: () => void }) {
  const { actions } = useSnapshot();
  return <section className="jam-hero" aria-label="Featured jam">
    <ArtworkVisual source={jam.bannerArtwork} seed={jam.id} className="hero-art" />
    <div className="hero-overlay" />
    <div className="hero-content">
      <div className="hero-kicker"><Radio size={15} /><span>Jam {String(jam.number).padStart(2, '0')}</span><StatusPill tone="amber" dot>Live</StatusPill></div>
      <h2>{jam.title}</h2>
      <p className="hero-theme"><span>Theme</span> {jam.theme}</p>
      {jam.description && <p className="hero-description">{jam.description}</p>}
      {jam.recommendedEngines.length > 0 && <p className="hero-engines" title="Recommended engines">
        <Code2 size={15} aria-hidden="true" /> {jam.recommendedEngines.join(' · ')}
      </p>}
      <div className="hero-actions">
        <Button variant="primary" onClick={showRules}>Jam brief <ArrowRight /></Button>
        {jam.starterRepoUrl && <Button className="hero-secondary" onClick={() => void actions.openExternal(jam.starterRepoUrl!)}><GitFork /> Starter repo <ArrowUpRight /></Button>}
      </div>
    </div>
    <Countdown deadline={jam.deadlineAt} />
  </section>;
}

export function DashboardView({ openGame, openWorkspace, openJamManager, openLibrary }: {
  openGame: (id: string) => void; openWorkspace: (id: string) => void; openJamManager: () => void; openLibrary: (jamId?: string) => void;
}) {
  const { data, actions, pending } = useSnapshot();
  const [rulesOpen, setRulesOpen] = useState(false);
  const jam = data.config.jams.find((item) => item.id === data.config.activeJamId);
  const projects = data.config.games.filter((game) => game.jamId === jam?.id);
  const archived = data.config.jams.filter((item) => item.status === 'archived')
    .sort((first, second) => second.deadlineAt.localeCompare(first.deadlineAt));
  return <>
    <PageHeading title="Dashboard" description="The latest from your game jams." action={<Button variant="secondary" onClick={openJamManager}><CalendarDays /> Manage jams</Button>} />
    {data.syncStatus.state === 'error' && <ErrorBanner action={<Button size="small" busy={pending.has('sync')} onClick={() => void actions.sync()}>Retry sync</Button>}>
      {data.syncStatus.error ?? 'The jam configuration could not sync.'}
    </ErrorBanner>}
    {jam ? <JamHero jam={jam} showRules={() => setRulesOpen(true)} /> : <EmptyState icon={<Radio />} title="No active jam" action={<Button variant="primary" onClick={openJamManager}>Open Jam Manager</Button>} />}
    {jam && <div className="dashboard-grid">
      <section className="jam-games">
        <div className="section-heading">
          <div><h2>Jam games <span className="section-count">{projects.length}</span></h2><p>Projects from {jam.title}</p></div>
          <Button size="small" variant="ghost" onClick={() => openLibrary(jam.id)}>View library <ArrowRight /></Button>
        </div>
        {projects.length ? <div className="game-grid dashboard-cards">
          {projects.map((game) => <GameCard key={game.id} game={game} open={() => openGame(game.id)} workspace={() => openWorkspace(game.id)} />)}
        </div> : <EmptyState icon={<Gamepad2 />} title="No games registered" action={<Button onClick={openJamManager}>Register a game</Button>} />}
      </section>
      <aside className="panel roster">
        <div className="section-heading"><div><h2><Users size={17} /> On the roster</h2><p>{jam.developers.length} participating {jam.developers.length === 1 ? 'developer' : 'developers'}</p></div></div>
        {jam.developers.length ? <ul className="roster-list">
          {jam.developers.map((developer) => <li key={developer.id}>
            <DeveloperAvatar developer={developer} />
            <div><strong>{developer.displayName}</strong><span>{developer.role ?? '@' + developer.githubUsername}</span></div>
          </li>)}
        </ul> : <p className="muted">No developers registered.</p>}
      </aside>
    </div>}
    <section className="jam-history">
      <div className="section-heading"><div><h2>Past jams</h2><p>Browse builds from the archive.</p></div></div>
      {archived.length ? <div className="archive-grid">{archived.map((item) => {
        const count = data.config.games.filter((game) => game.jamId === item.id).length;
        return <button key={item.id} type="button" className="archive-card" onClick={() => openLibrary(item.id)}>
          <ArtworkVisual source={item.bannerArtwork} seed={item.id} />
          <span className="archive-info"><small>Jam {String(item.number).padStart(2, '0')} · {dateLabel(item.deadlineAt)}</small><strong>{item.title}</strong><span>{count} {count === 1 ? 'game' : 'games'}</span></span>
          <ArrowUpRight size={17} />
        </button>;
      })}</div> : <p className="muted">Archived jams will appear here.</p>}
    </section>
    {rulesOpen && jam && <Modal title={jam.title + ' · Jam brief'} onClose={() => setRulesOpen(false)}>
      <div className="stack">
        <div><p className="muted">Theme</p><h3>{jam.theme}</h3><p>{jam.description}</p></div>
        <div><h3>Rules</h3>{jam.rules.length ? <ul className="bullet-list">{jam.rules.map((rule, index) => <li key={index}>{rule}</li>)}</ul> : <p className="muted">No rules published.</p>}</div>
        {jam.recommendedEngines.length > 0 && <div><h3><Code2 size={17} /> Recommended engines</h3><div className="inline-list">{jam.recommendedEngines.map((engine, index) => <StatusPill key={index}>{engine}</StatusPill>)}</div></div>}
        <div><h3>Submission deadline</h3><p>{dateLabel(jam.deadlineAt, true)}</p></div>
        {jam.starterRepoUrl && <Button onClick={() => void actions.openExternal(jam.starterRepoUrl!)}><ExternalLink /> Open starter repository</Button>}
      </div>
    </Modal>}
  </>;
}
