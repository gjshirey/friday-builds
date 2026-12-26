import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@main/services/github/authService';
import { GitHubClient } from '@main/services/github/githubClient';
import { MemorySecretStore } from '@main/services/storage/memorySecretStore';
import { SettingsStore } from '@main/services/storage/settingsStore';

const pat = 'github_pat_unit_test';
const oauthToken = 'gho_unit_test';
const profile = { login: 'alexchen-dev', name: 'Alex Chen' };
const deviceStart = {
  device_code: 'device-code-value',
  user_code: 'ABCD-EFGH',
  verification_uri: 'https://github.com/login/device',
  expires_in: 900,
  interval: 5,
};
let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'friday-builds-auth-'));
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(root, { recursive: true, force: true });
});

function setup(fetchImpl: typeof fetch) {
  const settings = new SettingsStore(root, join(root, 'games'));
  const secrets = new MemorySecretStore();
  const github = new GitHubClient(fetchImpl);
  const auth = new AuthService(root, settings, secrets, github, fetchImpl);
  return { auth, settings, secrets, github };
}

async function expectNoTokensOnDisk() {
  for (const filename of await readdir(root)) {
    const text = await readFile(join(root, filename), 'utf8');
    expect(text).not.toContain(pat);
    expect(text).not.toContain(oauthToken);
  }
}

describe('AuthService', () => {
  it('validates and remembers a PAT via the secret store and persists only its profile', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json(profile, { headers: { 'x-oauth-scopes': 'repo, read:user' } }));
    const { auth, settings, secrets, github } = setup(fetchImpl);
    expect(await auth.getSession()).toMatchObject({ mode: 'github', authenticated: false });
    const session = await auth.signInWithPat(`  ${pat}  `);
    expect(session).toMatchObject({ user: profile, mode: 'github', authenticated: true, scopes: ['repo', 'read:user'], storageBackend: 'memory' });
    expect(JSON.stringify(session)).not.toContain(pat);
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.github.com/user');
    expect(new Headers(fetchImpl.mock.calls[0][1]?.headers).get('Authorization')).toBe(`Bearer ${pat}`);
    expect(await secrets.getSecret('github_access_token')).toBe(pat);
    expect(await auth.getToken()).toBe(pat);
    expect((await settings.get()).demoModeEnabled).toBe(false);
    expect(await new AuthService(root, settings, secrets, github).getSession()).toEqual(session);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await new AuthService(root, settings, new MemorySecretStore(), github).getSession()).toMatchObject({
      user: null, mode: 'github', authenticated: false,
    });
    await expectNoTokensOnDisk();
  });

  it('rejects invalid credentials without persisting them or changing modes', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ message: pat }, { status: 401 }));
    const { auth, secrets } = setup(fetchImpl);
    await expect(auth.signInWithPat(' ')).rejects.toThrow('Enter a valid');
    await expect(auth.signInWithPat(pat)).rejects.toThrow('GitHub rejected the credentials');
    expect(await secrets.getSecret('github_access_token')).toBeNull();
    expect(await auth.getSession()).toMatchObject({ mode: 'github', authenticated: false });
    expect(await readdir(root)).toEqual([]);
  });

  it('starts device flow, honors interval and slow-down responses, and exchanges the code for a session', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(deviceStart))
      .mockResolvedValueOnce(Response.json({ error: 'authorization_pending' }))
      .mockResolvedValueOnce(Response.json({ error: 'slow_down', interval: 10 }))
      .mockResolvedValueOnce(Response.json({ access_token: oauthToken, scope: 'repo,read:user' }))
      .mockResolvedValueOnce(Response.json(profile));
    const { auth, secrets } = setup(fetchImpl);
    const flow = await auth.startDeviceFlow('client-id');
    expect(flow).toEqual({
      deviceCode: deviceStart.device_code,
      userCode: deviceStart.user_code,
      verificationUri: 'https://github.com/login/device',
      expiresIn: 900,
      interval: 5,
    });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://github.com/login/device/code');
    const start = new URLSearchParams(String(fetchImpl.mock.calls[0][1]?.body));
    expect(start.get('client_id')).toBe('client-id');
    expect(start.get('scope')).toBe('repo read:user');
    const poll = () => auth.pollDeviceFlow('client-id', flow.deviceCode);
    expect(await poll()).toEqual({ status: 'pending' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(await poll()).toEqual({ status: 'pending' });
    expect(fetchImpl.mock.calls[1][0]).toBe('https://github.com/login/oauth/access_token');
    const exchange = new URLSearchParams(String(fetchImpl.mock.calls[1][1]?.body));
    expect(exchange.get('device_code')).toBe(flow.deviceCode);
    expect(exchange.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:device_code');
    vi.advanceTimersByTime(5000);
    expect(await poll()).toEqual({ status: 'slow_down' });
    vi.advanceTimersByTime(9999);
    expect(await poll()).toEqual({ status: 'pending' });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1);
    const result = await poll();
    expect(result).toMatchObject({ status: 'authorized', session: { user: profile, authenticated: true, scopes: ['repo', 'read:user'] } });
    expect(JSON.stringify(result)).not.toContain(oauthToken);
    expect(await secrets.getSecret('github_access_token')).toBe(oauthToken);
    await expectNoTokensOnDisk();
  });

  it('handles denied and expired device authorization', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(deviceStart))
      .mockResolvedValueOnce(Response.json({ error: 'access_denied' }))
      .mockResolvedValueOnce(Response.json(deviceStart));
    const { auth } = setup(fetchImpl);
    const first = await auth.startDeviceFlow('client-id');
    vi.advanceTimersByTime(5000);
    expect(await auth.pollDeviceFlow('client-id', first.deviceCode)).toEqual({ status: 'denied' });
    const second = await auth.startDeviceFlow('client-id');
    vi.advanceTimersByTime(900_000);
    expect(await auth.pollDeviceFlow('client-id', second.deviceCode)).toEqual({ status: 'expired' });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('clears credentials and the profile when entering demo mode and when signing out', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(profile));
    const { auth, settings, secrets } = setup(fetchImpl);
    await auth.signInWithPat(pat);
    expect(await auth.enableDemoMode()).toMatchObject({ mode: 'demo', authenticated: false, user: null });
    expect(await secrets.getSecret('github_access_token')).toBeNull();
    expect((await settings.get()).demoModeEnabled).toBe(true);
    await auth.signInWithPat(pat);
    expect(await auth.signOut()).toMatchObject({ mode: 'github', authenticated: false, user: null });
    expect(await auth.getToken()).toBeNull();
    expect((await settings.get()).demoModeEnabled).toBe(false);
    expect(await readdir(root)).toEqual(['settings.json']);
    await expectNoTokensOnDisk();
  });
});
