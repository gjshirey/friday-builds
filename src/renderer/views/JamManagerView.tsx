import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, CalendarDays, FolderGit2, GitFork, Plus, Search, UserPlus, Users } from 'lucide-react';
import type { Developer, Jam, RegisterGameInput } from '@shared/types/domain';
import { ArtworkVisual } from '../components/ArtworkVisual';
import { DeveloperAvatar } from '../components/DeveloperAvatar';
import { Button, EmptyState, ErrorBanner, Field, Modal, PageHeading, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { dateLabel, listInput } from '../state/presentation';

const colors = ['#e8913a', '#83c4ba', '#b99be4', '#e4a282', '#8eaddd'];
const githubUsername = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const repositoryName = /^(?!\.{1,2}$)[a-z\d_.-]+$/i;

function localDate(iso: string) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function textField(form: FormData, field: string) {
  return String(form.get(field) ?? '').trim();
}

function DeveloperPicker({ selected, onChange }: { selected: Developer[]; onChange: (next: Developer[]) => void }) {
  const { data } = useSnapshot();
  const [existing, setExisting] = useState('');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const available = data.config.developers.filter((developer) => !selected.some((item) => item.id === developer.id
    || item.githubUsername.toLowerCase() === developer.githubUsername.toLowerCase()));
  function addDeveloper() {
    const login = username.trim();
    if (!githubUsername.test(login) || !name.trim()) {
      setError('Enter a display name and a valid GitHub username.');
      return;
    }
    if (selected.some((item) => item.githubUsername.toLowerCase() === login.toLowerCase())) {
      setError('This developer is already participating.');
      return;
    }
    const known = data.config.developers.find((item) => item.githubUsername.toLowerCase() === login.toLowerCase());
    const developer = known ?? {
      id: 'gh-' + login.toLowerCase(), githubUsername: login, displayName: name.trim(),
      role: role.trim() || undefined, accentColor: colors[selected.length % colors.length],
    };
    onChange([...selected, developer]);
    setUsername('');
    setName('');
    setRole('');
    setError('');
    setAdding(false);
  }
  return <div className="stack developer-picker">
    {selected.length > 0 && <ul className="participant-list">{selected.map((developer) => <li key={developer.id}>
      <DeveloperAvatar developer={developer} /><div><strong>{developer.displayName}</strong><span>@{developer.githubUsername}</span></div>
      <Button variant="ghost" size="small" onClick={() => onChange(selected.filter((item) => item.id !== developer.id))} aria-label={'Remove ' + developer.displayName}>Remove</Button>
    </li>)}</ul>}
    {available.length > 0 && <div className="button-row align-end">
      <Field label="Existing developer">
        <select value={existing} onChange={(event) => setExisting(event.target.value)}>
          <option value="">Choose a developer</option>
          {available.map((developer) => <option key={developer.id} value={developer.id}>{developer.displayName}</option>)}
        </select>
      </Field>
      <Button disabled={!existing} onClick={() => {
        const developer = available.find((item) => item.id === existing);
        if (developer) onChange([...selected, developer]);
        setExisting('');
      }}><Plus /> Add</Button>
    </div>}
    {adding ? <div className="stack add-developer">
      <div className="form-grid">
        <Field label="GitHub username"><input value={username} autoComplete="off" onChange={(event) => setUsername(event.target.value)} /></Field>
        <Field label="Display name"><input value={name} onChange={(event) => setName(event.target.value)} /></Field>
      </div>
      <Field label="Role (optional)"><input value={role} onChange={(event) => setRole(event.target.value)} /></Field>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div className="button-row"><Button onClick={addDeveloper}>Add developer</Button><Button variant="ghost" onClick={() => { setAdding(false); setError(''); }}>Cancel</Button></div>
    </div> : <Button variant="ghost" onClick={() => setAdding(true)}><UserPlus /> New developer</Button>}
  </div>;
}

function JamForm({ jam, close, created }: { jam?: Jam; close: () => void; created: (id: string) => void }) {
  const { data, actions, pending } = useSnapshot();
  const now = Date.now();
  const [developers, setDevelopers] = useState<Developer[]>(jam?.developers ?? []);
  const [error, setError] = useState('');
  const busy = pending.has(jam ? 'update-jam:' + jam.id : 'create-jam');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const startsAt = new Date(jam?.startsAt ?? textField(form, 'startsAt'));
    const deadlineAt = new Date(textField(form, 'deadlineAt'));
    const title = textField(form, 'title');
    const theme = textField(form, 'theme');
    if (title.length < 2 || theme.length < 2) {
      setError('Enter a title and theme with at least two characters.');
      return;
    }
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(deadlineAt.getTime()) || deadlineAt <= startsAt) {
      setError('The deadline must be after the jam starts.');
      return;
    }
    const starterRepoUrl = textField(form, 'starterRepoUrl');
    if (starterRepoUrl && !/^https?:\/\//i.test(starterRepoUrl)) {
      setError('Use an HTTP or HTTPS URL for the starter repository.');
      return;
    }
    const input = {
      title, theme, description: textField(form, 'description'), rules: listInput(textField(form, 'rules')), deadlineAt: deadlineAt.toISOString(),
      starterRepoUrl: starterRepoUrl || (jam ? '' : undefined), developers,
      recommendedEngines: textField(form, 'engines').split(',').map((item) => item.trim()).filter(Boolean),
    };
    setError('');
    if (jam) {
      if (await actions.updateJam({ ...input, jamId: jam.id })) close();
    } else {
      const result = await actions.createJam({ ...input, startsAt: startsAt.toISOString(), setAsActive: form.has('active') });
      if (result) {
        const added = result.jams.find((item) => !data.config.jams.some((previous) => previous.id === item.id));
        if (added) created(added.id);
        close();
      }
    }
  }

  return <Modal title={jam ? 'Edit jam' : 'Create a jam'} onClose={close} closeDisabled={busy}>
    <form className="stack" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Title"><input name="title" required minLength={2} maxLength={120} defaultValue={jam?.title} /></Field>
        <Field label="Theme"><input name="theme" required minLength={2} maxLength={120} defaultValue={jam?.theme} /></Field>
      </div>
      <Field label="Description"><textarea name="description" rows={3} maxLength={4000} defaultValue={jam?.description} /></Field>
      <Field label="Rules" hint="Use one rule per line."><textarea name="rules" rows={3} defaultValue={jam?.rules.join('\n')} /></Field>
      <div className="form-grid">
        <Field label="Starts"><input type="datetime-local" name="startsAt" required disabled={Boolean(jam)} defaultValue={localDate(jam?.startsAt ?? new Date(now).toISOString())} /></Field>
        <Field label="Deadline"><input type="datetime-local" name="deadlineAt" required defaultValue={localDate(jam?.deadlineAt ?? new Date(now + 72 * 3_600_000).toISOString())} /></Field>
      </div>
      <Field label="Starter repository URL"><input type="url" name="starterRepoUrl" defaultValue={jam?.starterRepoUrl} /></Field>
      <Field label="Recommended engines" hint="Separate engines with commas."><input name="engines" defaultValue={jam?.recommendedEngines.join(', ')} /></Field>
      <div className="stack"><h3><Users size={17} /> Participating developers</h3><DeveloperPicker selected={developers} onChange={setDevelopers} /></div>
      {!jam && <label className="check-row"><input name="active" type="checkbox" defaultChecked={!data.config.activeJamId} /> Set as the active jam</label>}
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div className="button-row end"><Button onClick={close} disabled={busy}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>{jam ? 'Save jam' : 'Create jam'}</Button></div>
    </form>
  </Modal>;
}

