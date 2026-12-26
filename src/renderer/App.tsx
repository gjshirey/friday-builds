import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Activity, Archive, CalendarDays, Download, FolderGit2, Gamepad2, Layers,
  LibraryBig, LoaderCircle, Minus, RefreshCw, Settings, Square, Star, X,
} from 'lucide-react';
import { AppProvider, useApp, useSnapshot } from './state/AppContext';
import { dateLabel } from './state/presentation';
import { TransferProgress } from './components/Games';
import { DeployGameModal } from './components/DeployGameModal';
import { HostLobbyModal } from './components/LobbyModal';
import { Button, EmptyState, ErrorBanner, StatusPill, Toast } from './components/ui';
import { DashboardView } from './views/DashboardView';
import { WorkspacesView } from './views/WorkspacesView';
import { LibraryView } from './views/LibraryView';
import { VotingView } from './views/VotingView';
import { StarterKitsView } from './views/StarterKitsView';
import { SettingsView } from './views/SettingsView';
import './styles/index.css';

const navigation = [
  { key: 'dashboard', label: 'This Week', icon: CalendarDays },
  { key: 'library', label: 'Library', icon: LibraryBig },
  { key: 'voting', label: 'Voting', icon: Star },
  { key: 'kits', label: 'Starter Kits', icon: Layers },
  { key: 'settings', label: 'Settings', icon: Settings },
] as const;

type Route = { view: typeof navigation[number]['key'] | 'workspaces'; gameId?: string; jamId?: string; themeBallot?: boolean; request?: number };

function Emblem() {
  return <img src="./icon.png" width={26} height={26} alt="" aria-hidden="true" className="brand-emblem" />;
}

function Titlebar({ openSettings }: { openSettings: () => void }) {
  const { data, actions, pending, preview } = useApp();
  const auth = data?.auth;
  const sync = data?.syncStatus;
  const update = data?.launcherUpdate;
  const syncing = pending.has('sync') || sync?.state === 'syncing';
  const connected = auth?.mode === 'github' && auth.authenticated;
  const lastSynced = sync?.lastSyncedAt ? dateLabel(sync.lastSyncedAt, true) : 'Never';
  const showUpdate = update && (update.phase === 'available' || update.phase === 'downloading');
  return <header className="titlebar">
    <div className="brand"><Emblem /><span>Friday<span className="brand-accent"> Builds</span></span></div>
    <div className="titlebar-actions">
      {data && <>
        {showUpdate && <button className="titlebar-account" type="button" onClick={openSettings} aria-label="Launcher update available">
          <StatusPill tone="amber" dot>
            {update.phase === 'downloading'
              ? 'Updating ' + (update.downloadPercent ?? 0) + '%'
              : 'Update v' + update.latestVersion}
          </StatusPill>
        </button>}
        {connected && data.settings.configRepo && <button className="titlebar-sync" type="button" onClick={() => void actions.sync()} disabled={syncing} aria-label="Sync now" title={sync?.error ?? ('Last synced: ' + lastSynced)}>
          <RefreshCw size={14} className={syncing ? 'spin' : ''} />
          <span>{syncing ? 'Syncing…' : sync?.state === 'error' ? 'Sync failed' : sync?.lastSyncedAt ? 'Synced ' + lastSynced : 'Sync now'}</span>
        </button>}
        <button className="titlebar-account" type="button" onClick={openSettings} aria-label="GitHub connection settings">
          <StatusPill tone={connected ? 'mint' : 'neutral'} dot>{connected ? auth.user?.login ?? 'GitHub connected' : 'Working locally'}</StatusPill>
        </button>
      </>}
      <div className="window-controls" aria-label="Window controls">
        <button type="button" disabled={preview} onClick={() => void actions.window('minimize')} aria-label="Minimize window" title="Minimize"><Minus /></button>
        <button type="button" disabled={preview} onClick={() => void actions.window('maximize')} aria-label="Maximize or restore window" title="Maximize or restore"><Square /></button>
        <button type="button" disabled={preview} onClick={() => void actions.window('close')} aria-label="Close window" title="Close"><X /></button>
      </div>
    </div>
  </header>;
}

function ActivityWidget({ openGame }: { openGame: (gameId: string) => void }) {
  const { data, actions, pending } = useSnapshot();
  if (!data.activeDownloads.length && !data.runningGames.length) return null;
  return <div className="activity-widget">
    <div className="activity-title"><Activity size={15} /><span>Local activity</span></div>
    {data.activeDownloads.map((progress) => <div className="activity-item" key={progress.taskId}>
      <button className="activity-game text-button" type="button" onClick={() => openGame(progress.gameId)}>
        <Download size={14} />{data.config.games.find((game) => game.id === progress.gameId)?.title ?? progress.gameId}
      </button>
      <TransferProgress progress={progress} compact />
    </div>)}
    {data.runningGames.map((session) => <div className="activity-item running-item" key={session.gameId}>
      <div>
        <button className="activity-game text-button" type="button" onClick={() => openGame(session.gameId)}>
          <Gamepad2 size={15} />{data.config.games.find((game) => game.id === session.gameId)?.title ?? session.gameId}
        </button>
        <span className="running-label">Running</span>
      </div>
      <Button size="icon" variant="ghost" busy={pending.has('stop:' + session.gameId)} onClick={() => void actions.stop(session.gameId)} aria-label="Stop running game"><Square /></Button>
    </div>)}
  </div>;
}

