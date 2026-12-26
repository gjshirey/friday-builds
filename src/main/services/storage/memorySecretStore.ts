import type { ISecretStore } from '@shared/contracts/services';

export class MemorySecretStore implements ISecretStore {
  private readonly secrets = new Map<string, string>();

  isEncryptionAvailable(): boolean {
    return false;
  }

  async getSecret(key: string): Promise<string | null> {
    return this.secrets.get(key) ?? null;
  }

  async setSecret(key: string, value: string): Promise<void> {
    this.secrets.set(key, value);
  }

  async deleteSecret(key: string): Promise<void> {
    this.secrets.delete(key);
  }
}
