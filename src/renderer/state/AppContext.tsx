import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  AddCommentInput, AddDevlogInput, AppBootstrapData, AppSettings, AuthSession, CastGameVoteInput, CreateJamInput,
  DeployGameBuildInput, HostLobbyInput, JamConfigDocument, RunningGameSession, ScaffoldStarterKitInput, SuggestThemeInput,
  ToggleCommentReactionInput, UpdateGameInput, UpdateJamInput,
} from '@shared/types/domain';
import { getClient, isPreview } from '../api/client';
import { playSfx, setSoundEnabled, type SfxKind } from '../utils/sfx';
import { isActiveDownload, messageFromError, voterIdFor } from './presentation';

export interface Notice {
  id: number;
  message: string;
  tone: 'error' | 'success' | 'info';
}

type SnapshotUpdate = (snapshot: AppBootstrapData) => AppBootstrapData;
type Execute = <T>(key: string, work: () => Promise<T>, options?: { success?: string; sfx?: SfxKind; reportError?: (message: string) => boolean }) => Promise<T | undefined>;

function createActions(
  api: ReturnType<typeof getClient>, apply: (change: SnapshotUpdate) => void, execute: Execute,
  notify: (message: string, tone?: Notice['tone']) => void, cancelledInstalls: Set<string>,
  setInstallError: (gameId: string, error: string | null) => void,
) {
  async function saveConfig(key: string, work: () => Promise<JamConfigDocument>, success: string, sfx?: SfxKind) {
    return execute(key, async () => {
      const config = await work();
      apply((snapshot) => ({ ...snapshot, config }));
      return config;
    }, { success, sfx });
  }
  async function saveSettings(work: () => Promise<AppSettings>) {
    const settings = await work();
    apply((snapshot) => ({ ...snapshot, settings }));
    return settings;
  }
  async function reloadAuth(auth: AuthSession) {
    apply((snapshot) => ({ ...snapshot, auth }));
    try {
      await saveSettings(() => api.settings.get());
      const result = await api.jam.syncAll(true);
      apply((snapshot) => ({ ...snapshot, ...result }));
      if (result.syncStatus.error) notify(result.syncStatus.error, 'error');
    } catch (error) {
      notify(messageFromError(error), 'error');
    }
    return auth;
  }
  async function pathAction(work: ReturnType<typeof api.app.openPath>) {
    const result = await work;
    if (!result.ok) throw new Error(result.error ?? 'The folder could not be opened.');
    return true;
  }
  return {
    sync: () => execute('sync', async () => {
      const result = await api.jam.syncAll(true);
      apply((snapshot) => ({ ...snapshot, ...result }));
      if (result.syncStatus.error) throw new Error(result.syncStatus.error);
      return result;
    }),
    window: (control: 'minimize' | 'maximize' | 'close') => execute('window-' + control, async () => {
      await ({ minimize: api.app.windowMinimize, maximize: api.app.windowMaximize, close: api.app.windowClose })[control]();
    }),
    openExternal: (url: string) => execute('external:' + url, () => api.app.openExternal(url)),
    openPath: (path: string) => execute('open-path:' + path, () => pathAction(api.app.openPath(path))),
    createJam: (input: CreateJamInput) => saveConfig('create-jam', () => api.jam.createJam(input), 'Week started.'),
    updateJam: (input: UpdateJamInput) => saveConfig('update-jam:' + input.jamId, () => api.jam.updateJam(input), 'Week saved.'),
    archiveJam: (id: string) => saveConfig('archive:' + id, () => api.jam.archiveJam(id), 'Week archived. Its games are in the Library.'),
    updateGame: (input: UpdateGameInput) => saveConfig('edit:' + input.gameId, () => api.jam.updateGame(input), 'Workspace saved.'),
    addDevlog: (input: AddDevlogInput) => saveConfig('devlog:' + input.gameId, () => api.jam.addDevlog(input), 'Devlog posted.'),
    castGameVote: (input: CastGameVoteInput) => saveConfig('vote:' + input.gameId, () => api.voting.castGameVote(input), 'Vote saved.', 'vote'),
    suggestTheme: (input: SuggestThemeInput) => saveConfig('suggest-theme', () => api.voting.suggestTheme(input), 'Theme pitched.', 'vote'),
    toggleThemeVote: (id: string) => saveConfig('theme-vote:' + id, () => api.voting.toggleThemeVote(id), '', 'vote'),
    removeThemeNomination: (id: string) => saveConfig('theme-vote:' + id, () => api.voting.removeThemeNomination(id), 'Theme removed.'),
    revealJamResults: (jamId: string) => saveConfig('reveal:' + jamId, () => api.voting.revealResults(jamId), 'Voting results revealed!', 'reveal'),
    getNetworkInfo: () => api.lobbies.getNetworkInfo(),
    openLobby: (input: HostLobbyInput) => execute('lobby-open', async () => {
      const result = await api.lobbies.open(input);
      apply((snapshot) => ({ ...snapshot, config: result.config }));
      return result;
    }, { success: 'Live lobby opened! Friends can now join.', sfx: 'lobby' }),
    closeLobby: (lobbyId: string) => saveConfig('lobby-close:' + lobbyId, () => api.lobbies.close(lobbyId), 'Lobby closed.'),
    joinLobby: (lobbyId: string) => execute('lobby-join:' + lobbyId, () => api.lobbies.join(lobbyId), { success: 'Joining lobby…' }),
    addComment: (input: AddCommentInput) => saveConfig(
      'comment-add:' + (input.gameId ?? input.jamId),
      () => api.comments.add(input),
      'Comment posted.',
      'vote',
    ),
    toggleCommentReaction: (input: ToggleCommentReactionInput) => saveConfig(
      'comment-react:' + input.commentId + ':' + input.reaction,
      () => api.comments.toggleReaction(input),
      '',
    ),
    deleteComment: (commentId: string) => saveConfig(
      'comment-del:' + commentId,
      () => api.comments.delete(commentId),
      'Comment deleted.',
    ),
    selectFolder: () => api.app.selectFolder('Choose your game build folder'),
    selectZipFile: () => api.app.selectZipFile('Choose your game ZIP'),
    selectImageFile: () => api.app.selectImageFile('Choose cover artwork'),
    inspectBuildSource: (path: string) => api.deploy.inspectSource(path),
    deployGameBuild: (input: DeployGameBuildInput, onError: (message: string) => void) => execute('deploy', async () => {
      const result = await api.deploy.publishBuild(input);
      apply((snapshot) => ({ ...snapshot, config: result.config }));
      return result;
    }, { success: 'Build published.', sfx: 'deploy', reportError: (message) => { onError(message); return false; } }),
    refreshGame: (id: string) => execute('refresh:' + id, async () => {
      const game = await api.jam.refreshGameActivity(id);
      apply((snapshot) => ({
        ...snapshot, config: {
          ...snapshot.config, games: snapshot.config.games.map((item) => item.id === id ? {
            ...item, recentCommits: game.recentCommits, latestRelease: game.latestRelease, releases: game.releases,
          } : item),
        },
      }));
      return game;
    }, { success: 'Commits and releases refreshed.' }),
    saveSettings: (patch: Partial<AppSettings>) => execute('settings', () => saveSettings(() => api.settings.update(patch)), { success: 'Settings saved.' }),
    chooseInstallRoot: () => execute('settings', async () => {
      const path = await api.app.selectFolder('Choose the game install directory');
      if (path) {
        const settings = await saveSettings(() => api.settings.update({ installRootDir: path }));
        notify('Install directory saved.');
        return settings;
      }
    }),
    setLocalFolder: (id: string, remove = false) => execute('local-folder:' + id, async () => {
      const path = remove ? null : await api.app.selectFolder('Choose the local project folder');
      if (path || remove) {
        const settings = await saveSettings(() => api.settings.setLocalProjectFolder(id, path));
        apply((snapshot) => ({
          ...snapshot, config: {
            ...snapshot.config, games: snapshot.config.games.map((game) => game.id === id
              ? { ...game, localFolderPath: settings.localProjectFolders[id] } : game),
          },
        }));
        notify(remove ? 'Project folder unlinked.' : 'Project folder linked.');
        return settings;
      }
    }),
    connectGitHub: (token: string) => execute('auth', async () => {
      try {
        return await reloadAuth(await api.auth.signInWithPat(token));
      } catch (error) {
        const message = messageFromError(error);
        throw new Error(message.includes(token) ? 'GitHub rejected the sign-in attempt.' : message);
      }
    }),
    signOut: () => execute('auth', async () => reloadAuth(await api.auth.signOut())),
    startDeviceFlow: (clientId: string) => execute('device-start', () => api.auth.startDeviceFlow(clientId)),
    pollDeviceFlow: (clientId: string, deviceCode: string) => api.auth.pollDeviceFlow(clientId, deviceCode),
    finishDeviceFlow: (auth: AuthSession) => execute('auth', () => reloadAuth(auth)),
    install: (id: string, releaseTag?: string) => execute('install:' + id, async () => {
      cancelledInstalls.delete(id);
      setInstallError(id, null);
      const installed = await api.library.installGame({ gameId: id, releaseTag });
      apply((snapshot) => ({
        ...snapshot, installedGames: { ...snapshot.installedGames, [id]: installed },
        activeDownloads: snapshot.activeDownloads.filter((item) => item.gameId !== id),
      }));
      return installed;
    }, {
      success: 'Build installed.',
      sfx: 'install',
      reportError: (message) => {
        if (cancelledInstalls.delete(id) || /\bcancell?ed\b/i.test(message)) return false;
        setInstallError(id, message);
        return true;
      },
    }),
    cancel: (id: string) => execute('cancel:' + id, async () => {
      cancelledInstalls.add(id);
      try {
        await api.library.cancelDownload(id);
        notify('Installation cancelled.', 'info');
      } catch (error) {
        cancelledInstalls.delete(id);
        throw error;
      }
    }),
    launch: (id: string) => execute('launch:' + id, async () => {
      // Running sessions are updated by the IPC event, including games that exit immediately.
      return api.library.launchGame(id);
    }),
    stop: (id: string) => execute('stop:' + id, () => api.library.stopGame(id)),
    uninstall: (id: string) => execute('uninstall:' + id, async () => {
      await api.library.uninstallGame(id);
      apply((snapshot) => {
        const installedGames = { ...snapshot.installedGames };
        delete installedGames[id];
        return { ...snapshot, installedGames };
      });
      setInstallError(id, null);
      return true;
    }, { success: 'Build uninstalled.' }),
    openInstallFolder: (id: string) => execute('install-folder:' + id, () => pathAction(api.library.openInstallFolder(id))),
    clearInstallError: (id: string) => setInstallError(id, null),
    checkLauncherUpdate: () => execute('updater-check', async () => {
      const state = await api.updater.checkForUpdates();
      apply((snapshot) => ({ ...snapshot, launcherUpdate: state }));
      if (state.phase === 'available' && state.latestVersion) {
        notify('Friday Builds v' + state.latestVersion + ' is available.', 'info');
      } else if (state.phase === 'up-to-date') {
        notify('Friday Builds is up to date.', 'info');
      } else if (state.phase === 'error' && state.error) {
        notify(state.error, 'error');
      }
      return state;
    }),
    installLauncherUpdate: () => execute('updater-install', async () => {
      await api.updater.downloadAndInstall();
      notify('Starting installer…', 'info');
    }),
    listStarterKits: () => api.kits.list(),
    scaffoldStarterKit: (input: ScaffoldStarterKitInput) => execute('kit-scaffold', () => api.kits.scaffold(input), {
      success: 'Starter project created with AGENT.md.',
    }),
  };
}

