import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, ArrowUp, CalendarPlus, Check, Copy, Crown, Dices, Eye, EyeOff, Lightbulb, MessageSquareQuote, Pencil, Plus, Star, Trash2, Trophy } from 'lucide-react';
import type { GameProject, GameVote, Jam, ThemeNomination, VoteCategory } from '@shared/types/domain';
import { ArtworkVisual } from '../components/ArtworkVisual';
import { ConfettiBurst } from '../components/ConfettiBurst';
import { ArchiveWeekModal, WeekForm } from '../components/JamModals';
import { Button, EmptyState, Field, PageHeading, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { findDeveloper, leadingGames, voteCategories, voterIdFor, voterNameFor } from '../state/presentation';
import { playSfx } from '../utils/sfx';
import { rollRandomTheme } from '../utils/themeIdeas';

const starValues = [1, 2, 3, 4, 5];
const emptyScores = { overall: 0, theme: 0, fun: 0, art: 0 };

function formatDiscordRecap(jam: Jam, games: GameProject[], votes: GameVote[]) {
  const lines = [
    `## 🏆 Friday Builds — Week #${jam.number}: ${jam.theme}`,
    `Entries: **${games.length}** · Ballots cast: **${votes.length}**`,
    '',
  ];
  for (const { key, award } of voteCategories) {
    const leaders = leadingGames(games, votes, key);
    if (leaders.length) {
      lines.push(`- **${award}:** ${leaders.map(({ game }) => game.title).join(' / ')} (${leaders[0].average.toFixed(1)}/5)`);
    }
  }
  const notes = votes.filter((v) => v.comment?.trim());
  if (notes.length) {
    lines.push('', '### 💬 Highlights');
    for (const note of notes.slice(0, 6)) {
      const title = games.find((g) => g.id === note.gameId)?.title ?? note.gameId;
      lines.push(`- **${title}** — *"${note.comment!.trim()}"* (— ${note.voterName})`);
    }
  }
  return lines.join('\n');
}

function Standings({ jam, games, votes, revealed, onRevealed }: {
  jam: Jam; games: GameProject[]; votes: GameVote[]; revealed: boolean; onRevealed: () => void;
}) {
  const { actions, pending, notify } = useSnapshot();
  const overallLeaders = useMemo(() => revealed ? leadingGames(games, votes, 'overall') : [], [revealed, games, votes]);
  const highlights = useMemo(() => votes.filter((v) => v.comment?.trim()).slice(0, 6), [votes]);

  if (!revealed) {
    return <section className="panel blind-banner">
      <div className="blind-copy">
        <EyeOff size={18} />
        <div>
          <strong>Blind Voting Active</strong>
          <p className="muted">{votes.length} {votes.length === 1 ? 'ballot' : 'ballots'} cast so far. Other players’ scores stay hidden until you reveal winners or archive the week.</p>
        </div>
      </div>
      <Button variant="primary" size="small" busy={pending.has('reveal:' + jam.id)} onClick={async () => {
        if (await actions.revealJamResults(jam.id)) onRevealed();
      }}>
        <Eye /> Reveal Winners
      </Button>
    </section>;
  }
  if (!votes.length) return null;
  async function copyRecap() {
    const markdown = formatDiscordRecap(jam, games, votes);
    try {
      await navigator.clipboard.writeText(markdown);
      notify('Discord recap copied to clipboard!');
    } catch {
      notify('Could not access clipboard.', 'error');
    }
  }
  return <section className="panel standings">
    <div className="section-heading">
      <div><h2><Trophy size={18} /> Category Standings</h2><p>{votes.length} {votes.length === 1 ? 'ballot' : 'ballots'} revealed</p></div>
      <Button size="small" variant="secondary" onClick={() => void copyRecap()}><Copy /> Copy Recap for Discord</Button>
    </div>
    {overallLeaders.length > 0 && <div className="champion-spotlight">
      <span className="champion-badge"><Crown size={18} /></span>
      <div>
        <small>{overallLeaders.length > 1 ? 'Co-Champions · Week #' + jam.number : 'Week #' + jam.number + ' Champion'}</small>
        <strong>{overallLeaders.map(({ game }) => game.title).join(' & ')}</strong>
      </div>
      <StatusPill tone="amber"><Star size={12} fill="currentColor" /> {overallLeaders[0].average.toFixed(1)} / 5</StatusPill>
    </div>}
    <div className="standings-grid">{voteCategories.map(({ key, award }) => {
      const leaders = leadingGames(games, votes, key);
      if (!leaders.length) return null;
      return <div key={key} className="standing">
        <small>{award}</small>
        <strong>{leaders.map(({ game }) => game.title).join(' / ')}</strong>
        <span><Star size={13} fill="currentColor" /> {leaders[0].average.toFixed(1)} / 5{leaders.length > 1 ? ' · Tie' : ''}</span>
      </div>;
    })}</div>
    {highlights.length > 0 && <div className="voter-highlights">
      <h3><MessageSquareQuote size={15} /> Voter Highlights</h3>
      <ul>
        {highlights.map((note) => {
          const title = games.find((g) => g.id === note.gameId)?.title ?? note.gameId;
          return <li key={note.voterId + ':' + note.gameId}>
            <strong>{title}</strong>
            <span>“{note.comment!.trim()}”</span>
            <small>— {note.voterName}</small>
          </li>;
        })}
      </ul>
    </div>}
  </section>;
}

function RatingCard({ game, voterId, selected, revealed }: { game: GameProject; voterId: string; selected: boolean; revealed: boolean }) {
  const { data, actions, pending } = useSnapshot();
  const votes = data.config.votes.filter((vote) => vote.jamId === game.jamId && vote.gameId === game.id);
  const saved = votes.find((vote) => vote.voterId === voterId);
  const installed = data.installedGames[game.id];
  const playedMins = installed ? Math.floor(installed.playTimeSeconds / 60) : 0;
  const hasPlayed = Boolean(installed?.lastPlayedAt);
  const [draft, setDraft] = useState<Partial<GameVote['scores']>>({});
  const [noteDraft, setNoteDraft] = useState<string>();
  const [showNote, setShowNote] = useState(Boolean(saved?.comment));
  const formId = useId();
  const card = useRef<HTMLElement>(null);
  const developer = findDeveloper(data.config, game);
  const scores = { ...(saved?.scores ?? emptyScores), ...draft };
  const note = noteDraft ?? saved?.comment ?? '';
  const busy = pending.has('vote:' + game.id);
  const complete = Object.values(scores).every((value) => value >= 1);
  const average = revealed && votes.length ? votes.reduce((sum, vote) => sum + vote.scores.overall, 0) / votes.length : undefined;

  useEffect(() => {
    if (selected) card.current?.focus();
  }, [selected]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (complete && await actions.castGameVote({ jamId: game.jamId, gameId: game.id, scores, comment: note.trim() || undefined })) {
      setDraft({});
      setNoteDraft(undefined);
    }
  }

  function rate(category: VoteCategory, value: number) {
    setDraft((previous) => ({ ...previous, [category]: value }));
  }

  return <article className="panel rating-card" ref={card} tabIndex={-1} aria-label={'Rate ' + game.title}>
    <header className="rating-header">
      <div className="rating-art"><ArtworkVisual source={game.coverArtwork} seed={game.id} /></div>
      <div>
        <div className="inline-list">
          <h3>{game.title}</h3>
          {hasPlayed && <StatusPill tone="mint"><Check size={11} /> Played{playedMins > 0 ? ` · ${playedMins}m` : ''}</StatusPill>}
        </div>
        {developer && <p className="muted">{developer.displayName}</p>}
        {average !== undefined
          ? <p className="rating-average"><Star size={13} fill="currentColor" /> {average.toFixed(1)} average · {votes.length} {votes.length === 1 ? 'vote' : 'votes'}</p>
          : !revealed && votes.length > 0 && <p className="muted">{votes.length} {votes.length === 1 ? 'ballot' : 'ballots'} cast (hidden)</p>}
      </div>
    </header>
    <form className="stack" onSubmit={submit}>
      <div className="ratings-grid">{voteCategories.map(({ key, label }) => <fieldset key={key} className="star-field" disabled={busy}>
        <legend>{label}</legend>
        <div className="star-row">{starValues.map((value) => <label key={value} className={value <= scores[key] ? 'star-filled' : undefined}>
          <input type="radio" className="sr-only" name={formId + key} value={value} checked={scores[key] === value}
            aria-label={value + (value === 1 ? ' star' : ' stars')} onChange={() => rate(key, value)} />
          <Star size={21} aria-hidden="true" />
        </label>)}</div>
      </fieldset>)}</div>
      {showNote ? <Field label="Note or praise" hint="Optional."><textarea rows={2} maxLength={1000} disabled={busy} value={note} onChange={(event) => setNoteDraft(event.target.value)} /></Field>
        : <Button variant="ghost" size="small" onClick={() => setShowNote(true)}><Plus /> Add a note</Button>}
      <div className="button-row split rating-submit">
        {saved ? <StatusPill tone="mint"><Check size={13} /> Your vote · {saved.scores.overall}/5 overall</StatusPill> : <span className="muted">Rate all four categories</span>}
        <Button type="submit" variant="primary" size="small" busy={busy} disabled={!complete}>Save Vote</Button>
      </div>
    </form>
  </article>;
}

function ThemeBallot({ voterId, voterName, startWeek }: { voterId: string; voterName: string; startWeek: (theme: ThemeNomination) => void }) {
  const { data, actions, pending } = useSnapshot();
  const [title, setTitle] = useState('');
  const [pitch, setPitch] = useState('');
  const ranked = useMemo(() => [...data.config.themeNominations].sort((a, b) => b.voterIds.length - a.voterIds.length
    || a.createdAt.localeCompare(b.createdAt) || a.title.localeCompare(b.title)), [data.config.themeNominations]);
  const top = ranked[0];
  const suggesting = pending.has('suggest-theme');

  function rollIdea() {
    const idea = rollRandomTheme(title);
    setTitle(idea.title);
    setPitch(idea.pitch);
    playSfx('roll');
  }

  async function suggest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await actions.suggestTheme({ title: title.trim(), pitch: pitch.trim() })) {
      setTitle('');
      setPitch('');
    }
  }

  return <div className="ballot-layout">
    <section className="panel theme-pitch">
      <div className="section-heading">
        <h2><Lightbulb size={19} /> Pitch a Theme</h2>
        <Button size="small" variant="ghost" disabled={suggesting} onClick={rollIdea} title="Roll a random jam theme"><Dices /> Roll Idea</Button>
      </div>
      <form className="stack" onSubmit={suggest}>
        <Field label="Title"><input required minLength={2} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
        <Field label="Pitch" hint="Optional."><textarea rows={3} maxLength={400} value={pitch} onChange={(event) => setPitch(event.target.value)} /></Field>
        <Button type="submit" variant="primary" busy={suggesting} disabled={title.trim().length < 2}><Plus /> Pitch Theme</Button>
      </form>
    </section>
    <section className="theme-rankings">
      <div className="section-heading">
        <h2>Proposed Themes</h2>
        {top?.voterIds.length > 0 && <Button size="small" onClick={() => startWeek(top)}><CalendarPlus /> Start Next Week with Top Theme</Button>}
      </div>
      {ranked.length ? <ol className="theme-list">{ranked.map((theme) => {
        const voted = theme.voterIds.includes(voterId);
        const busy = pending.has('theme-vote:' + theme.id);
        return <li key={theme.id} className="panel theme-row">
          <div>
            <h3>{theme.title}</h3>
            {theme.pitch && <p className="muted">{theme.pitch}</p>}
          </div>
          <div className="button-row">
            <Button size="small" variant={voted ? 'play' : 'secondary'} aria-pressed={voted}
              aria-label={(voted ? 'Remove upvote for ' : 'Upvote ') + theme.title + ', ' + theme.voterIds.length + ' votes'}
              busy={busy} onClick={() => void actions.toggleThemeVote(theme.id)}>
              {voted ? <Check /> : <ArrowUp />} {voted ? 'Voted' : 'Upvote'} <span className="mono">{theme.voterIds.length}</span>
            </Button>
            <Button size="small" variant="ghost" onClick={() => startWeek(theme)}>Use Theme</Button>
            {(theme.proposedBy === voterName || theme.proposedBy === voterId) && <Button variant="ghost" size="icon" aria-label={'Remove theme ' + theme.title}
              disabled={busy} onClick={() => void actions.removeThemeNomination(theme.id)}><Trash2 /></Button>}
          </div>
        </li>;
      })}</ol> : <EmptyState icon={<Lightbulb />} title="No themes proposed yet">Pitch an idea for next week.</EmptyState>}
    </section>
  </div>;
}

