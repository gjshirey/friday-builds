import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Bot, Check, FolderOpen, Globe, Layers, Rocket, Sparkles } from 'lucide-react';
import type { ScaffoldStarterKitResult, StarterKitInfo } from '@shared/types/domain';
import { Button, EmptyState, ErrorBanner, Field, Modal, PageHeading, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { messageFromError } from '../state/presentation';

const difficultyTone: Record<StarterKitInfo['difficulty'], 'mint' | 'amber' | 'neutral'> = {
  Fastest: 'mint',
  Balanced: 'amber',
  Advanced: 'neutral',
};

function ScaffoldModal({ kit, close }: { kit: StarterKitInfo; close: () => void }) {
  const { data, actions, pending, preview } = useSnapshot();
  const activeJam = data.config.jams.find((jam) => jam.id === data.config.activeJamId);
  const [projectName, setProjectName] = useState('');
  const [destinationDir, setDestinationDir] = useState('');
  const [error, setError] = useState('');
  const [created, setCreated] = useState<ScaffoldStarterKitResult>();
  const busy = pending.has('kit-scaffold');

  async function pickFolder() {
    setError('');
    try {
      const selected = await actions.selectFolder();
      if (selected) setDestinationDir(selected);
    } catch (err) {
      setError(messageFromError(err));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (projectName.trim().length < 2) {
      setError('Enter a project name with at least two characters.');
      return;
    }
    if (!destinationDir) {
      setError('Choose a destination folder on your PC.');
      return;
    }
    setError('');
    const result = await actions.scaffoldStarterKit({
      kitId: kit.id,
      projectName: projectName.trim(),
      destinationParentDir: destinationDir,
      jamId: activeJam?.id,
    });
    if (result) setCreated(result);
  }

  return <Modal title={created ? 'Project Ready' : 'Create from ' + kit.engine} onClose={close} closeDisabled={busy}>
    {created ? <div className="stack">
      <p>Created <strong>{created.projectName}</strong> ({created.filesCreated} files) with multiplayer hosting and a pre-filled <code>AGENT.md</code>.</p>
      <p className="folder-path">{created.projectDir}</p>
      <div className="security-note">
        <Bot size={18} />
        <p><strong>Kickstart with AI:</strong> Open this folder in Claude, Cursor, Codex, or Antigravity and say <em>“Read AGENT.md and let’s build my game for this week’s theme.”</em></p>
      </div>
      <p className="muted">{kit.deployHint}</p>
      <div className="button-row end">
        <Button onClick={close}>Done</Button>
        <Button variant="primary" onClick={() => void actions.openPath(created.projectDir)}><FolderOpen /> Open Project Folder</Button>
      </div>
    </div> : <form className="stack" onSubmit={submit}>
      <p className="muted">{kit.tagline}</p>
      {activeJam && <div className="security-note">
        <Sparkles size={17} />
        <p><strong>AGENT.md</strong> will automatically include Week #{activeJam.number}’s theme (<strong>{activeJam.theme}</strong>), rules, and deadline.</p>
      </div>}
      <Field label="Game / Project Name" hint="A clean folder will be created with this name.">
        <input required autoFocus minLength={2} maxLength={80} placeholder="Orbit Pong" value={projectName} onChange={(e) => setProjectName(e.target.value)} disabled={busy} />
      </Field>
      <div className="field">
        <span>Destination Folder</span>
        <div className="button-row">
          <Button onClick={() => void pickFolder()} disabled={preview || busy}><FolderOpen /> {destinationDir ? 'Change folder' : 'Choose folder'}</Button>
        </div>
        {destinationDir && <p className="folder-path">{destinationDir}</p>}
      </div>
      {preview && <p className="muted">Project scaffolding is available in the desktop app.</p>}
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div className="button-row end">
        <Button onClick={close} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" busy={busy} disabled={preview || !destinationDir || projectName.trim().length < 2}>
          <Rocket /> Create Project
        </Button>
      </div>
    </form>}
  </Modal>;
}

export function StarterKitsView() {
  const { data, actions } = useSnapshot();
  const [kits, setKits] = useState<StarterKitInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<StarterKitInfo>();
  const activeJam = data.config.jams.find((jam) => jam.id === data.config.activeJamId);

  useEffect(() => {
    let alive = true;
    void actions.listStarterKits().then((items) => {
      if (alive) setKits(items);
    }).finally(() => {
      if (alive) setLoading(false);
    });
    return () => { alive = false; };
  }, [actions]);

  return <>
    <PageHeading
      title="Starter Kits"
      description={activeJam
        ? `Ready-to-build multiplayer kits pre-filled for Week #${activeJam.number} (${activeJam.theme}).`
        : 'Pull a multiplayer-ready boilerplate with AGENT.md included so you can start building immediately.'}
    />
    {loading ? <EmptyState icon={<Layers />} title="Loading starter kits…" />
      : <div className="kit-grid">
        {kits.map((kit) => <article key={kit.id} className="panel kit-card">
          <div className="kit-header">
            <div className="inline-list">
              <StatusPill tone={difficultyTone[kit.difficulty]} dot>{kit.difficulty}</StatusPill>
              <StatusPill>{kit.engine}</StatusPill>
              {kit.includesAgentMd && <StatusPill tone="amber"><Bot size={12} /> AGENT.md</StatusPill>}
            </div>
            <h2>{kit.name}</h2>
            <p className="muted">{kit.description}</p>
          </div>
          <div className="kit-multiplayer">
            <Globe size={15} />
            <span><strong>Multiplayer:</strong> {kit.multiplayer}</span>
          </div>
          <ul className="kit-features">
            {kit.features.map((feature, index) => <li key={index}><Check size={14} /><span>{feature}</span></li>)}
          </ul>
          <p className="kit-deploy-hint muted">{kit.deployHint}</p>
          <div className="button-row">
            <Button variant="primary" onClick={() => setSelected(kit)}><Rocket /> Create Project</Button>
          </div>
        </article>)}
      </div>}
    {selected && <ScaffoldModal kit={selected} close={() => setSelected(undefined)} />}
  </>;
}
