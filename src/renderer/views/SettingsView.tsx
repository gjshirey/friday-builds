import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDownToLine, Copy, ExternalLink, FolderOpen, Github, HardDrive, KeyRound, LogOut,
  RefreshCw, Settings2,
} from 'lucide-react';
import type { ConfigRepoRef, DeviceFlowStartResult } from '@shared/types/domain';
import { formatBytes } from '@shared/utils/semver';
import { Button, ErrorBanner, Field, PageHeading, ProgressBar, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { dateLabel, messageFromError } from '../state/presentation';
import { playSfx, setSoundEnabled } from '../utils/sfx';

interface DeviceAttempt {
  clientId: string;
  flow: DeviceFlowStartResult;
  expiresAt: number;
}

function GithubAuthentication() {
  const { data, actions, pending, notify, preview } = useSnapshot();
  const [method, setMethod] = useState<'pat' | 'device'>('pat');
  const [clientId, setClientId] = useState(data.settings.githubOAuthClientId);
  const [attempt, setAttempt] = useState<DeviceAttempt>();
  const [flowMessage, setFlowMessage] = useState('');
  const [flowError, setFlowError] = useState('');
  const busy = pending.has('auth') || pending.has('device-start');
  const connected = data.auth.authenticated && data.auth.mode === 'github';

  useEffect(() => {
    if (!attempt) return;
    const active = attempt;
    let alive = true;
    let wait = Math.max(1, active.flow.interval) * 1000;
    let timer: number;
    function schedule() {
      timer = window.setTimeout(() => void poll(), Math.min(wait, Math.max(0, active.expiresAt - Date.now())));
    }
    async function poll() {
      if (!alive) return;
      if (Date.now() >= active.expiresAt) {
        setFlowError('The code expired. Start a new device sign-in.');
        setAttempt(undefined);
        return;
      }
      try {
        const result = await actions.pollDeviceFlow(active.clientId, active.flow.deviceCode);
        if (result.status === 'authorized' && result.session) {
          if (alive) {
            setAttempt(undefined);
            setFlowMessage('');
          }
          if (await actions.finishDeviceFlow(result.session)) notify('Signed in to GitHub.');
          return;
        }
        if (!alive) return;
        if (result.status === 'pending' || result.status === 'slow_down') {
          if (result.status === 'slow_down') wait += 5000;
          schedule();
          return;
        }
        const errors = {
          authorized: 'GitHub did not return a session. Start a new device sign-in.',
          expired: 'The code expired. Start a new device sign-in.',
          denied: 'Authorization was declined. Start again when ready.',
          error: 'GitHub device sign-in failed.',
        };
        setFlowError(result.error ?? errors[result.status]);
      } catch (error) {
        if (!alive) return;
        setFlowError(messageFromError(error));
      }
      setAttempt(undefined);
    }
    schedule();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [attempt, actions, notify]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('personalToken');
    if (!(input instanceof HTMLInputElement)) return;
    const token = input.value.trim();
    input.value = '';
    if (token && await actions.connectGitHub(token)) notify('Signed in to GitHub.');
  }

  async function startDevice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = clientId.trim();
    if (!id) return;
    setFlowError('');
    setFlowMessage('');
    if (id !== data.settings.githubOAuthClientId) {
      if (!await actions.saveSettings({ githubOAuthClientId: id })) return;
    }
    const flow = await actions.startDeviceFlow(id);
    if (flow) {
      setFlowMessage('Waiting for authorization on GitHub…');
      setAttempt({ clientId: id, flow, expiresAt: Date.now() + flow.expiresIn * 1000 });
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      notify('Device code copied.');
    } catch {
      notify('Select the displayed code and copy it manually.', 'info');
    }
  }

  return <section className="panel settings-panel">
    <div className="section-heading">
      <div><h2><Github size={19} /> GitHub Connection</h2>
        <p>{connected && data.auth.user ? 'Connected as @' + data.auth.user.login : 'Sign in to share builds and ballots with your jam.'}</p></div>
      <StatusPill tone={connected ? 'mint' : 'neutral'} dot>{connected ? 'Connected' : 'Signed out'}</StatusPill>
    </div>
    {connected && <div className="button-row">
      <Button disabled={Boolean(attempt)} busy={pending.has('auth')} onClick={() => void actions.signOut()}><LogOut /> Sign out</Button>
      {data.auth.user?.profileUrl && <Button variant="ghost" onClick={() => void actions.openExternal(data.auth.user!.profileUrl!)}><ExternalLink /> GitHub profile</Button>}
    </div>}
    {!connected && <>
      <div className="filter-tabs settings-tabs" role="group" aria-label="Sign-in method">
        <button type="button" className={method === 'pat' ? 'active' : undefined} aria-pressed={method === 'pat'} disabled={Boolean(attempt) || busy} onClick={() => setMethod('pat')}>Personal access token</button>
        <button type="button" className={method === 'device' ? 'active' : undefined} aria-pressed={method === 'device'} disabled={Boolean(attempt) || busy} onClick={() => setMethod('device')}>GitHub device flow</button>
      </div>
      {preview && <p className="muted">GitHub sign-in is available in the desktop app.</p>}
      {method === 'pat' ? <form className="stack auth-form" onSubmit={signIn}>
        <div className="device-panel stack">
          <div>
            <h3>Quick 1-click Classic Token setup</h3>
            <p>Opens GitHub with <strong>Friday Builds</strong>, <code>repo</code>, and <code>read:user</code> pre-selected. Just scroll down, click <strong>Generate token</strong>, and paste it below.</p>
          </div>
          <div className="button-row">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void actions.openExternal('https://github.com/settings/tokens/new?description=Friday+Builds&scopes=repo,read:user')}
            >
              <ExternalLink /> Create GitHub Token
            </Button>
          </div>
        </div>
        <Field label="Personal access token" hint="Encrypted locally with Windows DPAPI (safeStorage) and cleared immediately on submit.">
          <input name="personalToken" autoComplete="off" type="password" spellCheck={false} placeholder="ghp_…" required disabled={preview || busy} />
        </Field>
        <Button variant="primary" type="submit" disabled={preview} busy={pending.has('auth')}><KeyRound /> Sign in with token</Button>
      </form> : <div className="stack auth-form">
        {attempt ? <div className="device-panel stack">
          <div><h3>Authorize Friday Builds on GitHub</h3><p>Enter this code on GitHub before {dateLabel(new Date(attempt.expiresAt).toISOString(), true)}.</p></div>
          <div className="button-row">
            <code className="device-code">{attempt.flow.userCode}</code>
            <Button aria-label="Copy device code" onClick={() => void copyCode(attempt.flow.userCode)}><Copy /> Copy</Button>
          </div>
          <div className="button-row">
            <Button variant="primary" onClick={() => void actions.openExternal(attempt.flow.verificationUri)}><ExternalLink /> Open GitHub verification</Button>
            <Button variant="ghost" onClick={() => { setAttempt(undefined); setFlowMessage(''); }}>Cancel</Button>
          </div>
          <p className="muted" role="status">{flowMessage}</p>
        </div> : <form className="stack" onSubmit={startDevice}>
          <Field label="GitHub OAuth app client ID" hint="Use a GitHub OAuth app with Device Flow enabled.">
            <input required autoComplete="off" disabled={preview || busy} value={clientId} onChange={(event) => setClientId(event.target.value)} />
          </Field>
          <Button variant="primary" type="submit" disabled={preview || busy || !clientId.trim()} busy={pending.has('device-start')}><Github /> Start device sign-in</Button>
        </form>}
        {flowError && <ErrorBanner>{flowError}</ErrorBanner>}
      </div>}
    </>}
    {connected && data.auth.storageBackend === 'memory' && <p className="muted">This sign-in lasts until you close Friday Builds.</p>}
  </section>;
}

