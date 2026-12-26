import path from 'node:path';
import type {
  IAuthService,
  IInstalledGamesStore,
  IJamBackendService,
  ISecretStore,
  ISettingsStore,
} from '@shared/contracts/services';
import type { ConfigRepoRef } from '@shared/types/domain';
import { AuthService } from './github/authService';
import { GitHubClient } from './github/githubClient';
import { JamService } from './jam/jamService';
import { InstalledGamesStore } from './storage/installedGamesStore';
import { MetadataCacheStore } from './storage/metadataCacheStore';
import { SettingsStore } from './storage/settingsStore';

export interface CoreServicesOptions {
  userDataDir: string;
  defaultInstallRootDir: string;
  defaultConfigRepo?: ConfigRepoRef | null;
  localBuildsDir?: string;
  secretStore: ISecretStore;
}

export interface CoreServices {
  settingsStore: ISettingsStore;
  installedGamesStore: IInstalledGamesStore;
  authService: IAuthService;
  jamService: IJamBackendService;
  localBuildsDir: string;
}

export function createCoreServices(options: CoreServicesOptions): CoreServices {
  const {
    userDataDir,
    defaultInstallRootDir,
    defaultConfigRepo = null,
    secretStore,
    localBuildsDir = path.join(userDataDir, 'local-builds'),
  } = options;
  const settingsStore = new SettingsStore(userDataDir, defaultInstallRootDir, defaultConfigRepo);
  const installedGamesStore = new InstalledGamesStore(userDataDir);
  const github = new GitHubClient();
  const authService = new AuthService(userDataDir, settingsStore, secretStore, github);
  const cache = new MetadataCacheStore(userDataDir);
  const jamService = new JamService(settingsStore, authService, github, cache, localBuildsDir);
  return { settingsStore, installedGamesStore, authService, jamService, localBuildsDir };
}
