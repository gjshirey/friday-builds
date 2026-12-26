import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { IAuthService, ISecretStore, ISettingsStore } from '@shared/contracts/services';
import type { AuthMode, AuthSession, DeviceFlowPollResult, DeviceFlowStartResult } from '@shared/types/domain';
import { readJsonFile, SerialQueue, writeJsonFile } from '../storage/atomicJsonStore';
import type { GitHubClient } from './githubClient';

const TOKEN_KEY = 'github_access_token';
const DEVICE_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code';
const deviceStartSchema = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  verification_uri: z.literal('https://github.com/login/device'),
  expires_in: z.number().int().positive(),
  interval: z.number().int().positive(),
});
const tokenResponseSchema = z.object({
  access_token: z.string().min(1).optional(),
  scope: z.string().optional(),
  error: z.string().optional(),
  interval: z.number().int().positive().optional(),
});
const profileSchema = z.object({
  user: z.object({
    login: z.string().min(1),
    name: z.string(),
    avatarUrl: z.string().optional(),
    profileUrl: z.string().optional(),
  }),
  scopes: z.array(z.string()),
});

type Profile = z.output<typeof profileSchema>;

interface DeviceFlow {
  clientId: string;
  deviceCode: string;
  interval: number;
  expiresAt: number;
  nextPollAt: number;
}

export class AuthService implements IAuthService {
  private readonly profilePath: string;
  private readonly operations = new SerialQueue();
  private deviceFlow?: DeviceFlow;