function RegisterGame({ jam }: { jam: Jam }) {
  const { actions, pending } = useSnapshot();
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('');
  const [title, setTitle] = useState('');
  const [branch, setBranch] = useState('');
  const [description, setDescription] = useState('');
  const [discovery, setDiscovery] = useState('');
  const [error, setError] = useState('');
  const requestVersion = useRef(0);
  const canDiscover = githubUsername.test(owner.trim()) && repositoryName.test(repo.trim());
  async function discover() {
    const version = ++requestVersion.current;
    setDiscovery('');
    const result = await actions.discoverRepo(owner.trim(), repo.trim());
    if (!result || version !== requestVersion.current) return;
    if (!result.exists) {
      setDiscovery('Repository unavailable. Check its name and your GitHub access, or enter the details manually.');
      return;
    }
    setDiscovery(result.fullName + ' · ' + (result.latestRelease ? 'Latest release ' + result.latestRelease.tagName : 'No releases yet'));
    setTitle((previous) => previous || repo.trim().replace(/[-_]+/g, ' '));
    setBranch(result.defaultBranch);
    setDescription((previous) => previous || result.description.slice(0, 4000));
  }
  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const input: RegisterGameInput = {
      jamId: jam.id, repoOwner: owner.trim(), repoName: repo.trim(), title: title.trim(), description: description.trim(),
      tagline: textField(form, 'tagline'), engine: textField(form, 'engine'), defaultBranch: branch.trim() || undefined,
      developerId: textField(form, 'developerId'),
    };
    if (!canDiscover || input.title.length < 2 || !input.engine || !input.developerId) {
      setError('Check the repository owner and name, then enter a title, engine, and developer.');
      return;
    }
    setError('');
    if (await actions.registerGame(input)) {
      requestVersion.current += 1;
      formElement.reset();
      setOwner('');
      setRepo('');
      setTitle('');
      setBranch('');
      setDescription('');
      setDiscovery('');
    }
  }
  const updateRepository = (setter: (value: string) => void, value: string) => {
    requestVersion.current += 1;
    setter(value);
    setDiscovery('');
  };
  return <section className="panel workspace-panel">
    <div className="section-heading"><div><h2><FolderGit2 size={18} /> Register a game</h2>
      <p>Add a GitHub repository to {jam.title}.</p></div></div>
    {!jam.developers.length ? <p className="muted">Add a participating developer before registering a game.</p> : <form className="stack" onSubmit={register}>
      <div className="form-grid">
        <Field label="Repository owner"><input required value={owner} onChange={(event) => updateRepository(setOwner, event.target.value)} /></Field>
        <Field label="Repository name"><input required value={repo} onChange={(event) => updateRepository(setRepo, event.target.value)} /></Field>
      </div>
      <div className="button-row"><Button size="small" disabled={!canDiscover} busy={pending.has('discover')} onClick={() => void discover()}><Search /> Discover Repo</Button>
      {discovery && <span className="muted" role="status">{discovery}</span>}</div>
      <div className="form-grid">
        <Field label="Game title"><input required minLength={2} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
        <Field label="Default branch"><input value={branch} placeholder="main" onChange={(event) => setBranch(event.target.value)} /></Field>
        <Field label="Developer"><select name="developerId" required><option value="">Choose a developer</option>{jam.developers.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</select></Field>
        <Field label="Engine"><input required name="engine" list="jam-engine-options" /><datalist id="jam-engine-options">{jam.recommendedEngines.map((engine, index) => <option key={index} value={engine} />)}</datalist></Field>
      </div>
      <Field label="Tagline"><input name="tagline" maxLength={240} /></Field>
      <Field label="Description"><textarea rows={3} maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <Button type="submit" variant="primary" disabled={pending.has('discover')} busy={pending.has('register:' + jam.id)}><GitFork /> Register game</Button>
    </form>}
  </section>;
}

