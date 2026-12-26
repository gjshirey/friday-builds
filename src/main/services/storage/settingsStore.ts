import { join } from 'node:path';
import type { ISettingsStore } from '@shared/contracts/services';
import { appSettingsSchema } from '@shared/schemas';
import type { AppSettings, ConfigRepoRef } from '@shared/types/domain';
import { readJsonFile, SerialQueue, writeJsonFile } from './atomicJsonStore';

export class SettingsStore implements ISettingsStore {
  private readonly filePath: string;
  private readonly defaults: AppSettings;
  private readonly writes = new SerialQueue();

  constructor(userDataDir: string, defaultInstallRootDir: string, defaultConfigRepo: ConfigRepoRef | null = null) {
    this.filePath = join(userDataDir, 'settings.json');
    this.defaults = appSettingsSchema.parse({
      installRootDir: defaultInstallRootDir,
      configRepo: defaultConfigRepo,
      launcherRepo: { owner: 'gjshirey', repo: 'friday-builds' },
      demoModeEnabled: false,
    });
  }

  async get(): Promise<AppSettings> {
    const stored = await readJsonFile(this.filePath);
    const parsed = appSettingsSchema.safeParse({ ...this.defaults, ...(stored as Partial<AppSettings>) });
    return parsed.success ? parsed.data : structuredClone(this.defaults);
  }

  update(patch: Partial<AppSettings>): Promise<AppSettings> {
    return this.writes.run(async () => this.save({ ...await this.get(), ...patch }));
  }

  setLocalProjectFolder(gameId: string, folderPath: string | null): Promise<AppSettings> {
    return this.writes.run(async () => {
      const settings = await this.get();
      const folders = new Map(Object.entries(settings.localProjectFolders));
      if (folderPath === null) {
        folders.delete(gameId);
      } else {
        folders.set(gameId, folderPath);
      }
      return this.save({ ...settings, localProjectFolders: Object.fromEntries(folders) });
    });
  }

  private async save(settings: AppSettings): Promise<AppSettings> {
    const validated = appSettingsSchema.parse(settings);
    await writeJsonFile(this.filePath, validated);
    return validated;
  }
}
