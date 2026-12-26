import type {
  IAuthService,
  IInstalledGamesStore,
  IJamBackendService,
  ISecretStore,
  ISettingsStore,
} from '@shared/contracts/services';

export interface CoreServicesOptions {
  userDataDir: string;
  defaultInstallRootDir: string;
  fixturesDir: string;
  secretStore: ISecretStore;
}

export interface CoreServices {
  settingsStore: ISettingsStore;
  installedGamesStore: IInstalledGamesStore;
  authService: IAuthService;
  jamService: IJamBackendService;
}

export function createCoreServices(_options: CoreServicesOptions): CoreServices {
  throw new Error('Core services not yet wired — implemented by Agent 2.');
}