function ManageDevelopers({ jam }: { jam: Jam }) {
  const { actions, data, pending } = useSnapshot();
  const [draft, setDraft] = useState<Developer[]>();
  const [error, setError] = useState('');
  async function save() {
    if (!draft) return;
    const removed = jam.developers.filter((item) => !draft.some((developer) => developer.id === item.id));
    if (data.config.games.some((game) => game.jamId === jam.id && removed.some((developer) => developer.id === game.developerId))) {
      setError('Keep developers who own a registered game in this jam.');
      return;
    }
    setError('');
    if (await actions.updateJam({ jamId: jam.id, developers: draft })) setDraft(undefined);
  }
  return <section className="panel workspace-panel stack">
    <div className="section-heading"><h2><Users size={18} /> Developers</h2></div>
    <DeveloperPicker selected={draft ?? jam.developers} onChange={(next) => { setDraft(next); setError(''); }} />
    {error && <ErrorBanner>{error}</ErrorBanner>}
    <Button variant="primary" disabled={!draft} busy={pending.has('update-jam:' + jam.id)} onClick={() => void save()}>Save participants</Button>
  </section>;
}

export function JamManagerView() {
  const { data, actions, pending } = useSnapshot();
  const [selected, setSelected] = useState('');
  const [form, setForm] = useState<'create' | 'edit'>();
  const [archiving, setArchiving] = useState(false);
  const jams = data.config.jams.filter((jam) => jam.status !== 'archived');
  const jam = jams.find((item) => item.id === selected) ?? jams.find((item) => item.id === data.config.activeJamId) ?? jams[0];
  const archived = data.config.jams.filter((item) => item.status === 'archived');
  return <>
    <PageHeading title="Jam Manager" description="Configure jams, developers, and game repositories." action={<Button variant="primary" onClick={() => setForm('create')}><Plus /> Create jam</Button>} />
    {jams.length > 1 && <div className="project-tabs" role="group" aria-label="Choose a jam to manage">
      {jams.map((item) => <button type="button" key={item.id} className={item.id === jam?.id ? 'active' : undefined} aria-pressed={item.id === jam?.id} onClick={() => setSelected(item.id)}><CalendarDays size={15} /> {item.title}</button>)}
    </div>}
    {jam ? <>
      <section className="workspace-hero panel">
        <div className="workspace-cover"><ArtworkVisual source={jam.bannerArtwork} seed={jam.id} /></div>
        <div className="workspace-summary">
          <StatusPill tone={jam.status === 'active' ? 'amber' : 'neutral'} dot>{jam.status === 'active' ? 'Active jam' : 'Upcoming jam'}</StatusPill>
          <h2>{jam.title}</h2>
          <p className="muted">{jam.theme} · {dateLabel(jam.startsAt)} – {dateLabel(jam.deadlineAt)}</p>
          <div className="button-row"><Button onClick={() => setForm('edit')}>Edit jam</Button><Button variant="ghost" onClick={() => setArchiving(true)}><Archive /> Archive jam</Button></div>
        </div>
      </section>
      <div className="workspace-grid manager-grid">
        <RegisterGame jam={jam} key={'repo-' + jam.id} />
        <ManageDevelopers jam={jam} key={'developers-' + jam.id} />
      </div>
    </> : <EmptyState icon={<CalendarDays />} title="No active or upcoming jams" action={<Button variant="primary" onClick={() => setForm('create')}>Create a jam</Button>} />}
    {archived.length > 0 && <section className="panel workspace-panel archived-jams">
      <div className="section-heading"><h2><Archive size={17} /> Archived jams</h2></div>
      <ul className="plain-rows">{archived.map((item) => <li key={item.id}><strong>{item.title}</strong><span>{dateLabel(item.archivedAt ?? item.deadlineAt)}</span></li>)}</ul>
    </section>}
    {form && <JamForm jam={form === 'edit' ? jam : undefined} close={() => setForm(undefined)} created={setSelected} />}
    {archiving && jam && <Modal title={'Archive ' + jam.title + '?'} onClose={() => setArchiving(false)} closeDisabled={pending.has('archive:' + jam.id)} footer={<>
      <Button disabled={pending.has('archive:' + jam.id)} onClick={() => setArchiving(false)}>Cancel</Button>
      <Button variant="danger" busy={pending.has('archive:' + jam.id)} onClick={async () => {
        if (await actions.archiveJam(jam.id)) { setArchiving(false); setSelected(''); }
      }}><Archive /> Archive jam</Button>
    </>}>
      <p>This will close the jam and move it to the archive. All its games stay permanently in the Game Library, including installed builds and available releases.</p>
    </Modal>}
  </>;
}