export function VotingView({ initialWeek, gameId, themeBallot, onWeekStarted }: {
  initialWeek?: string;
  gameId?: string;
  themeBallot?: boolean;
  onWeekStarted: () => void;
}) {
  const { data } = useSnapshot();
  const [tab, setTab] = useState<'games' | 'themes'>(themeBallot ? 'themes' : 'games');
  const [weekId, setWeekId] = useState(initialWeek);
  const [celebrating, setCelebrating] = useState(false);
  const [dialog, setDialog] = useState<{ type: 'create'; theme?: ThemeNomination } | { type: 'edit' | 'archive'; jam: Jam }>();
  const weeks = useMemo(() => [...data.config.jams].sort((a, b) => b.number - a.number), [data.config.jams]);
  const jam = weeks.find((item) => item.id === (weekId ?? data.config.activeJamId)) ?? weeks[0];
  const projects = useMemo(() => data.config.games.filter((game) => game.jamId === jam?.id), [data.config.games, jam?.id]);
  const votes = useMemo(() => data.config.votes.filter((vote) => vote.jamId === jam?.id), [data.config.votes, jam?.id]);
  const voter = voterIdFor(data.auth);
  const voterName = voterNameFor(data.auth);
  const close = () => setDialog(undefined);

  return <>
    {celebrating && <ConfettiBurst onDone={() => setCelebrating(false)} />}
    <PageHeading title="Voting" />
    <div className="filter-tabs voting-tabs" role="group" aria-label="Ballot type">
      <button type="button" aria-pressed={tab === 'games'} className={tab === 'games' ? 'active' : undefined} onClick={() => setTab('games')}>Game Voting</button>
      <button type="button" aria-pressed={tab === 'themes'} className={tab === 'themes' ? 'active' : undefined} onClick={() => setTab('themes')}>Next Week’s Theme</button>
    </div>
    {tab === 'games' ? <div className="stack">
      {jam ? <>
        <div className="voting-controls">
          <Field label="Week">
            <select value={jam.id} onChange={(event) => setWeekId(event.target.value)}>
              {weeks.map((week) => <option key={week.id} value={week.id}>Week #{week.number} · {week.theme}</option>)}
            </select>
          </Field>
          {jam.status !== 'archived' && <div className="button-row">
            <Button size="small" onClick={() => setDialog({ type: 'edit', jam })}><Pencil /> Edit Week</Button>
            <Button size="small" onClick={() => setDialog({ type: 'archive', jam })}><Archive /> Archive Week</Button>
          </div>}
        </div>
        <Standings jam={jam} games={projects} votes={votes} revealed={jam.status === 'archived' || Boolean(jam.votingRevealed)} onRevealed={() => setCelebrating(true)} />
        {projects.length ? <div className="ratings-list">{projects.map((game) => <RatingCard key={voter + ':' + game.id} game={game} voterId={voter} selected={game.id === gameId} revealed={jam.status === 'archived' || Boolean(jam.votingRevealed)} />)}</div>
          : <EmptyState icon={<Star />} title="No games to rate yet">Entries appear here as builds are published.</EmptyState>}
      </> : <EmptyState icon={<Star />} title="No weeks to vote on" action={<Button variant="primary" onClick={() => setDialog({ type: 'create' })}><CalendarPlus /> Start Week #1</Button>} />}
    </div> : <ThemeBallot voterId={voter} voterName={voterName} startWeek={(theme) => setDialog({ type: 'create', theme })} />}
    {dialog?.type === 'create' && <WeekForm theme={dialog.theme} close={close} onCreated={onWeekStarted} />}
    {dialog?.type === 'edit' && <WeekForm jam={dialog.jam} close={close} />}
    {dialog?.type === 'archive' && <ArchiveWeekModal jam={dialog.jam} close={close} />}
  </>;
}