function Shell() {
  const app = useApp();
  const [route, setRoute] = useState<Route>({ view: 'dashboard' });
  const [localOnly, setLocalOnly] = useState(false);
  const [deployment, setDeployment] = useState<{ jamId: string; gameId?: string }>();
  const [hostingLobby, setHostingLobby] = useState<{ gameId?: string }>();
  const main = useRef<HTMLElement>(null);
  const navigate = (next: Route) => setRoute((previous) => ({ ...next, request: (previous.request ?? 0) + 1 }));
  const openGame = (gameId: string) => navigate({ view: 'library', gameId });
  const openWorkspace = (gameId: string) => navigate({ view: 'workspaces', gameId });
  const openThisWeek = () => navigate({ view: 'dashboard' });
  const openSettings = () => navigate({ view: 'settings' });
  const openVoting = (jamId: string, gameId?: string) => navigate({ view: 'voting', jamId, gameId });
  const openDeploy = (jamId: string, gameId?: string) => setDeployment({ jamId, gameId });
  const openHostLobby = (gameId?: string) => setHostingLobby({ gameId });
  useLayoutEffect(() => { main.current?.scrollTo(0, 0); }, [route.request]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (document.querySelector('dialog[open]')) return;
      const shortcuts: Record<string, Route['view']> = {
        '1': 'dashboard',
        '2': 'library',
        '3': 'voting',
        '4': 'kits',
        '5': 'settings',
        '6': 'workspaces',
      };
      const nextView = shortcuts[event.key];
      if (nextView) {
        event.preventDefault();
        navigate({ view: nextView });
      } else if (event.key.toLowerCase() === 'r' && app.data?.auth.authenticated && app.data.settings.configRepo) {
        event.preventDefault();
        void app.actions.sync();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [app.actions, app.data]);

  const pages = {
    dashboard: <DashboardView openGame={openGame} openSettings={openSettings} openDeploy={openDeploy} openVoting={openVoting}
      openKits={() => navigate({ view: 'kits' })} openHostLobby={openHostLobby}
      openThemeBallot={() => navigate({ view: 'voting', themeBallot: true })}
      openLibrary={(jamId) => navigate({ view: 'library', jamId })} localOnly={localOnly} continueLocally={() => setLocalOnly(true)} />,
    workspaces: <WorkspacesView key={route.request} gameId={route.gameId} openLibrary={openGame} openDeploy={openDeploy} openThisWeek={openThisWeek} />,
    library: <LibraryView key={route.request} gameId={route.gameId} jamId={route.jamId} openWorkspace={openWorkspace} openDeploy={openDeploy} openVoting={openVoting} openThisWeek={openThisWeek} openHostLobby={openHostLobby} />,
    voting: <VotingView key={route.request} initialWeek={route.jamId} gameId={route.gameId} themeBallot={route.themeBallot} onWeekStarted={openThisWeek} />,
    kits: <StarterKitsView />,
    settings: <SettingsView />,
  };
  return <div className="app-shell">
    <Titlebar openSettings={openSettings} />
    <aside className="sidebar">
      <div className="sidebar-top">
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map(({ key, label, icon: Icon }, index) => <button
            type="button" key={key} className={route.view === key ? 'active' : undefined}
            aria-current={route.view === key ? 'page' : undefined}
            title={`${label} (Ctrl+${index + 1})`}
            onClick={() => navigate({ view: key })}
          ><Icon size={18} /><span>{label}</span></button>)}
        </nav>
        <nav className="primary-nav creator-nav" aria-label="Creator tools">
          <div className="sidebar-heading">Creator Tools</div>
          <button type="button" className={route.view === 'workspaces' ? 'active' : undefined}
            title="Workspaces (Ctrl+6)"
            aria-current={route.view === 'workspaces' ? 'page' : undefined} onClick={() => navigate({ view: 'workspaces' })}>
            <FolderGit2 size={18} /><span>Workspaces</span>
          </button>
        </nav>
      </div>
      <div className="sidebar-bottom">
        {app.data && <ActivityWidget openGame={openGame} />}
        <div className="sidebar-footer"><Archive size={13} /><span>{app.preview ? 'Browser preview' : 'Desktop launcher'}</span>{app.data && <span className="mono">v{app.data.appVersion}</span>}</div>
      </div>
    </aside>
    <main className="main-panel" ref={main}>
      <div className="page">
        {app.loading && <EmptyState icon={<LoaderCircle className="spin" />} title="Loading Friday Builds" />}
        {app.bootError && <ErrorBanner action={<Button size="small" onClick={app.retryBootstrap}>Retry</Button>}>{app.bootError}</ErrorBanner>}
        {app.data && pages[route.view]}
      </div>
    </main>
    <div className="toast-stack">{app.notices.map((notice) => <Toast key={notice.id} notice={notice} dismiss={app.dismiss} />)}</div>
    {app.data && deployment && <DeployGameModal {...deployment} close={() => setDeployment(undefined)} />}
    {app.data && hostingLobby && <HostLobbyModal initialGameId={hostingLobby.gameId} close={() => setHostingLobby(undefined)} />}
  </div>;
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
