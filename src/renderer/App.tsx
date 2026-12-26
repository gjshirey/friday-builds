import { useLayoutEffect, useRef, useState } from 'react';
import {
  Activity, Archive, CalendarDays, Columns2, Download, FolderGit2, Gamepad2, LayoutDashboard,
  LibraryBig, LoaderCircle, Minus, RefreshCw, Settings, Square, X,
} from 'lucide-react';
import { AppProvider, useApp, useSnapshot } from './state/AppContext';
import { dateLabel } from './state/presentation';
import { TransferProgress } from './components/Games';
import { Button, EmptyState, ErrorBanner, StatusPill, Toast } from './components/ui';
import { DashboardView } from './views/DashboardView';
import { WorkspacesView } from './views/WorkspacesView';
import { LibraryView } from './views/LibraryView';
import { JamManagerView } from './views/JamManagerView';
import { SettingsView } from './views/SettingsView';
import './styles/index.css';

const navigation = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'workspaces', label: 'Workspaces', icon: FolderGit2 },
  { key: 'library', label: 'Game Library', icon: LibraryBig },
  { key: 'jams', label: 'Jam Manager', icon: CalendarDays },
  { key: 'settings', label: 'Settings', icon: Settings },
] as const;

type Route = { view: typeof navigation[number]['key']; gameId?: string; jamId?: string; request?: number };

function Emblem() {
  return <svg viewBox="0 0 30 30" width="25" height="25" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="28" height="28" rx="7" fill="#211912" stroke="#51341f" />
    <path d="M16.7 5.7 8.5 17h5.9l-1.2 7.3L22 12.6h-6z" fill="#f5b041" />
  </svg>;
}

function Titlebar({ openSettings }: { openSettings: () => void }) {
  const { data, actions, pending, preview } = useApp();
  const auth = data?.auth;
  const sync = data?.syncStatus;
  const syncing = pending.has('sync') || sync?.state === 'syncing';
  const demo = auth?.mode === 'demo' || Boolean(data?.settings.demoModeEnabled);
  const lastSynced = sync?.lastSyncedAt ? dateLabel(sync.lastSyncedAt, true) : 'Never';
  return <header className="titlebar">
    <div className="brand"><Emblem /><span>Friday<span className="brand-accent"> Builds</span></span></div>
    <div className="titlebar-actions">
      {data && <>
        <button className="titlebar-sync" type="button" onClick={() => void actions.sync()} disabled={syncing} aria-label="Sync now" title={sync?.error ?? ('Last synced: ' + lastSynced)}>
          <RefreshCw size={14} className={syncing ? 'spin' : ''} />
          <span>{syncing ? 'Syncing…' : sync?.state === 'error' ? 'Sync failed' : sync?.lastSyncedAt ? 'Synced ' + lastSynced : 'Sync now'}</span>
        </button>
        <button className="titlebar-account" type="button" onClick={openSettings} aria-label="Authentication settings">
          <StatusPill tone={demo ? 'amber' : auth?.authenticated ? 'mint' : 'neutral'} dot>{demo ? 'Demo Mode' : auth?.user?.login ?? (auth?.authenticated ? 'GitHub connected' : 'Signed out')}</StatusPill>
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
  return <div className="activity-widget">
    <div className="activity-title"><Activity size={15} /><span>Local activity</span></div>
    {!data.activeDownloads.length && !data.runningGames.length && <p>No active downloads or games</p>}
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
  const main = useRef<HTMLElement>(null);
  const openGame = (gameId: string) => setRoute((previous) => ({ view: 'library', gameId, request: (previous.request ?? 0) + 1 }));
  const workspace = (gameId: string) => setRoute({ view: 'workspaces', gameId });
  useLayoutEffect(() => { main.current?.scrollTo(0, 0); }, [route.view]);

  const pages = {
    dashboard: <DashboardView openGame={openGame} openWorkspace={workspace} openJamManager={() => setRoute({ view: 'jams' })} openLibrary={(jamId) => setRoute({ view: 'library', jamId })} />,
    workspaces: <WorkspacesView key={route.gameId ?? 'all'} gameId={route.gameId} openLibrary={openGame} />,
    library: <LibraryView key={route.request ?? route.jamId ?? 'all'} gameId={route.gameId} jamId={route.jamId} openWorkspace={workspace} />,
    jams: <JamManagerView />,
    settings: <SettingsView />,
  };
  return <div className="app-shell">
    <Titlebar openSettings={() => setRoute({ view: 'settings' })} />
    <aside className="sidebar">
      <div className="sidebar-top">
        <div className="sidebar-heading"><Columns2 size={14} /><span>Launcher</span></div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map(({ key, label, icon: Icon }) => <button
            type="button" key={key} className={route.view === key ? 'active' : undefined}
            aria-current={route.view === key ? 'page' : undefined}
            onClick={() => setRoute({ view: key })}
          ><Icon size={18} /><span>{label}</span></button>)}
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
  </div>;
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
