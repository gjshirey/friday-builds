import type { FridayBuildsApi } from '@shared/ipc/channels';

declare global {
  interface Window {
    fridayBuilds?: FridayBuildsApi;
  }
}

export {};
