import { join } from 'node:path';
import { z } from 'zod';
import { jamConfigDocumentSchema } from '@shared/schemas';
import type { JamConfigDocument, SyncStatus } from '@shared/types/domain';
import { readJsonFile, SerialQueue, writeJsonFile } from './atomicJsonStore';

const syncStatusSchema = z.object({
  state: z.enum(['idle', 'syncing', 'success', 'error']),
  lastSyncedAt: z.string().nullable(),
  source: z.enum(['github', 'cache', 'demo']),
  error: z.string().optional(),
});

const cachedGitHubConfigSchema = z.object({
  config: jamConfigDocumentSchema,
  activity: jamConfigDocumentSchema,
  sha: z.string(),
  syncStatus: syncStatusSchema,
});

const metadataCacheSchema = z.object({
  demo: z.object({ config: jamConfigDocumentSchema, syncStatus: syncStatusSchema }).optional(),
  github: z.record(z.string(), cachedGitHubConfigSchema).default({}),
  etags: z.record(z.string(), z.string()).default({}),
});

type CachedGitHubConfig = z.output<typeof cachedGitHubConfigSchema>;

export class MetadataCacheStore {
  private readonly filePath: string;
  private readonly writes = new SerialQueue();

  constructor(userDataDir: string) {
    this.filePath = join(userDataDir, 'metadata-cache.json');
  }

  async getDemo() {
    return (await this.read()).demo;
  }

  saveDemo(config: JamConfigDocument, syncStatus: SyncStatus): Promise<void> {
    return this.writes.run(async () => {
      const stored = await this.read();
      stored.demo = { config, syncStatus };
      await writeJsonFile(this.filePath, stored);
    });
  }

  async getGitHub(key: string): Promise<(CachedGitHubConfig & { etag?: string }) | undefined> {
    const stored = await this.read();
    const cached = stored.github[key];
    return cached ? { ...cached, etag: stored.etags[key] } : undefined;
  }

  saveGitHub(key: string, cached: CachedGitHubConfig, etag?: string): Promise<void> {
    return this.writes.run(async () => {
      const stored = await this.read();
      const { config, activity, sha, syncStatus } = cached;
      stored.github[key] = { config, activity, sha, syncStatus };
      delete stored.etags[key];
      if (etag) stored.etags[key] = etag;
      await writeJsonFile(this.filePath, stored);
    });
  }

  private async read() {
    const parsed = metadataCacheSchema.safeParse(await readJsonFile(this.filePath));
    return parsed.success ? parsed.data : metadataCacheSchema.parse({});
  }
}
