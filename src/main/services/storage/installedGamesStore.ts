import { join } from 'node:path';
import { z } from 'zod';
import type { IInstalledGamesStore } from '@shared/contracts/services';
import { releaseManifestSchema } from '@shared/schemas';
import type { InstalledGame } from '@shared/types/domain';
import { readJsonFile, SerialQueue, writeJsonFile } from './atomicJsonStore';

const installedGameSchema = z.object({
  gameId: z.string().min(1),
  version: z.string(),
  releaseTag: z.string(),
  installPath: z.string(),
  executablePath: z.string(),
  executableRelativePath: z.string(),
  manifest: releaseManifestSchema,
  installedAt: z.string(),
  lastPlayedAt: z.string().optional(),
  playTimeSeconds: z.number().finite().nonnegative().default(0),
  sizeBytes: z.number().finite().nonnegative(),
  archiveSha256: z.string().optional(),
});

export class InstalledGamesStore implements IInstalledGamesStore {
  private readonly filePath: string;
  private readonly writes = new SerialQueue();

  constructor(userDataDir: string) {
    this.filePath = join(userDataDir, 'installed-games.json');
  }

  async list(): Promise<InstalledGame[]> {
    return [...(await this.readRegistry()).values()];
  }

  async getMap(): Promise<Record<string, InstalledGame>> {
    return Object.fromEntries(await this.readRegistry());
  }

  async get(gameId: string): Promise<InstalledGame | null> {
    return (await this.readRegistry()).get(gameId) ?? null;
  }

  upsert(record: InstalledGame): Promise<void> {
    return this.writes.run(async () => {
      const registry = await this.readRegistry();
      registry.set(record.gameId, installedGameSchema.parse(record));
      await this.save(registry);
    });
  }

  remove(gameId: string): Promise<void> {
    return this.writes.run(async () => {
      const registry = await this.readRegistry();
      if (registry.delete(gameId)) await this.save(registry);
    });
  }

  recordPlaySession(gameId: string, durationSeconds: number): Promise<void> {
    return this.writes.run(async () => {
      if (!Number.isFinite(durationSeconds) || durationSeconds < 0) {
        throw new Error('Play time must be a finite, non-negative number of seconds.');
      }
      const registry = await this.readRegistry();
      const record = registry.get(gameId);
      if (record) {
        registry.set(gameId, installedGameSchema.parse({
          ...record,
          playTimeSeconds: record.playTimeSeconds + durationSeconds,
          lastPlayedAt: new Date().toISOString(),
        }));
        await this.save(registry);
      }
    });
  }

  private async readRegistry(): Promise<Map<string, InstalledGame>> {
    const stored = await readJsonFile(this.filePath);
    const registry = new Map<string, InstalledGame>();
    if (Array.isArray(stored)) {
      for (const entry of stored) {
        const parsed = installedGameSchema.safeParse(entry);
        if (parsed.success) registry.set(parsed.data.gameId, parsed.data);
      }
    }
    return registry;
  }

  private save(registry: Map<string, InstalledGame>): Promise<void> {
    return writeJsonFile(this.filePath, [...registry.values()]);
  }
}
