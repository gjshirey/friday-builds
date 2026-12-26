import { describe, expect, it } from 'vitest';
import {
  artworkSourceSchema,
  configRepoRefSchema,
  hostLobbyInputSchema,
  launcherRepoRefSchema,
} from '@shared/schemas';

describe('security schema hardening', () => {
  it('blocks CLI flag injection and shell characters in lobby addresses and room codes', () => {
    expect(hostLobbyInputSchema.safeParse({
      gameId: 'arena-dash', mode: 'direct-ip', address: '100.64.12.34', port: 7777,
    }).success).toBe(true);
    expect(hostLobbyInputSchema.safeParse({
      gameId: 'arena-dash', mode: 'direct-ip', address: 'my-pc.tailnet.ts.net', port: 7777,
    }).success).toBe(true);
    expect(hostLobbyInputSchema.safeParse({
      gameId: 'arena-dash', mode: 'room-code', roomCode: 'JAM9',
    }).success).toBe(true);

    for (const badAddress of ['--exec=calc', '127.0.0.1 --evil', '127.0.0.1" & calc', '10.0.0.1\ncalc', '-host']) {
      expect(hostLobbyInputSchema.safeParse({
        gameId: 'arena-dash', mode: 'direct-ip', address: badAddress, port: 7777,
      }).success).toBe(false);
    }

    for (const badCode of ['A B', '--flag', 'AB;calc', 'A"B', 'x']) {
      expect(hostLobbyInputSchema.safeParse({
        gameId: 'arena-dash', mode: 'room-code', roomCode: badCode,
      }).success).toBe(false);
    }
  });

  it('restricts artwork URIs to safe raster data URLs, HTTPS URLs, or built-in scenes', () => {
    expect(artworkSourceSchema.safeParse('artwork://game/signal-drift').success).toBe(true);
    expect(artworkSourceSchema.safeParse('https://cdn.example.com/cover.png').success).toBe(true);
    expect(artworkSourceSchema.safeParse('data:image/jpeg;base64,/9j/4AAQSkZJRg==').success).toBe(true);
    expect(artworkSourceSchema.safeParse('data:image/png;base64,iVBORw0KGgo=').success).toBe(true);
    expect(artworkSourceSchema.safeParse('data:image/webp;base64,UklGRg==').success).toBe(true);

    for (const unsafe of [
      'javascript:alert(1)',
      'file:///C:/Windows/System32/cmd.exe',
      'http://insecure.example.com/cover.png',
      'https://user:pass@example.com/cover.png',
      'data:image/svg+xml;base64,PHN2Zy8+',
      'data:text/html;base64,PHNjcmlwdD4=',
    ]) {
      expect(artworkSourceSchema.safeParse(unsafe).success).toBe(false);
    }
  });

  it('rejects path traversal and malformed repository identifiers in settings', () => {
    expect(configRepoRefSchema.safeParse({
      owner: 'gjshirey', repo: 'friday-builds-jams', branch: 'main', filePath: 'friday-builds.json',
    }).success).toBe(true);
    expect(launcherRepoRefSchema.safeParse({ owner: 'gjshirey', repo: 'friday-builds' }).success).toBe(true);

    expect(configRepoRefSchema.safeParse({
      owner: '../evil', repo: 'repo', branch: 'main', filePath: 'friday-builds.json',
    }).success).toBe(false);
    expect(configRepoRefSchema.safeParse({
      owner: 'owner', repo: '..', branch: 'main', filePath: 'friday-builds.json',
    }).success).toBe(false);
    expect(configRepoRefSchema.safeParse({
      owner: 'owner', repo: 'repo', branch: 'main', filePath: '../secret.json',
    }).success).toBe(false);
    expect(launcherRepoRefSchema.safeParse({ owner: 'owner/evil', repo: 'repo' }).success).toBe(false);
  });
});
