import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Copy, ExternalLink, FolderOpen, Github, HardDrive, KeyRound, LogOut,
  RefreshCw, Settings2, ShieldCheck,
} from 'lucide-react';
import type { ConfigRepoRef, DeviceFlowStartResult } from '@shared/types/domain';
import { Button, ErrorBanner, Field, PageHeading, StatusPill } from '../components/ui';
import { useSnapshot } from '../state/AppContext';
import { dateLabel, messageFromError } from '../state/presentation';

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
  const isDemo = data.settings.demoModeEnabled || data.auth.mode === 'demo';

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
    if (token && await actions.signInWithPat(token)) notify('Signed in to GitHub.');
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
      <div><h2><Github size={19} /> GitHub authentication</h2>
        <p>{data.auth.authenticated && data.auth.user ? 'Connected as @' + data.auth.user.login : isDemo ? 'Using local demo projects.' : 'Connect your GitHub account to sync private repositories.'}</p></div>
      <StatusPill tone={isDemo ? 'amber' : data.auth.authenticated ? 'mint' : 'neutral'} dot>{isDemo ? 'Demo Mode' : data.auth.authenticated ? 'Connected' : 'Signed out'}</StatusPill>
    </div>
    <div className="settings-row">
      <div><strong>Demo Mode</strong><p>Use sample games and builds without a GitHub account.</p></div>
      <label className="switch"><input type="checkbox" aria-label="Demo Mode" checked={isDemo} disabled={busy || Boolean(attempt)} onChange={(event) => void actions.setDemoMode(event.target.checked)} /><span /></label>
    </div>
    {data.auth.authenticated && !isDemo && <div className="button-row">
      <Button disabled={Boolean(attempt)} busy={pending.has('auth')} onClick={() => void actions.signOut()}><LogOut /> Sign out</Button>
      {data.auth.user?.profileUrl && <Button variant="ghost" onClick={() => void actions.openExternal(data.auth.user!.profileUrl!)}><ExternalLink /> GitHub profile</Button>}
    </div>}
    {(!data.auth.authenticated || isDemo) && <>
      <div className="filter-tabs settings-tabs" role="group" aria-label="Sign-in method">
        <button type="button" className={method === 'pat' ? 'active' : undefined} aria-pressed={method === 'pat'} disabled={Boolean(attempt) || busy} onClick={() => setMethod('pat')}>Personal access token</button>
        <button type="button" className={method === 'device' ? 'active' : undefined} aria-pressed={method === 'device'} disabled={Boolean(attempt) || busy} onClick={() => setMethod('device')}>GitHub device flow</button>
      </div>
      {preview && <p className="muted">GitHub sign-in is available in the desktop app.</p>}
      {method === 'pat' ? <form className="stack auth-form" onSubmit={signIn}>
        <Field label="Personal access token">
          <input name="personalToken" autoComplete="off" type="password" spellCheck={false} required disabled={preview || busy} />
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
    <div className="security-note"><ShieldCheck size={18} /><p>The desktop app encrypts saved GitHub tokens with Electron’s OS-backed <code>safeStorage</code>. The renderer clears the token field as soon as you submit and keeps zero tokens in storage. {data.auth.storageBackend === 'memory' && 'The current credential store is memory-only.'}</p></div>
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
    const [owner, repo, branch, filePath] = ['owner', 'repo', 'branch', 'filePath'].map(field);
    if (!/^[a-z\d-]+$/i.test(owner) || !/^(?!\.{1,2}$)[a-z\d_.-]+$/i.test(repo) || !branch || !filePath) {
      setError('Enter a GitHub owner, repository name, branch, and configuration file path.');
      return;
    }
    setError('');
    await actions.saveSettings({ configRepo: { owner, repo, branch, filePath } });
  }
  return <section className="panel settings-panel">
    <div className="section-heading">
      <div><h2><Github size={18} /> Shared jam configuration</h2><p>Choose the GitHub repository that publishes your jam configuration.</p></div>
      <Button variant="secondary" busy={syncing} onClick={() => void actions.sync()}><RefreshCw /> Sync now</Button>
    </div>
    <form className="stack" onSubmit={save}>
      <div className="form-grid">
        <Field label="Owner"><input name="owner" required defaultValue={config?.owner} /></Field>
        <Field label="Repository"><input name="repo" required defaultValue={config?.repo} /></Field>
        <Field label="Branch"><input name="branch" required defaultValue={config?.branch ?? 'main'} /></Field>
        <Field label="File path"><input name="filePath" required defaultValue={config?.filePath ?? 'friday-builds.json'} /></Field>
      </div>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {data.syncStatus.state === 'error' && <ErrorBanner>{data.syncStatus.error ?? 'The repository could not sync.'}</ErrorBanner>}
      <div className="button-row split">
        <Button variant="primary" type="submit" busy={pending.has('settings')}>Save repository</Button>
        <p className="muted">Last synced {data.syncStatus.lastSyncedAt ? dateLabel(data.syncStatus.lastSyncedAt, true) : 'never'}</p>
      </div>
    </form>
  </section>;
}

export function SettingsView() {
  const { data, actions, pending } = useSnapshot();
  const settings = data.settings;
  const config = settings.configRepo;
  const saving = pending.has('settings');
  return <>
    <PageHeading title="Settings" description="GitHub access, sync, and local launcher preferences." />
    <div className="settings-grid">
      <GithubAuthentication />
      <ConfigRepository key={JSON.stringify(config)} config={config} />
      <section className="panel settings-panel">
        <div className="section-heading"><div><h2><HardDrive size={18} /> Install directory</h2><p>New game installations will use this folder.</p></div></div>
        <p className="folder-path">{settings.installRootDir}</p>
        <div className="button-row">
          <Button busy={saving} onClick={() => void actions.chooseInstallRoot()}><FolderOpen /> Choose folder</Button>
          <Button variant="ghost" onClick={() => void actions.openPath(settings.installRootDir)}>Open folder</Button>
        </div>
      </section>
      <section className="panel settings-panel">
        <div className="section-heading"><h2><Settings2 size={18} /> Launcher behavior</h2></div>
        <div className="settings-row">
          <div><strong>Check releases at startup</strong><p>Check GitHub for new builds when Friday Builds opens.</p></div>
          <label className="switch"><input type="checkbox" aria-label="Check releases at startup" checked={settings.autoCheckReleasesOnLaunch} disabled={saving} onChange={(event) => void actions.saveSettings({ autoCheckReleasesOnLaunch: event.target.checked })} /><span /></label>
        </div>
        <div className="settings-row">
          <div><strong>Minimize when a game starts</strong><p>Keep the launcher in the taskbar during play.</p></div>
          <label className="switch"><input type="checkbox" aria-label="Minimize when a game starts" checked={settings.launchMinimizesLauncher} disabled={saving} onChange={(event) => void actions.saveSettings({ launchMinimizesLauncher: event.target.checked })} /><span /></label>
        </div>
      </section>
    </div>
  </>;
}
