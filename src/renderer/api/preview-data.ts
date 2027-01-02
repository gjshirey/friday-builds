import type { AppBootstrapData } from '@shared/types/domain';

export function createPreviewData(): AppBootstrapData {
  return {
    auth: { authenticated: false, mode: 'github', user: null, scopes: [], storageBackend: 'memory' },
    settings: {
      installRootDir: 'C:\\Friday Builds\\Games', configRepo: null,
      launcherRepo: { owner: 'gjshirey', repo: 'friday-builds' }, githubOAuthClientId: '',
      syncIntervalMinutes: 15, localProjectFolders: {}, launchMinimizesLauncher: false,
      soundEffectsEnabled: true, demoModeEnabled: false, autoCheckReleasesOnLaunch: true,
    },
    syncStatus: { state: 'idle', source: 'cache', lastSyncedAt: null },
    config: {
      schemaVersion: 1, communityName: 'Friday Builds', updatedAt: new Date().toISOString(),
      activeJamId: null, developers: [], jams: [], games: [], votes: [], themeNominations: [], lobbies: [], comments: [],
    },
    installedGames: {}, activeDownloads: [], runningGames: [],
    launcherUpdate: { phase: 'idle', currentVersion: '0.1.0' },
    appVersion: '0.1.0', platform: 'browser',
  };
}