function ConfigRepository({ config }: { config: ConfigRepoRef | null }) {
  const { data, actions, pending } = useSnapshot();
  const [error, setError] = useState('');
  const syncing = pending.has('sync') || data.syncStatus.state === 'syncing';
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (key: string) => String(form.get(key) ?? '').trim();
    const repository = field('repository');
    const match = /^(?:https:\/\/github\.com\/)?([a-z\d-]+)\/(?!\.{1,2}\/?$)([a-z\d_.-]+?)\/?$/i.exec(repository);
    if (!match) {
      setError('Enter owner/repo or paste the GitHub repository URL.');
      return;
    }
    const [, owner, repo] = match;
    setError('');
    await actions.saveSettings({ configRepo: { owner, repo, branch: field('branch') || 'main', filePath: field('filePath') || 'friday-builds.json' } });
  }
  return <section className="panel settings-panel">
    <div className="section-heading">
      <div><h2><Github size={18} /> Shared Jam Repo</h2><p>Use the same repository as your jam group to share weeks, builds, and votes.</p></div>
      <Button variant="secondary" busy={syncing} onClick={() => void actions.sync()}><RefreshCw /> Sync now</Button>
    </div>
    <form className="stack" onSubmit={save}>
      <Field label="GitHub repository" hint="Enter owner/repo or paste the repository URL.">
        <input name="repository" placeholder="owner/repo" required defaultValue={config && config.owner + '/' + config.repo || ''} />
      </Field>
      <details className="workflow-details">
        <summary>Repository settings</summary>
        <div className="form-grid">
          <Field label="Branch"><input name="branch" defaultValue={config?.branch ?? 'main'} /></Field>
          <Field label="Config file"><input name="filePath" defaultValue={config?.filePath ?? 'friday-builds.json'} /></Field>
        </div>
      </details>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {data.syncStatus.state === 'error' && <ErrorBanner>{data.syncStatus.error ?? 'The repository could not sync.'}</ErrorBanner>}
      <div className="button-row split">
        <Button variant="primary" type="submit" busy={pending.has('settings')}>Save repository</Button>
        <p className="muted">Last synced {data.syncStatus.lastSyncedAt ? dateLabel(data.syncStatus.lastSyncedAt, true) : 'never'}</p>
      </div>
    </form>
  </section>;
}

