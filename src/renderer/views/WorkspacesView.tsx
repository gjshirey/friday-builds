import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowUpRight, BookOpen, ExternalLink, FolderGit2, FolderOpen, GitCommitHorizontal,
  Image, LibraryBig, Pencil, RefreshCw, Tag, Upload,
} from 'lucide-react';
import type { GameProject, GameStatus } from '@shared/types/domain';
import { ArtworkVisual } from '../components/ArtworkVisual';
import { Button, EmptyState, ErrorBanner, Field, Modal, PageHeading, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { dateLabel, findDeveloper, gameStatuses, listInput, versionLabel } from '../state/presentation';

function EditGame({ game, close }: { game: GameProject; close: () => void }) {
  const { actions, pending } = useSnapshot();
  const [description, setDescription] = useState(game.description);
  const [screenshots, setScreenshots] = useState(game.screenshots.join('\n'));
  const [error, setError] = useState('');
  const saving = pending.has('edit:' + game.id);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const urls = listInput(screenshots);
    if (urls.some((url) => !/^(https:\/\/[^ ]+|data:image\/[^ ]+)$/i.test(url))) {
      setError('Enter one HTTPS or image data URL per line.');
      return;
    }
    setError('');
    const updated = await actions.updateGame({ gameId: game.id, description: description.trim(), screenshots: urls });
    if (updated) close();
  }
  return <Modal title="Edit workspace details" onClose={close} closeDisabled={saving}>
    <form className="stack" onSubmit={submit}>
      <Field label="Description"><textarea rows={5} maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
      <Field label="Screenshot URLs" hint="Use one image URL per line."><textarea rows={4} value={screenshots} onChange={(event) => setScreenshots(event.target.value)} /></Field>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div className="button-row end"><Button onClick={close} disabled={saving}>Cancel</Button><Button variant="primary" type="submit" busy={saving}>Save details</Button></div>
    </form>
  </Modal>;
}