  constructor(
    userDataDir: string,
    private readonly settings: ISettingsStore,
    private readonly secrets: ISecretStore,
    private readonly github: Pick<GitHubClient, 'getAuthenticatedUser'>,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {
    this.profilePath = join(userDataDir, 'github-profile.json');
  }

  getSession(): Promise<AuthSession> {
    return this.operations.run(async () => {
      if ((await this.settings.get()).demoModeEnabled) return this.session('demo');
      const token = await this.secrets.getSecret(TOKEN_KEY);
      return this.session('github', token ? await this.getProfile(token) : undefined);
    });
  }

  getToken(): Promise<string | null> {
    return this.operations.run(async () => {
      if ((await this.settings.get()).demoModeEnabled) return null;
      return this.secrets.getSecret(TOKEN_KEY);
    });
  }

  getGitHubCredentials(): Promise<{ token: string; login: string } | null> {
    return this.operations.run(async () => {
      if ((await this.settings.get()).demoModeEnabled) return null;
      const token = await this.secrets.getSecret(TOKEN_KEY);
      if (!token) return null;
      const profile = await this.getProfile(token);
      return profile ? { token, login: profile.user.login } : null;
    });
  }

  signInWithPat(token: string): Promise<AuthSession> {
    return this.operations.run(async () => {
      const trimmed = token.trim();
      if (!trimmed || /\s/.test(trimmed)) throw new Error('Enter a valid GitHub access token.');
      return this.completeSignIn(trimmed);
    });
  }

  startDeviceFlow(clientId: string): Promise<DeviceFlowStartResult> {
    return this.operations.run(async () => {
      const id = clientId.trim();
      if (!id) throw new Error('Enter a GitHub OAuth client ID.');
      const response = await this.postDeviceForm('/login/device/code', {
        client_id: id,
        scope: 'repo read:user',
      });
      const device = deviceStartSchema.safeParse(response);
      if (!device.success) {
        const disabled = (response as { error?: string } | null)?.error === 'device_flow_disabled';
        throw new Error(disabled
          ? 'Enable the device flow for your GitHub OAuth app.'
          : 'GitHub could not start device sign-in. Check your OAuth client ID.');
      }
      const { device_code, user_code, verification_uri, expires_in, interval } = device.data;
      this.deviceFlow = {
        clientId: id,
        deviceCode: device_code,
        interval,
        expiresAt: Date.now() + expires_in * 1000,
        nextPollAt: Date.now() + interval * 1000,
      };
      return { deviceCode: device_code, userCode: user_code, verificationUri: verification_uri, expiresIn: expires_in, interval };
    });
  }

  pollDeviceFlow(clientId: string, deviceCode: string): Promise<DeviceFlowPollResult> {
    return this.operations.run(async () => {
      const flow = this.deviceFlow;
      if (!flow || flow.clientId !== clientId.trim() || flow.deviceCode !== deviceCode) {
        return { status: 'error', error: 'Start a new GitHub device sign-in.' };
      }
      if (Date.now() >= flow.expiresAt) {
        this.deviceFlow = undefined;
        return { status: 'expired' };
      }
      if (Date.now() < flow.nextPollAt) return { status: 'pending' };
      flow.nextPollAt = Date.now() + flow.interval * 1000;

      try {
        const response = await this.postDeviceForm('/login/oauth/access_token', {
          client_id: flow.clientId,
          device_code: flow.deviceCode,
          grant_type: DEVICE_GRANT_TYPE,
        });
        const result = tokenResponseSchema.safeParse(response);
        if (!result.success) return { status: 'error', error: 'GitHub returned an invalid device sign-in response.' };
        const { access_token, scope, error, interval } = result.data;
        switch (error) {
          case 'authorization_pending':
            return { status: 'pending' };
          case 'slow_down':
            flow.interval = Math.max(flow.interval + 5, interval ?? 0);
            flow.nextPollAt = Date.now() + flow.interval * 1000;
            return { status: 'slow_down' };
          case 'expired_token':
            this.deviceFlow = undefined;
            return { status: 'expired' };
          case 'access_denied':
            this.deviceFlow = undefined;
            return { status: 'denied' };
          case undefined:
            if (access_token) {
              const scopes = scope?.split(',').map((entry) => entry.trim()).filter(Boolean);
              const session = await this.completeSignIn(access_token, scopes);
              return { status: 'authorized', session };
            }
        }
        this.deviceFlow = undefined;
        return { status: 'error', error: 'GitHub could not complete device sign-in. Check your OAuth client settings.' };
      } catch {
        return { status: 'error', error: 'Could not complete GitHub device sign-in. Try signing in again.' };
      }
    });
  }

  enableDemoMode(): Promise<AuthSession> {
    return this.clearSession('demo');
  }

  signOut(): Promise<AuthSession> {
    return this.clearSession('github');
  }

  private session(mode: AuthMode, profile?: Profile): AuthSession {
    return {
      authenticated: Boolean(profile),
      mode,
      user: profile?.user ?? null,
      scopes: profile?.scopes ?? [],
      storageBackend: this.secrets.isEncryptionAvailable() ? 'safeStorage' : 'memory',
    };
  }

  private async getProfile(token: string): Promise<Profile | undefined> {
    const stored = profileSchema.safeParse(await readJsonFile(this.profilePath));
    if (stored.success) return stored.data;
    try {
      const profile = profileSchema.parse(await this.github.getAuthenticatedUser(token));
      await writeJsonFile(this.profilePath, profile);
      return profile;
    } catch {
      return undefined;
    }
  }

  private async completeSignIn(token: string, oauthScopes: string[] = []): Promise<AuthSession> {
    const profile = profileSchema.parse(await this.github.getAuthenticatedUser(token));
    if (!profile.scopes.length) profile.scopes = oauthScopes;
    const previousToken = await this.secrets.getSecret(TOKEN_KEY);
    const previous = profileSchema.safeParse(await readJsonFile(this.profilePath));
    await this.secrets.setSecret(TOKEN_KEY, token);
    try {
      await writeJsonFile(this.profilePath, profile);
      await this.settings.update({ demoModeEnabled: false });
    } catch (error) {
      await this.secrets.deleteSecret(TOKEN_KEY);
      if (previous.success) await writeJsonFile(this.profilePath, previous.data);
      else await rm(this.profilePath, { force: true });
      if (previousToken) await this.secrets.setSecret(TOKEN_KEY, previousToken);
      throw error;
    }
    this.deviceFlow = undefined;
    return this.session('github', profile);
  }

  private clearSession(mode: AuthMode): Promise<AuthSession> {
    return this.operations.run(async () => {
      this.deviceFlow = undefined;
      await this.secrets.deleteSecret(TOKEN_KEY);
      await rm(this.profilePath, { force: true });
      await this.settings.update({ demoModeEnabled: mode === 'demo' });
      return this.session(mode);
    });
  }

  private async postDeviceForm(path: string, params: Record<string, string>): Promise<unknown> {
    try {
      const response = await this.fetchImpl(`https://github.com${path}`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params),
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      });
      return await response.json();
    } catch {
      throw new Error('Could not reach GitHub for device sign-in. Try again.');
    }
  }
}