function LauncherUpdatesCard() {
  const { data, actions, pending, preview } = useSnapshot();
  const update = data.launcherUpdate;
  const repo = data.settings.launcherRepo;
  const checking = pending.has('updater-check') || update.phase === 'checking';
  const installing = pending.has('updater-install') || update.phase === 'downloading';
  return <section className="panel settings-panel">
    <div className="section-heading">
      <div>
        <h2><ArrowDownToLine size={18} /> Launcher Updates</h2>
        <p>Current version <span className="mono">v{data.appVersion}</span>{repo ? ' · ' + repo.owner + '/' + repo.repo : ''}</p>
      </div>
      <StatusPill tone={update.phase === 'available' || update.phase === 'downloading' ? 'amber' : update.phase === 'up-to-date' ? 'mint' : update.phase === 'error' ? 'error' : 'neutral'} dot>
        {({
          idle: 'Ready',
          checking: 'Checking…',
          'up-to-date': 'Up to date',
          available: 'v' + (update.latestVersion ?? '') + ' available',
          downloading: 'Downloading ' + (update.downloadPercent ?? 0) + '%',
          ready: 'Launching installer',
          error: 'Check failed',
        })[update.phase]}
      </StatusPill>
    </div>
    {update.phase === 'downloading' && <ProgressBar value={update.downloadPercent ?? 0} label="Downloading launcher update" />}
    {update.phase === 'available' && <div className="stack">
      <p><strong>{update.releaseName ?? 'Friday Builds v' + update.latestVersion}</strong>{update.installerSize ? ' · ' + formatBytes(update.installerSize) : ''}</p>
      {update.releaseNotes && <p className="release-notes">{update.releaseNotes}</p>}
    </div>}
    {update.phase === 'error' && update.error && <ErrorBanner>{update.error}</ErrorBanner>}
    <div className="button-row split">
      <div className="button-row">
        {update.phase === 'available' && <Button variant="primary" disabled={preview || installing} busy={installing} onClick={() => void actions.installLauncherUpdate()}>
          <ArrowDownToLine /> Update &amp; Restart
        </Button>}
        <Button variant="secondary" disabled={installing} busy={checking} onClick={() => void actions.checkLauncherUpdate()}>
          <RefreshCw /> Check for updates
        </Button>
        {update.releaseUrl && <Button variant="ghost" size="small" onClick={() => void actions.openExternal(update.releaseUrl!)}>
          <ExternalLink /> Release notes
        </Button>}
      </div>
      <p className="muted">Last checked {update.checkedAt ? dateLabel(update.checkedAt, true) : 'never'}</p>
    </div>
  </section>;
}

export function SettingsView() {
  const { data, actions, pending, preview } = useSnapshot();
  const settings = data.settings;
  const config = settings.configRepo;
  const saving = pending.has('settings');
  return <>
    <PageHeading title="Settings" description="GitHub access, sync, and local launcher preferences." />
    <div className="settings-grid">
      <GithubAuthentication />
      <ConfigRepository key={JSON.stringify(config)} config={config} />
      <LauncherUpdatesCard />
      <section className="panel settings-panel">
        <div className="section-heading"><div><h2><HardDrive size={18} /> Install Directory</h2><p>New game installations will use this folder.</p></div></div>
        <p className="folder-path">{settings.installRootDir}</p>
        <div className="button-row">
          <Button busy={saving} disabled={preview} onClick={() => void actions.chooseInstallRoot()}><FolderOpen /> Choose folder</Button>
          <Button variant="ghost" disabled={preview} onClick={() => void actions.openPath(settings.installRootDir)}>Open folder</Button>
        </div>
      </section>
      <section className="panel settings-panel">
        <div className="section-heading"><h2><Settings2 size={18} /> Launcher Preferences</h2></div>
        <div className="settings-row">
          <div><strong>Check releases at startup</strong><p>Check GitHub for new builds when Friday Builds opens.</p></div>
          <label className="switch"><input type="checkbox" aria-label="Check releases at startup" checked={settings.autoCheckReleasesOnLaunch} disabled={saving} onChange={(event) => void actions.saveSettings({ autoCheckReleasesOnLaunch: event.target.checked })} /><span /></label>
        </div>
        <div className="settings-row">
          <div><strong>Minimize when a game starts</strong><p>Keep the launcher in the taskbar during play.</p></div>
          <label className="switch"><input type="checkbox" aria-label="Minimize when a game starts" checked={settings.launchMinimizesLauncher} disabled={saving} onChange={(event) => void actions.saveSettings({ launchMinimizesLauncher: event.target.checked })} /><span /></label>
        </div>
        <div className="settings-row">
          <div><strong>Launcher sound effects</strong><p>Play subtle audio cues for deploys, installs, live lobbies, and winner reveals.</p></div>
          <label className="switch"><input type="checkbox" aria-label="Launcher sound effects" checked={settings.soundEffectsEnabled} disabled={saving} onChange={(event) => {
            const next = event.target.checked;
            setSoundEnabled(next);
            if (next) playSfx('vote');
            void actions.saveSettings({ soundEffectsEnabled: next });
          }} /><span /></label>
        </div>
      </section>
    </div>
  </>;
}