function Devlogs({ game }: { game: GameProject }) {
  const { data, actions, pending } = useSnapshot();
  const jam = data.config.jams.find((item) => item.id === game.jamId);
  const authors = jam?.developers.length ? jam.developers : data.config.developers;
  const defaultAuthor = authors.find((author) => author.githubUsername.toLowerCase() === data.auth.user?.login.toLowerCase())
    ?? authors.find((author) => author.id === game.developerId) ?? authors[0];
  const [author, setAuthor] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState('');
  const [composing, setComposing] = useState(false);
  const authorId = authors.some((item) => item.id === author) ? author : defaultAuthor?.id ?? '';
  async function post(event: FormEvent) {
    event.preventDefault();
    if (!authorId || title.trim().length < 2 || body.trim().length < 2) return;
    const result = await actions.addDevlog({
      gameId: game.id, authorId, title: title.trim(), body: body.trim(),
      tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    });
    if (result) {
      setTitle('');
      setBody('');
      setTags('');
      setComposing(false);
    }
  }
  return <section className="panel workspace-panel">
    <div className="section-heading">
      <h2><BookOpen size={18} /> Devlogs</h2>
      <Button variant="secondary" size="small" disabled={!authorId} onClick={() => setComposing(!composing)}>{composing ? 'Hide editor' : 'Write devlog'}</Button>
    </div>
    {composing && <form className="stack devlog-form" onSubmit={post}>
      <div className="form-grid"><Field label="Title"><input required minLength={2} maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
      <Field label="Author"><select required value={authorId} onChange={(event) => setAuthor(event.target.value)}>{authors.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</select></Field></div>
      <Field label="Entry"><textarea required minLength={2} maxLength={10000} rows={4} value={body} onChange={(event) => setBody(event.target.value)} /></Field>
      <Field label="Tags" hint="Optional, comma separated"><input value={tags} onChange={(event) => setTags(event.target.value)} /></Field>
      <Button variant="primary" type="submit" disabled={title.trim().length < 2 || body.trim().length < 2} busy={pending.has('devlog:' + game.id)}>Post devlog</Button>
    </form>}
    {game.devlogs.length ? <ol className="timeline">
      {[...game.devlogs].sort((first, second) => second.createdAt.localeCompare(first.createdAt)).map((entry) => {
        const name = authors.find((authorItem) => authorItem.id === entry.authorId)?.displayName ?? data.config.developers.find((item) => item.id === entry.authorId)?.displayName ?? entry.authorId;
        return <li key={entry.id}>
          <p className="entry-meta">{name} · {dateLabel(entry.createdAt)}</p><h3>{entry.title}</h3>
          <p className="description-text">{entry.body}</p>
          {entry.tags?.length ? <div className="inline-list">{entry.tags.map((tag, index) => <StatusPill key={index}>{tag}</StatusPill>)}</div> : null}
        </li>;
      })}
    </ol> : <p className="muted">No devlogs yet.</p>}
  </section>;
}

function ProjectWorkspace({ game, openLibrary, deploy }: { game: GameProject; openLibrary: () => void; deploy: () => void }) {
  const { data, actions, pending, preview } = useSnapshot();
  const [editing, setEditing] = useState(false);
  const [screenshot, setScreenshot] = useState<number>();
  const [pendingStatus, setPendingStatus] = useState<GameStatus>();
  const developer = findDeveloper(data.config, game);
  const jam = data.config.jams.find((item) => item.id === game.jamId);
  const release = game.latestRelease;
  const localPath = data.settings.localProjectFolders[game.id] ?? game.localFolderPath;
  const hasRepo = /^https:\/\/github\.com\//i.test(game.repoUrl);
  const commits = game.recentCommits ?? [];
  return <>
    <section className="workspace-hero panel">
      <div className="workspace-cover"><ArtworkVisual source={game.coverArtwork} seed={game.id} /></div>
      <div className="workspace-summary">
        <div className="inline-list">
          {jam && <StatusPill tone={jam.status === 'active' ? 'amber' : 'neutral'}>{jam.title}</StatusPill>}
          {release && <StatusPill tone="mint"><Tag size={12} /> {versionLabel(release.version)}</StatusPill>}
        </div>
        <h2>{game.title}</h2>
        <p className="muted">{[developer?.displayName, game.engine, game.tagline].filter(Boolean).join(' · ')}</p>
        <div className="button-row">
          {hasRepo && <Button onClick={() => void actions.openExternal(game.repoUrl)}><FolderGit2 /> {game.repoOwner}/{game.repoName} <ArrowUpRight /></Button>}
          <Button variant="ghost" onClick={openLibrary}><LibraryBig /> View in library</Button>
          {jam && jam.status !== 'archived' && <Button variant="primary" onClick={deploy}><Upload /> Deploy New Version</Button>}
        </div>
      </div>
    </section>
    <div className="workspace-grid">
      <section className="panel workspace-panel">
        <div className="section-heading"><h2><GitCommitHorizontal size={19} /> Repository activity</h2>
          {hasRepo && <Button size="small" busy={pending.has('refresh:' + game.id)} onClick={() => void actions.refreshGame(game.id)}><RefreshCw /> Refresh</Button>}
        </div>
        {release && <div className="release-line"><Tag size={15} /><span>Latest release <strong>{versionLabel(release.version)}</strong></span><span className="muted">{dateLabel(release.publishedAt)}</span>
          {release.htmlUrl && <Button variant="ghost" size="icon" aria-label="Open latest release" onClick={() => void actions.openExternal(release.htmlUrl)}><ExternalLink /></Button>}
        </div>}
        {commits.length ? <ul className="commit-list">{commits.map((commit) => <li key={commit.sha}>
          <GitCommitHorizontal size={16} /><div><p>{commit.message.split('\n')[0]}</p><small>{commit.author} · {dateLabel(commit.date)}</small></div>
          <button type="button" className="commit-sha" aria-label={'Open commit ' + commit.shortSha} onClick={() => void actions.openExternal(commit.url)}>{commit.shortSha} <ArrowUpRight size={12} /></button>
        </li>)}</ul> : <p className="muted">{hasRepo ? 'No commits loaded. Refresh to check the repository.' : 'This game has a local build.'}</p>}
      </section>
      <section className="panel workspace-panel stack">
        <div className="section-heading"><h2>Project settings</h2></div>
        <Field label="Status">
          <select value={pendingStatus ?? game.status} disabled={pending.has('edit:' + game.id)} onChange={async (event) => {
            const status = event.target.value as GameStatus;
            setPendingStatus(status);
            await actions.updateGame({ gameId: game.id, status });
            setPendingStatus(undefined);
          }}>
            {Object.entries(gameStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        <div className="field"><span>Local project folder</span><p className="folder-path">{localPath || 'No folder linked'}</p></div>
        <div className="button-row">
          {localPath && <Button size="small" onClick={() => void actions.openPath(localPath)}><FolderOpen /> Open</Button>}
          <Button size="small" disabled={preview} busy={pending.has('local-folder:' + game.id)} onClick={() => void actions.setLocalFolder(game.id)}>{localPath ? 'Change folder' : 'Choose folder'}</Button>
          {data.settings.localProjectFolders[game.id] && <Button variant="ghost" size="small" disabled={pending.has('local-folder:' + game.id)} onClick={() => void actions.setLocalFolder(game.id, true)}>Unlink</Button>}
        </div>
      </section>
      <section className="panel workspace-panel">
        <div className="section-heading"><h2><Image size={18} /> Project details</h2>
          <Button size="small" onClick={() => setEditing(true)}><Pencil /> Edit details</Button>
        </div>
        <p className={game.description ? 'description-text' : 'muted'}>{game.description || 'No project description yet.'}</p>
        <h3 className="screenshot-heading">Screenshots</h3>
        {game.screenshots.length ? <div className="screenshots">
          {game.screenshots.map((src, index) => <button type="button" key={index} onClick={() => setScreenshot(index)} aria-label={'View screenshot ' + (index + 1)}>
            <ArtworkVisual source={src} seed={game.id + index} />
          </button>)}
        </div> : <p className="muted">No screenshots added.</p>}
      </section>
      <Devlogs game={game} />
    </div>
    {editing && <EditGame game={game} close={() => setEditing(false)} />}
    {screenshot !== undefined && game.screenshots[screenshot] && <Modal title={game.title + ' · Screenshot ' + (screenshot + 1)} onClose={() => setScreenshot(undefined)}>
      <ArtworkVisual source={game.screenshots[screenshot]} seed={game.id + screenshot} alt={game.title + ' screenshot'} className="full-screenshot" />
    </Modal>}
  </>;
}

export function WorkspacesView({ gameId, openLibrary, openDeploy, openThisWeek }: {
  gameId?: string; openLibrary: (id: string) => void; openDeploy: (jamId: string, gameId: string) => void; openThisWeek: () => void;
}) {
  const { data } = useSnapshot();
  const [selected, setSelected] = useState(gameId);
  const [includeArchived, setIncludeArchived] = useState(() => data.config.jams.some((jam) => jam.status === 'archived'
    && data.config.games.some((item) => item.id === gameId && item.jamId === jam.id)));
  const archivedJams = new Set(data.config.jams.filter((jam) => jam.status === 'archived').map((jam) => jam.id));
  const games = data.config.games.filter((item) => includeArchived || !archivedJams.has(item.jamId));
  const game = games.find((item) => item.id === selected) ?? games[0];
  return <>
    <PageHeading title="Workspaces" description="Repositories, releases, and notes for your jam projects." action={
      archivedJams.size > 0 && <label className="check-row"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} /> Include archived games</label>
    } />
    {games.length > 0 && <div className="project-tabs" aria-label="Game workspaces" role="group">
      {games.map((item) => <button type="button" key={item.id} className={game?.id === item.id ? 'active' : undefined} aria-pressed={game?.id === item.id} onClick={() => setSelected(item.id)}>
        <FolderGit2 size={16} /> {item.title}{archivedJams.has(item.jamId) && <span>Archived</span>}
      </button>)}
    </div>}
    {game ? <ProjectWorkspace key={game.id} game={game} openLibrary={() => openLibrary(game.id)} deploy={() => openDeploy(game.jamId, game.id)} />
      : <EmptyState icon={<FolderGit2 />} title="No active workspaces" action={archivedJams.size === 0 && <Button onClick={openThisWeek}>Go to This Week</Button>}>
        {archivedJams.size > 0 ? 'Turn on archived games to see past workspaces.' : 'Deploy a game from This Week to create a workspace.'}
      </EmptyState>}
  </>;
}