interface AppState {
  data: AppBootstrapData | null;
  loading: boolean;
  bootError: string | null;
  retryBootstrap: () => void;
  preview: boolean;
  pending: ReadonlySet<string>;
  actions: ReturnType<typeof createActions>;
  installErrors: Record<string, string>;
  notices: Notice[];
  notify: (message: string, tone?: Notice['tone']) => void;
  dismiss: (id: number) => void;
}

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const api = useMemo(getClient, []);
  const [data, setData] = useState<AppBootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const inFlight = useRef(new Set<string>());
  const cancelledInstalls = useRef(new Set<string>());
  const [installErrors, setInstallErrors] = useState<Record<string, string>>({});
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticeId = useRef(0);

  const dismiss = useCallback((id: number) => setNotices((items) => items.filter((item) => item.id !== id)), []);
  const notify = useCallback((message: string, tone: Notice['tone'] = 'success') => {
    const item = { id: ++noticeId.current, message, tone };
    setNotices((items) => [...items.slice(-2), item]);
  }, []);
  const setInstallError = useCallback((gameId: string, error: string | null) => {
    setInstallErrors((previous) => {
      const next = { ...previous };
      if (error) next[gameId] = error;
      else delete next[gameId];
      return next;
    });
  }, []);
  const apply = useCallback((change: SnapshotUpdate) => setData((previous) => previous ? change(previous) : previous), []);
  const seenLobbyIds = useRef<Set<string> | null>(null);
  const currentVoterId = useRef<string>('local-player');

  useEffect(() => {
    setSoundEnabled(data?.settings.soundEffectsEnabled ?? true);
    if (data) currentVoterId.current = voterIdFor(data.auth);
  }, [data]);

  useEffect(() => {
    let live = true;
    let ready = false;
    const earlyEvents: SnapshotUpdate[] = [];
    const downloadTasks = new Map<string, string>();
    let knownRunning: RunningGameSession[] | undefined;
    const applyEvent = (change: SnapshotUpdate) => {
      if (ready) apply(change);
      else earlyEvents.push(change);
    };
    const unsubscribers = [
      api.events.onConfigUpdated((config) => {
        if (seenLobbyIds.current) {
          for (const lobby of config.lobbies ?? []) {
            if (!seenLobbyIds.current.has(lobby.id) && lobby.hostId !== currentVoterId.current) {
              notify(`${lobby.hostName} opened a Live Lobby for ${lobby.gameTitle}!`, 'info');
              playSfx('lobby');
            }
          }
          seenLobbyIds.current = new Set((config.lobbies ?? []).map((lobby) => lobby.id));
        }
        applyEvent((snapshot) => ({ ...snapshot, config }));
      }),
      api.events.onSyncStatusChanged((syncStatus) => applyEvent((snapshot) => ({ ...snapshot, syncStatus }))),
      api.events.onLauncherUpdateChanged((launcherUpdate) => applyEvent((snapshot) => ({ ...snapshot, launcherUpdate }))),
      api.events.onRunningGamesChanged((runningGames) => {
        const stopped = knownRunning?.filter((session) => !runningGames.some((current) => current.gameId === session.gameId)) ?? [];
        knownRunning = runningGames;
        applyEvent((snapshot) => ({ ...snapshot, runningGames }));
        if (!stopped.length) return;
        void api.library.listInstalled().then((installed) => {
          if (!live) return;
          const updates = new Map(installed.map((game) => [game.gameId, game]));
          applyEvent((snapshot) => {
            const installedGames = { ...snapshot.installedGames };
            for (const { gameId } of stopped) {
              const record = installedGames[gameId];
              const updated = updates.get(gameId);
              if (record && updated && record.installedAt === updated.installedAt
                && (updated.lastPlayedAt ?? '') >= (record.lastPlayedAt ?? '')) {
                installedGames[gameId] = updated;
              }
            }
            return { ...snapshot, installedGames };
          });
        }).catch((error: unknown) => { if (live) notify(messageFromError(error), 'error'); });
      }),
      api.events.onDownloadProgress((progress) => {
        downloadTasks.set(progress.gameId, progress.taskId);
        applyEvent((snapshot) => {
          const activeDownloads = snapshot.activeDownloads.filter((item) => item.gameId !== progress.gameId);
          if (isActiveDownload(progress)) activeDownloads.push(progress);
          return { ...snapshot, activeDownloads };
        });
        if (progress.phase === 'failed') setInstallError(progress.gameId, progress.error ?? progress.message ?? 'Installation failed.');
        if (progress.phase === 'completed' && !inFlight.current.has('install:' + progress.gameId)) {
          void api.library.listInstalled().then((installed) => {
            if (!live || downloadTasks.get(progress.gameId) !== progress.taskId) return;
            const game = installed.find((item) => item.gameId === progress.gameId);
            if (game && !inFlight.current.has('uninstall:' + game.gameId)) {
              applyEvent((snapshot) => ({ ...snapshot, installedGames: { ...snapshot.installedGames, [game.gameId]: game } }));
            }
          }).catch((error: unknown) => { if (live) notify(messageFromError(error), 'error'); });
        }
      }),
    ];
    api.app.getBootstrap().then((snapshot) => {
      if (!live) return;
      ready = true;
      const next = earlyEvents.reduce((current, change) => change(current), snapshot);
      knownRunning = next.runningGames;
      seenLobbyIds.current = new Set((next.config.lobbies ?? []).map((lobby) => lobby.id));
      currentVoterId.current = voterIdFor(next.auth);
      setData(next);
    }).catch((error: unknown) => {
      if (live) setBootError(messageFromError(error));
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => {
      live = false;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [api, apply, attempt, notify, setInstallError]);

  const retryBootstrap = () => {
    setLoading(true);
    setBootError(null);
    setAttempt((previous) => previous + 1);
  };
  const execute = useCallback<Execute>(async (key, work, options) => {
    if (inFlight.current.has(key)) return undefined;
    inFlight.current.add(key);
    setPending(new Set(inFlight.current));
    try {
      const result = await work();
      if (options?.sfx) playSfx(options.sfx);
      if (options?.success) notify(options.success);
      return result;
    } catch (error) {
      const message = messageFromError(error);
      if (options?.reportError?.(message) ?? true) notify(message, 'error');
      return undefined;
    } finally {
      inFlight.current.delete(key);
      setPending(new Set(inFlight.current));
    }
  }, [notify]);
  const actions = useMemo(
    () => createActions(api, apply, execute, notify, cancelledInstalls.current, setInstallError),
    [api, apply, execute, notify, setInstallError],
  );

  return (
    <AppContext.Provider value={{ data, loading, bootError, retryBootstrap, preview: isPreview(), pending, actions, installErrors, notices, notify, dismiss }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const app = useContext(AppContext);
  if (!app) throw new Error('Friday Builds context is unavailable.');
  return app;
}

export function useSnapshot() {
  const app = useApp();
  if (!app.data) throw new Error('Friday Builds has not loaded yet.');
  return { ...app, data: app.data };
}
