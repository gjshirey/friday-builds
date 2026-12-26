import { useState } from 'react';
import type { FormEvent } from 'react';
import { FileArchive, FolderOpen, ImagePlus, PackageCheck, Trash2, Upload } from 'lucide-react';
import type { GameProject, InspectBuildSourceResult } from '@shared/types/domain';
import { deployGameBuildInputSchema } from '@shared/schemas';
import { formatBytes, normalizeVersion } from '@shared/utils/semver';
import { useSnapshot } from '../state/AppContext';
import { messageFromError, versionLabel } from '../state/presentation';
import { Button, ErrorBanner, Field, Modal } from './ui';

function buildDraft(game?: GameProject, suggestedTitle = '') {
  const current = game?.latestRelease?.version;
  const [major, minor] = current ? normalizeVersion(current).split('.') : [];
  const version = major && /^\d+$/.test(major) && /^\d+$/.test(minor)
    ? major + '.' + (Number(minor) + 1) + '.0'
    : '1.0.0';
  return { title: game?.title ?? suggestedTitle.slice(0, 120), tagline: game?.tagline ?? '', version };
}

export function DeployGameModal({ jamId, gameId, close }: { jamId: string; gameId?: string; close: () => void }) {
  const { data, actions, pending, preview } = useSnapshot();
  const games = data.config.games.filter((game) => game.jamId === jamId);
  const jam = data.config.jams.find((week) => week.id === jamId);
  const [existingId, setExistingId] = useState(gameId ?? '');
  const [draft, setDraft] = useState(() => buildDraft(games.find((game) => game.id === gameId)));
  const [source, setSource] = useState<InspectBuildSourceResult>();
  const [executable, setExecutable] = useState('');
  const [coverArtwork, setCoverArtwork] = useState(games.find((game) => game.id === gameId)?.coverArtwork ?? '');
  const [coverName, setCoverName] = useState('');
  const [picking, setPicking] = useState<'folder' | 'zip' | 'image'>();
  const [inspecting, setInspecting] = useState(false);
  const [error, setError] = useState('');
  const publishing = pending.has('deploy');
  const busy = Boolean(picking) || publishing;
  const sharedRepo = data.settings.configRepo;
  const connected = data.auth.authenticated && data.auth.mode === 'github';
  const existing = games.find((game) => game.id === existingId);
  const canPublish = Boolean(jam && jam.status !== 'archived');

  function selectGame(id: string) {
    setExistingId(id);
    const chosen = games.find((game) => game.id === id);
    setDraft(buildDraft(chosen, source?.suggestedTitle));
    setCoverArtwork(chosen?.coverArtwork ?? '');
    setCoverName('');
    setError('');
  }

  async function pickCover() {
    setPicking('image');
    setError('');
    try {
      const selected = await actions.selectImageFile();
      if (selected) {
        setCoverArtwork(selected.dataUrl);
        setCoverName(selected.name);
      }
    } catch (failure) {
      setError(messageFromError(failure));
    } finally {
      setPicking(undefined);
    }
  }

  async function pick(kind: 'folder' | 'zip') {
    setPicking(kind);
    setError('');
    try {
      const path = await (kind === 'folder' ? actions.selectFolder() : actions.selectZipFile());
      if (!path) return;
      setSource(undefined);
      setExecutable('');
      setInspecting(true);
      const result = await actions.inspectBuildSource(path);
      setSource(result);
      setExecutable((result.executables.find((entry) => entry.recommended) ?? result.executables[0])?.relativePath ?? '');
      if (!existingId) {
        setDraft((previous) => previous.title && previous.title !== source?.suggestedTitle.slice(0, 120)
          ? previous : { ...previous, title: result.suggestedTitle.slice(0, 120) });
      }
    } catch (failure) {
      setError(messageFromError(failure));
    } finally {
      setInspecting(false);
      setPicking(undefined);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canPublish || !source || !executable) return;
    const form = new FormData(event.currentTarget);
    const customRepo = String(form.get('customRepo') ?? '').trim();
    if (customRepo && !/^[a-z\d-]+\/(?!\.{1,2}$)[a-z\d_.-]+$/i.test(customRepo)) {
      setError('Enter the custom repository as owner/repo.');
      return;
    }
    const [repoOwner, repoName] = customRepo.split('/');
    const parsed = deployGameBuildInputSchema.safeParse({
      jamId, existingGameId: existingId || undefined, title: draft.title.trim(),
      tagline: draft.tagline.trim(), version: draft.version.trim(),
      releaseNotes: String(form.get('releaseNotes') ?? '').trim(),
      sourcePath: source.sourcePath, executableRelativePath: executable,
      coverArtwork: coverArtwork || undefined,
      repoOwner: repoOwner || undefined, repoName,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setError('');
    if (await actions.deployGameBuild(parsed.data, setError)) close();
  }

  return <Modal title={existing ? 'Deploy Update' : 'Deploy a Game'} onClose={close} closeDisabled={busy}>
    <form className="stack deploy-form" onSubmit={submit}>
      <fieldset className="workflow-step stack" disabled={busy || !canPublish}>
        <legend>1. Pick your game build</legend>
        <div className="button-row">
          <Button onClick={() => void pick('folder')} busy={picking === 'folder'}><FolderOpen /> Choose Game Folder</Button>
          <Button onClick={() => void pick('zip')} busy={picking === 'zip'}><FileArchive /> Choose .ZIP File</Button>
        </div>
        {inspecting && <p className="muted" role="status">Finding playable files…</p>}
        {source && <>
          <p className="source-summary" role="status"><PackageCheck size={17} /> <span>{source.suggestedTitle || 'Selected build'} · {source.fileCount} {source.fileCount === 1 ? 'file' : 'files'} · {formatBytes(source.totalBytes)}</span></p>
          {source.executables.length > 0 ? <Field label="Playable file" hint="Friday Builds will open this file when someone presses Play.">
            <select value={executable} onChange={(event) => setExecutable(event.target.value)}>
              {source.executables.map((entry) => <option key={entry.relativePath} value={entry.relativePath}>{entry.relativePath}{entry.recommended ? ' · Recommended' : ''}</option>)}
            </select>
          </Field> : <ErrorBanner>No playable files found. Choose an exported build containing an .exe, index.html, or .cmd file.</ErrorBanner>}
        </>}
      </fieldset>
      <fieldset className="workflow-step stack" disabled={busy || !canPublish}>
        <legend>2. Game details</legend>
        {games.length > 0 && <div className="filter-tabs workflow-tabs" role="group" aria-label="Build type">
          <button type="button" aria-pressed={!existingId} className={!existingId ? 'active' : undefined} onClick={() => selectGame('')}>New Game</button>
          <button type="button" aria-pressed={Boolean(existingId)} className={existingId ? 'active' : undefined} onClick={() => selectGame(existingId || games[0].id)}>Update Existing Game</button>
        </div>}
        {existingId && <Field label="Game to update">
          <select value={existingId} onChange={(event) => selectGame(event.target.value)}>
            {games.map((game) => <option key={game.id} value={game.id}>{game.title}{game.latestRelease ? ' · ' + versionLabel(game.latestRelease.version) : ''}</option>)}
          </select>
        </Field>}
        <div className="deploy-title-fields">
          <Field label="Game title"><input required minLength={2} maxLength={120} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></Field>
          <Field label="Version"><input required maxLength={40} value={draft.version} onChange={(event) => setDraft({ ...draft, version: event.target.value })} /></Field>
        </div>
        <Field label="Tagline / Pitch" hint="Optional."><input maxLength={240} value={draft.tagline} onChange={(event) => setDraft({ ...draft, tagline: event.target.value })} /></Field>
        <div className="field">
          <span>Cover Image <small>(Optional — auto-resized for the Library)</small></span>
          <div className="button-row">
            <Button size="small" onClick={() => void pickCover()} busy={picking === 'image'} disabled={preview || busy}><ImagePlus /> {coverArtwork ? 'Change Cover' : 'Choose Cover Image'}</Button>
            {coverArtwork && <Button size="small" variant="ghost" onClick={() => { setCoverArtwork(''); setCoverName(''); }} disabled={busy}><Trash2 /> Remove</Button>}
            {coverName && <span className="muted">{coverName}</span>}
          </div>
          {coverArtwork && !coverArtwork.startsWith('artwork://') && <img src={coverArtwork} alt="Cover preview" className="cover-preview" />}
        </div>
        <Field label="What's new" hint="Optional release notes."><textarea name="releaseNotes" rows={2} maxLength={4000} /></Field>
        <details className="workflow-details">
          <summary>Advanced — Custom GitHub Repo</summary>
          <div className="stack">
            <p className="muted">{preview ? 'Preview builds stay in this browser session.'
              : 'Builds go to the shared jam repo by default. Without a GitHub connection or shared repo, builds are saved locally.'}</p>
            <Field label="Custom repository" hint="Optional. Enter owner/repo."><input name="customRepo" placeholder="owner/repo" disabled={!connected || preview} /></Field>
          </div>
        </details>
      </fieldset>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {!canPublish && <ErrorBanner>Choose a week that is open for builds.</ErrorBanner>}
      <div className="button-row split deploy-submit">
        <p className="muted">{preview ? 'Browser preview' : connected && sharedRepo ? 'Shared jam repo' : 'Local build'}</p>
        <Button type="submit" variant="primary" disabled={busy || !canPublish || !executable || !draft.title.trim()} busy={publishing}><Upload /> Publish Build</Button>
      </div>
    </form>
  </Modal>;
}
