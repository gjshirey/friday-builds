import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { safeStorage } from 'electron';
import { z } from 'zod';
import type { ISecretStore } from '@shared/contracts/services';

const encryptedValues = z.record(z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/));

export class ElectronSecretStore implements ISecretStore {
  private readonly filePath: string;
  private readonly memory = new Map<string, string>();
  private pending: Promise<unknown> = Promise.resolve();

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'secrets.enc.json');
  }

  isEncryptionAvailable(): boolean {
    return safeStorage.isEncryptionAvailable()
      && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
  }

  getSecret(key: string): Promise<string | null> {
    return this.enqueue(async () => {
      if (this.memory.has(key) || !this.isEncryptionAvailable()) return this.memory.get(key) ?? null;
      const values = await this.readEncrypted();
      const value = values.get(key);
      return value ? safeStorage.decryptString(Buffer.from(value, 'base64')) : null;
    });
  }

  setSecret(key: string, value: string): Promise<void> {
    return this.enqueue(async () => {
      if (!this.isEncryptionAvailable()) {
        this.memory.set(key, value);
        return;
      }
      const values = await this.readEncrypted();
      values.set(key, safeStorage.encryptString(value).toString('base64'));
      await this.writeEncrypted(values);
      this.memory.delete(key);
    });
  }

  deleteSecret(key: string): Promise<void> {
    return this.enqueue(async () => {
      this.memory.delete(key);
      if (!this.isEncryptionAvailable()) return;
      const values = await this.readEncrypted();
      if (values.delete(key)) await this.writeEncrypted(values);
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.catch(() => undefined);
    return result;
  }

  private async readEncrypted() {
    try {
      const contents = await readFile(this.filePath, 'utf8');
      return new Map(Object.entries(encryptedValues.parse(JSON.parse(contents))));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return new Map<string, string>();
    }
  }

  private async writeEncrypted(values: Map<string, string>) {
    const temporary = `${this.filePath}.${randomUUID()}.tmp`;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      await writeFile(temporary, JSON.stringify(Object.fromEntries(values)), { flag: 'wx', mode: 0o600 });
      await rename(temporary, this.filePath);
    } finally {
      await rm(temporary, { force: true });
    }
  }
}
